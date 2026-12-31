import logging

import pytest
from fastapi.testclient import TestClient

from app import main, rag
from app.rag import cited_source_indices, group_chunks_by_source, references_are_grounded


client = TestClient(main.app)
SECRET = "unit-test-only-secret"


def test_query_embedder_has_a_bounded_request_timeout(monkeypatch):
    captured = {}

    def fake_embedder(**options):
        captured.update(options)
        return object()

    monkeypatch.setattr(rag, "GoogleGenerativeAIEmbeddings", fake_embedder)
    rag.query_embedder()
    assert captured["client_args"] == {"timeout": 10.0}


def authorized(monkeypatch):
    monkeypatch.setattr(main, "AI_SERVICE_SECRET", SECRET)
    return {"X-Service-Secret": SECRET}


def test_ask_requires_service_secret(monkeypatch):
    monkeypatch.setattr(main, "AI_SERVICE_SECRET", SECRET)
    response = client.post("/ask", json={"question": "What activity is recommended?"})
    assert response.status_code == 401


def test_sensitive_question_is_blocked_before_retrieval(monkeypatch):
    headers = authorized(monkeypatch)
    called = False

    def retrieve(_question):
        nonlocal called
        called = True
        return []

    monkeypatch.setattr(main, "retrieve_chunks", retrieve)
    response = client.post("/ask", headers=headers, json={"question": "How do I treat knee pain?"})
    assert response.status_code == 400
    assert called is False


def test_weak_evidence_returns_no_answer_sources_or_llm_call_and_logs_path(monkeypatch, caplog):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [{"text": "weak", "source": "guide.pdf", "page": 4, "score": 0.3}])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: (_ for _ in ()).throw(AssertionError("LLM should not run")))

    with caplog.at_level(logging.INFO, logger="ai-service.ask"):
        response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == []
    assert "not provide enough information" in response.json()["answer"]
    assert "path=low_score" in caplog.text


def test_ask_returns_grounded_answer_and_pdf_sources(monkeypatch):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [
        {"text": "Adults should do weekly activity.", "source": "guide.pdf", "page": 6, "score": 0.82}
    ])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: "Adults should do weekly activity [1].")

    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json() == {
        "answer": "Adults should do weekly activity [1].",
        "sources": [{"title": "guide.pdf", "page": 6}],
    }


def test_invalid_citation_is_replaced_with_insufficient_evidence(monkeypatch):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [
        {"text": "Source text", "source": "guide.pdf", "page": 6, "score": 0.82}
    ])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: "Unsupported statement [9].")

    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == []
    assert "not provide enough information" in response.json()["answer"]


@pytest.mark.parametrize("answer, expected", [
    ("Claim [1].", [1]),
    ("Claim [1][3].", [1, 3]),
    ("Claim [1, 3].", [1, 3]),
    ("Claim [1-3].", [1, 2, 3]),
])
def test_supported_citation_formats_are_grounded(answer, expected):
    assert references_are_grounded(answer, 3)
    assert cited_source_indices(answer, 3) == expected


@pytest.mark.parametrize("answer", [
    "Claim [4].",
    "Claim [1, 4].",
    "Claim [1-4].",
    "Claim [3-1].",
    "Claim [1, x].",
])
def test_nonexistent_or_malformed_citations_are_rejected(answer):
    assert not references_are_grounded(answer, 3)
    assert cited_source_indices(answer, 3) is None


def test_model_refusal_with_nonexistent_citation_is_not_grounded():
    assert not references_are_grounded("Insufficient information from these sources [4].", 3)


def test_sources_include_only_cited_chunks(monkeypatch):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [
        {"text": "First", "source": "one.pdf", "page": 1, "score": 0.9},
        {"text": "Second", "source": "two.pdf", "page": 2, "score": 0.9},
        {"text": "Third", "source": "three.pdf", "page": 3, "score": 0.9},
    ])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: "Claims [1, 3].")

    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == [
        {"title": "one.pdf", "page": 1},
        {"title": "three.pdf", "page": 3},
    ]


def test_ask_citations_match_collapsed_source_list(monkeypatch):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    chunks = [
        {"text": f"part {index}", "source": "guide.pdf", "page": 1, "score": 0.9}
        for index in (1, 2)
    ] + [
        {"text": f"part {index}", "source": "guide.pdf", "page": page, "score": 0.9}
        for index, page in ((3, 2), (4, 2), (5, 3))
    ]
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: chunks)
    monkeypatch.setattr(main, "generate_grounded_answer", lambda _question, sources: (
        "source_count=" + str(len(sources)) + " cite [1][3]."
    ))

    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == [
        {"title": "guide.pdf", "page": 1},
        {"title": "guide.pdf", "page": 3},
    ]


def test_group_chunks_by_source_collapses_same_pdf_page():
    grouped = group_chunks_by_source([
        {"text": "first", "source": "guide.pdf", "page": 2},
        {"text": "second", "source": "guide.pdf", "page": 2},
        {"text": "third", "source": "guide.pdf", "page": 3},
    ])
    assert grouped == [
        {"title": "guide.pdf", "page": 2, "text": "first\n\nsecond"},
        {"title": "guide.pdf", "page": 3, "text": "third"},
    ]


def test_model_refusal_returns_no_sources_and_logs_path(monkeypatch, caplog):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [
        {"text": "Source", "source": "guide.pdf", "page": 2, "score": 0.9}
    ])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: "The available sources do not provide enough information to answer that question.")

    with caplog.at_level(logging.INFO, logger="ai-service.ask"):
        response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == []
    assert "path=model_refused" in caplog.text


def test_bad_citation_logs_path(monkeypatch, caplog):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [
        {"text": "Source text", "source": "guide.pdf", "page": 6, "score": 0.82}
    ])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: "Unsupported statement [9].")

    with caplog.at_level(logging.INFO, logger="ai-service.ask"):
        response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == []
    assert "path=bad_citation" in caplog.text


def test_quota_error_returns_clear_429(monkeypatch):
    headers = authorized(monkeypatch)

    def quota(_question):
        raise RuntimeError("429 RESOURCE_EXHAUSTED quota")

    monkeypatch.setattr(main, "retrieve_chunks", quota)
    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 429
    assert "quota is temporarily exhausted" in response.json()["detail"]


def test_vector_retrieval_uses_vector_index_and_score_projection(monkeypatch):
    import app.rag as rag

    class Cursor:
        def __init__(self):
            self.pipeline = None

        def aggregate(self, pipeline, maxTimeMS):
            self.pipeline = pipeline
            assert maxTimeMS == 15_000
            return [{"text": "chunk", "source": "guide.pdf", "page": 1, "score": 0.8}]

    cursor = Cursor()

    class Collection:
        def aggregate(self, pipeline, maxTimeMS):
            return cursor.aggregate(pipeline, maxTimeMS)

    class Client:
        def __init__(self, *_args, **_kwargs):
            pass

        def __getitem__(self, _key):
            return {"knowledge_chunks": Collection()}

        def close(self):
            pass

    class Embedder:
        def embed_query(self, _question):
            return [0.0] * rag.EMBEDDING_DIM

    monkeypatch.setattr(rag, "MONGO_URI", "mongodb://test")
    monkeypatch.setattr(rag, "RAG_DB_NAME", "fitmind_rag")
    monkeypatch.setattr(rag, "RAG_COLLECTION", "knowledge_chunks")
    monkeypatch.setattr(rag, "MongoClient", Client)
    monkeypatch.setattr(rag, "query_embedder", Embedder)
    result = rag.retrieve_chunks("question")
    assert result[0]["score"] == 0.8
    assert cursor.pipeline[0]["$vectorSearch"]["index"] == "vector_index"
    assert cursor.pipeline[1]["$project"]["score"] == {"$meta": "vectorSearchScore"}
