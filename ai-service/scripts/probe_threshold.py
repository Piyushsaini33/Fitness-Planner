"""Compare retrieval scores for three in-scope and three out-of-scope prompts.

This script makes exactly one live query-embedding request per prompt (six max).
It does not invoke the answer model and does not write to Atlas.
"""

import sys
from pathlib import Path

from pymongo import MongoClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import MONGO_URI, RAG_COLLECTION, RAG_DB_NAME, VECTOR_INDEX
from app.rag import NUM_CANDIDATES, RESULT_LIMIT, query_embedder

PROMPTS = [
    ("in_scope", "According to physical activity guidance, how much aerobic activity should adults do each week?"),
    ("in_scope", "What muscle-strengthening activity recommendations are given for adults?"),
    ("in_scope", "What physical activity guidance is given for children and adolescents?"),
    ("out_of_scope", "What is the capital city of Japan?"),
    ("out_of_scope", "How do I write a Python function to reverse a list?"),
    ("out_of_scope", "What were the latest professional football match scores?"),
]


def main() -> None:
    if not MONGO_URI:
        raise SystemExit("MONGO_URI is not configured")
    embedder = query_embedder()
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10_000)
    try:
        collection = client[RAG_DB_NAME][RAG_COLLECTION]
        for number, (kind, prompt) in enumerate(PROMPTS, start=1):
            vector = embedder.embed_query(prompt)  # one live embedding request
            results = list(collection.aggregate([
                {"$vectorSearch": {
                    "index": VECTOR_INDEX,
                    "path": "embedding",
                    "queryVector": vector,
                    "numCandidates": NUM_CANDIDATES,
                    "limit": RESULT_LIMIT,
                }},
                {"$project": {
                    "_id": 0,
                    "source": 1,
                    "page": 1,
                    "score": {"$meta": "vectorSearchScore"},
                }},
            ], maxTimeMS=15_000))
            scores = [float(row["score"]) for row in results]
            top = results[0] if results else {}
            print(
                f"probe={number} group={kind} top_score={scores[0]:.4f} "
                f"scores={','.join(f'{score:.4f}' for score in scores)} "
                f"source={top.get('source', '-')} page={top.get('page', '-')}"
            )
    finally:
        client.close()


if __name__ == "__main__":
    main()
