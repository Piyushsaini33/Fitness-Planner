"""Atlas retrieval and answers grounded only in retrieved PDF chunks."""

from __future__ import annotations

import re

from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from pymongo import MongoClient

from .config import (
    EMBEDDING_DIM,
    EMBEDDING_MODEL,
    GEMINI_API_KEY,
    LLM_MODEL,
    MONGO_URI,
    RAG_COLLECTION,
    RAG_DB_NAME,
    VECTOR_INDEX,
    WEAK_EVIDENCE_THRESHOLD,
)

RESULT_LIMIT = 5
NUM_CANDIDATES = 50
_CITATION_GROUP_RE = re.compile(r"\[(\d+(?:(?:\s*,\s*|\s*-\s*)\d+)*)\]")
_NUMBERED_BRACKET_RE = re.compile(r"\[[^\]]*\d[^\]]*\]")
_MODEL_REFUSAL_RE = re.compile(
    r"\b(?:not enough information|insufficient information|cannot answer .*? from the (?:provided|available) (?:sources|excerpts)|"
    r"(?:provided|available) (?:sources|excerpts) (?:do not|don't|cannot|can't) (?:provide|contain|answer|support)|"
    r"(?:i\s+)?(?:cannot|can't|am unable to) (?:answer|provide|help))\b",
    re.IGNORECASE | re.DOTALL,
)


def is_quota_error(error: Exception) -> bool:
    status = getattr(error, "status_code", None) or getattr(error, "code", None)
    message = str(error).casefold()
    return status == 429 or any(token in message for token in (
        "resource_exhausted", "quota", "rate limit", "too many requests",
    ))


def query_embedder():
    return GoogleGenerativeAIEmbeddings(
        model=EMBEDDING_MODEL,
        google_api_key=GEMINI_API_KEY,
        task_type="RETRIEVAL_QUERY",
        output_dimensionality=EMBEDDING_DIM,
        client_args={"timeout": 10.0},
    )


def retrieve_chunks(question: str) -> list[dict]:
    if not MONGO_URI:
        raise RuntimeError("MongoDB is not configured")
    vector = query_embedder().embed_query(question)
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10_000)
    try:
        collection = client[RAG_DB_NAME][RAG_COLLECTION]
        pipeline = [
            {
                "$vectorSearch": {
                    "index": VECTOR_INDEX,
                    "path": "embedding",
                    "queryVector": vector,
                    "numCandidates": NUM_CANDIDATES,
                    "limit": RESULT_LIMIT,
                }
            },
            {
                "$project": {
                    "_id": 0,
                    "text": 1,
                    "source": 1,
                    "page": 1,
                    "score": {"$meta": "vectorSearchScore"},
                }
            },
        ]
        return list(collection.aggregate(pipeline, maxTimeMS=15_000))
    finally:
        client.close()


def _response_text(response) -> str:
    content = getattr(response, "content", response)
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        return "\n".join(
            block.get("text", "") for block in content
            if isinstance(block, dict) and block.get("type") == "text"
        ).strip()
    return str(content).strip()


def generate_grounded_answer(question: str, chunks: list[dict]) -> str:
    if not LLM_MODEL:
        raise RuntimeError("LLM_MODEL is not configured")
    context = "\n\n".join(
        f"[{index}] {source['title']} page {source['page']}:\n{source['text']}"
        for index, source in enumerate(chunks, start=1)
    )
    prompt = (
        "Answer the question using only the source excerpts below. Do not use prior "
        "knowledge or add unsupported facts. If the excerpts do not answer the "
        "question, say that the available sources do not provide enough information. "
        "Cite each factual claim with the excerpt number. Use one number per bracket, "
        "such as [1][2], never group numbers in one bracket. Do not give "
        "medical, injury, diagnosis, treatment, or eating-disorder advice.\n\n"
        f"SOURCE EXCERPTS:\n{context}\n\nQUESTION:\n{question}"
    )
    model = ChatGoogleGenerativeAI(
        model=LLM_MODEL,
        api_key=GEMINI_API_KEY,
        temperature=0,
    )
    return _response_text(model.invoke(prompt))


def is_weak_evidence(chunks: list[dict], threshold: float = WEAK_EVIDENCE_THRESHOLD) -> bool:
    return not chunks or max(float(chunk.get("score", 0)) for chunk in chunks) < threshold


def source_payload(chunks: list[dict]) -> list[dict]:
    sources = []
    seen = set()
    for chunk in chunks:
        title = str(chunk.get("title", chunk.get("source", "Unknown PDF")))
        page = int(chunk.get("page", 0))
        key = (title, page)
        if key not in seen:
            seen.add(key)
            sources.append({"title": title, "page": page})
    return sources


def group_chunks_by_source(chunks: list[dict]) -> list[dict]:
    grouped: dict[tuple[str, int], dict] = {}
    for chunk in chunks:
        title = str(chunk.get("source", "Unknown PDF"))
        page = int(chunk.get("page", 0))
        key = (title, page)
        if key not in grouped:
            grouped[key] = {"title": title, "page": page, "text": []}
        grouped[key]["text"].append(str(chunk.get("text", "")))
    return [
        {**source, "text": "\n\n".join(source["text"])}
        for source in grouped.values()
    ]


def is_model_refusal(answer: str) -> bool:
    return bool(_MODEL_REFUSAL_RE.search(answer.strip()))


def cited_source_indices(answer: str, source_count: int) -> list[int] | None:
    groups = list(_CITATION_GROUP_RE.finditer(answer))
    numbered_brackets = list(_NUMBERED_BRACKET_RE.finditer(answer))
    if not groups or len(groups) != len(numbered_brackets):
        return None

    indices = set()
    for group in groups:
        for part in re.split(r"\s*,\s*", group.group(1)):
            if "-" in part:
                bounds = re.fullmatch(r"\s*(\d+)\s*-\s*(\d+)\s*", part)
                if not bounds:
                    return None
                start, end = map(int, bounds.groups())
                if start > end or end - start > source_count:
                    return None
                indices.update(range(start, end + 1))
            else:
                indices.add(int(part))

    if not indices or min(indices) < 1 or max(indices) > source_count:
        return None
    return sorted(indices)


def references_are_grounded(answer: str, source_count: int) -> bool:
    indices = cited_source_indices(answer, source_count)
    if indices is not None:
        return True
    return is_model_refusal(answer) and not _NUMBERED_BRACKET_RE.search(answer)
