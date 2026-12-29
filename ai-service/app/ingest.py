"""Embed filtered chunks with Gemini and upsert them into MongoDB Atlas.

Design notes:
- chunk_id = sha256(source | page | text) -> deterministic, so re-running
  the ingest never duplicates a chunk; edited text gets a new id.
- Batches of BATCH_SIZE texts per embed call; transient API errors
  (429 / quota / 5xx / timeouts) retry with exponential backoff.
- Each batch is inserted only after its embeddings succeed, so an
  interrupted run resumes where it stopped on the next invocation.
- Documents whose source file is no longer in data/ are deleted first.
"""

import argparse
import hashlib
import logging
import re
import time
from pathlib import Path

from langchain_google_genai import GoogleGenerativeAIEmbeddings
from pymongo import MongoClient, UpdateOne

from .chunking import load_and_chunk
from .config import (
    EMBEDDING_DIM,
    EMBEDDING_MODEL,
    GEMINI_API_KEY,
    MONGO_URI,
    RAG_COLLECTION,
    RAG_DB_NAME,
)
from .filtering import filter_chunks

log = logging.getLogger("ingest")

BATCH_SIZE = 50
MAX_RETRIES = 6
BASE_DELAY = 5.0  # seconds; doubles each retry -> 5,10,20,40,80,160

_RETRYABLE = re.compile(
    r"429|RESOURCE_EXHAUSTED|quota|rate.?limit|503|UNAVAILABLE|500|"
    r"INTERNAL|timeout|timed out|connection",
    re.IGNORECASE,
)


def chunk_id(chunk: dict) -> str:
    m = chunk["metadata"]
    raw = f"{m['source']}|{m['page']}|{chunk['text']}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def to_document(chunk: dict, embedding: list[float]) -> dict:
    m = chunk["metadata"]
    return {
        "chunk_id": chunk_id(chunk),
        "text": chunk["text"],
        "source": m["source"],
        "page": m["page"],
        "embedding": embedding,
    }


def upsert_operations(documents: list[dict]) -> list[UpdateOne]:
    return [
        UpdateOne(
            {"chunk_id": doc["chunk_id"]},
            {"$setOnInsert": doc},
            upsert=True,
        )
        for doc in documents
    ]


_RETRY_DELAY_RE = re.compile(r"retryDelay':\s*'(\d+(?:\.\d+)?)s'")
_DAILY_QUOTA_RE = re.compile(r"per day limit exceeded", re.IGNORECASE)


def embed_with_retry(embeddings, texts: list[str]) -> list[list[float]]:
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            return embeddings.embed_documents(texts)
        except Exception as e:
            msg = str(e)
            # daily quota won't recover for hours — stop now, re-run later
            # (already-inserted batches are skipped on the next run)
            if _DAILY_QUOTA_RE.search(msg):
                raise RuntimeError(
                    "Gemini daily embedding quota exhausted; "
                    "re-run after the quota resets (midnight US Pacific)"
                ) from e
            if attempt == MAX_RETRIES or not _RETRYABLE.search(msg):
                raise
            m = _RETRY_DELAY_RE.search(msg)
            delay = float(m.group(1)) + 2 if m else BASE_DELAY * (2 ** (attempt - 1))
            log.warning("embed failed (%s), retry %d/%d in %.0fs",
                        msg[:120], attempt, MAX_RETRIES - 1, delay)
            time.sleep(delay)
    raise AssertionError("unreachable")


def ingest(limit: int | None = None, batch_size: int = BATCH_SIZE,
           data_dir: Path | None = None) -> dict:
    chunks = load_and_chunk(data_dir)
    sources = sorted({c["metadata"]["source"] for c in chunks})
    chunks, removed = filter_chunks(chunks)
    log.info("loaded %d chunks, filtered out %d: %s",
             len(chunks) + sum(removed.values()), sum(removed.values()),
             dict(removed))
    if limit:
        chunks = chunks[:limit]

    client = MongoClient(MONGO_URI)
    coll = client[RAG_DB_NAME][RAG_COLLECTION]

    # Existing Atlas data has no duplicate chunk_id values, so this index
    # makes the deterministic identity safe even if two ingests overlap.
    coll.create_index("chunk_id", unique=True, name="uniq_chunk_id")

    # remove chunks from files that are no longer in data/
    stale = coll.delete_many({"source": {"$nin": sources}})
    log.info("removed %d stale chunks from deleted files", stale.deleted_count)

    existing = set(coll.distinct("chunk_id"))
    pending = [c for c in chunks if chunk_id(c) not in existing]
    log.info("%d already in DB, %d to embed", len(chunks) - len(pending),
             len(pending))

    embeddings = GoogleGenerativeAIEmbeddings(
        model=EMBEDDING_MODEL,
        google_api_key=GEMINI_API_KEY,
        task_type="RETRIEVAL_DOCUMENT",
        output_dimensionality=EMBEDDING_DIM,
    )

    inserted = 0
    for i in range(0, len(pending), batch_size):
        batch = pending[i:i + batch_size]
        vectors = embed_with_retry(embeddings, [c["text"] for c in batch])
        docs = [to_document(c, v) for c, v in zip(batch, vectors)]
        if any(len(v) != EMBEDDING_DIM for v in vectors):
            raise ValueError("embedding dimension mismatch")
        result = coll.bulk_write(upsert_operations(docs), ordered=False)
        inserted += result.upserted_count
        log.info("inserted %d/%d", inserted, len(pending))

    client.close()
    return {"filtered": len(chunks), "inserted": inserted,
            "removed_noise": dict(removed),
            "removed_stale": stale.deleted_count}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO,
                        format="%(levelname)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None,
                    help="only ingest the first N filtered chunks")
    ap.add_argument("--batch-size", type=int, default=BATCH_SIZE)
    args = ap.parse_args()
    print(ingest(limit=args.limit, batch_size=args.batch_size))
