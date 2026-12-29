from fastapi.testclient import TestClient

from app import main


client = TestClient(main.app)
SECRET = "unit-test-only-secret"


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


def test_weak_evidence_returns_no_answer_sources_or_llm_call(monkeypatch):
    headers = authorized(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _question: [{"text": "weak", "source": "guide.pdf", "page": 4, "score": 0.3}])
    monkeypatch.setattr(main, "generate_grounded_answer", lambda *_: (_ for _ in ()).throw(AssertionError("LLM should not run")))

    response = client.post("/ask", headers=headers, json={"question": "What activity is recommended?"})
    assert response.status_code == 200
    assert response.json()["sources"] == []
    assert "not provide enough information" in response.json()["answer"]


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
