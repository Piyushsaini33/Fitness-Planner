"""Conservatively identify repeated same-page chunks; dry run unless --apply."""

import argparse
from difflib import SequenceMatcher
import re
import sys
from pathlib import Path

from pymongo import MongoClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import MONGO_URI, RAG_COLLECTION, RAG_DB_NAME


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip().casefold()


def duplicate_candidates(rows: list[dict], threshold: float) -> list[tuple[dict, dict, float]]:
    by_page: dict[tuple[str, int], list[dict]] = {}
    for row in rows:
        text = normalize(row.get("text", ""))
        if len(text) >= 100:
            by_page.setdefault((str(row.get("source", "")), int(row.get("page", 0))), []).append(row)

    candidates = []
    for page_rows in by_page.values():
        # Keep the oldest document in each near-duplicate cluster. This
        # preserves its embedding and metadata without re-embedding anything.
        page_rows.sort(key=lambda row: row["_id"])
        kept: list[dict] = []
        for row in page_rows:
            text = normalize(row.get("text", ""))
            match = None
            match_score = 0.0
            for canonical in kept:
                score = SequenceMatcher(
                    None, text, normalize(canonical.get("text", "")), autojunk=False
                ).ratio()
                if score >= threshold:
                    match, match_score = canonical, score
                    break
            if match is None:
                kept.append(row)
            else:
                candidates.append((row, match, match_score))
    return candidates


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--threshold", type=float, default=0.92)
    parser.add_argument("--apply", action="store_true", help="delete only the reported duplicate _id values")
    args = parser.parse_args()
    if not 0.85 <= args.threshold < 1:
        raise SystemExit("threshold must be >= 0.85 and < 1")
    if not MONGO_URI:
        raise SystemExit("MONGO_URI is not configured")

    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10_000)
    try:
        collection = client[RAG_DB_NAME][RAG_COLLECTION]
        client.admin.command("ping")
        rows = list(collection.find({}, {"_id": 1, "chunk_id": 1, "source": 1, "page": 1, "text": 1}))
        candidates = duplicate_candidates(rows, args.threshold)
        print(f"collection={RAG_DB_NAME}.{RAG_COLLECTION}")
        print(f"total_documents={len(rows)}")
        print(f"threshold={args.threshold:.2f}")
        print(f"candidate_documents={len(candidates)}")
        print("mode=" + ("APPLY" if args.apply else "DRY RUN (no writes)"))
        for duplicate, kept, score in candidates[:10]:
            print(
                f"duplicate source={duplicate.get('source')} page={duplicate.get('page')} "
                f"id={duplicate['_id']} kept_id={kept['_id']} similarity={score:.3f}"
            )
        if args.apply and candidates:
            ids = [duplicate["_id"] for duplicate, _, _ in candidates]
            result = collection.delete_many({"_id": {"$in": ids}})
            print(f"deleted_documents={result.deleted_count}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
