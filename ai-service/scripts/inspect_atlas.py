"""Read-only Atlas inventory and duplicate diagnostics. Run from ai-service."""

from difflib import SequenceMatcher
import re
import sys
from pathlib import Path

from pymongo import MongoClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import MONGO_URI, RAG_COLLECTION, RAG_DB_NAME


def normalized(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip().casefold()


def main() -> None:
    if not MONGO_URI:
        raise SystemExit("MONGO_URI is not configured")
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10_000)
    try:
        collection = client[RAG_DB_NAME][RAG_COLLECTION]
        client.admin.command("ping")
        total = collection.count_documents({})
        with_id = collection.count_documents({"chunk_id": {"$exists": True, "$ne": ""}})
        missing_id = collection.count_documents({"chunk_id": {"$exists": False}})
        duplicate_id_groups = list(collection.aggregate([
            {"$match": {"chunk_id": {"$exists": True, "$ne": ""}}},
            {"$group": {"_id": "$chunk_id", "count": {"$sum": 1}}},
            {"$match": {"count": {"$gt": 1}}},
        ]))
        print(f"collection={RAG_DB_NAME}.{RAG_COLLECTION}")
        print(f"total_documents={total}")
        print(f"documents_with_chunk_id={with_id}")
        print(f"documents_missing_chunk_id={missing_id}")
        print(f"duplicate_chunk_id_groups={len(duplicate_id_groups)}")

        rows = list(collection.find({}, {"_id": 1, "chunk_id": 1, "source": 1, "page": 1, "text": 1}))
        exact_groups: dict[tuple[str, int, str], list[dict]] = {}
        near_pairs = []
        for row in rows:
            key = (
                str(row.get("source", "")),
                int(row.get("page", 0)),
                normalized(row.get("text", "")),
            )
            if key[2]:
                exact_groups.setdefault(key, []).append(row)
        duplicate_groups = [group for group in exact_groups.values() if len(group) > 1]
        exact_extra = sum(len(group) - 1 for group in duplicate_groups)

        candidates = [row for row in rows if len(normalized(row.get("text", ""))) >= 100]
        by_source: dict[str, list[dict]] = {}
        for row in candidates:
            by_source.setdefault(str(row.get("source", "")), []).append(row)
        for source, source_rows in by_source.items():
            for i, left in enumerate(source_rows):
                a = normalized(left.get("text", ""))
                for right in source_rows[i + 1:]:
                    if left.get("page") != right.get("page"):
                        continue
                    b = normalized(right.get("text", ""))
                    if a != b and SequenceMatcher(None, a, b, autojunk=False).ratio() >= 0.92:
                        near_pairs.append((left, right))

        print(f"normalized_exact_duplicate_groups={len(duplicate_groups)}")
        print(f"normalized_exact_extra_documents={exact_extra}")
        print(f"same_source_page_near_duplicate_pairs_ge_0.92={len(near_pairs)}")
        for kind, groups in (("exact", duplicate_groups),):
            for group in groups[:5]:
                rows_text = [f"{r.get('source')} p{r.get('page')} id={r['_id']} chunk_id={r.get('chunk_id')}" for r in group]
                print(f"sample_{kind}: " + " | ".join(rows_text))
        for left, right in near_pairs[:5]:
            score = SequenceMatcher(None, normalized(left.get("text", "")), normalized(right.get("text", "")), autojunk=False).ratio()
            print(f"sample_near: {left.get('source')} p{left.get('page')} id={left['_id']} <> id={right['_id']} score={score:.3f}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
