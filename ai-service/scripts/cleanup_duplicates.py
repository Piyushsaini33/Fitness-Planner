"""Compare Atlas chunks with local expected IDs; delete stale IDs only on --apply."""

import argparse
import sys
from pathlib import Path

from pymongo import MongoClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.chunking import load_and_chunk
from app.config import MONGO_URI, RAG_COLLECTION, RAG_DB_NAME
from app.filtering import filter_chunks
from app.ingest import chunk_id


def normalize(text: str) -> str:
    return " ".join(str(text or "").split()).casefold()


def build_expected(data_dir: Path | None = None) -> dict[str, dict[str, dict]]:
    """Run the local loader, chunker and filter without making model calls."""
    chunks, _removed = filter_chunks(load_and_chunk(data_dir))
    expected: dict[str, dict[str, dict]] = {}
    for chunk in chunks:
        source = str(chunk["metadata"]["source"])
        expected.setdefault(source, {})[chunk_id(chunk)] = chunk
    return expected


def compare_chunks(expected: dict[str, dict[str, dict]], atlas_rows: list[dict]) -> dict:
    expected_ids = {source: set(chunks) for source, chunks in expected.items()}
    atlas_by_source: dict[str, list[dict]] = {}
    for row in atlas_rows:
        atlas_by_source.setdefault(str(row.get("source", "")), []).append(row)

    report = {}
    for source in sorted(set(expected_ids) | set(atlas_by_source)):
        source_expected = expected_ids.get(source, set())
        source_rows = atlas_by_source.get(source, [])
        atlas_ids = {row.get("chunk_id") for row in source_rows if row.get("chunk_id")}
        in_both = len(source_expected & atlas_ids)
        stale_rows = [row for row in source_rows if row.get("chunk_id") not in source_expected]
        report[source] = {
            "expected": len(source_expected),
            "in_atlas_and_expected": in_both,
            "stale": len(stale_rows),
            "missing": len(source_expected - atlas_ids),
            "atlas_rows": len(source_rows),
            "stale_rows": stale_rows,
            "expected_chunks": list(expected.get(source, {}).values()),
        }
    return report


def samples(report: dict, limit: int = 3) -> list[tuple[str, dict, dict]]:
    pairs = []
    for source, values in report.items():
        for stale in values["stale_rows"]:
            old_text = normalize(stale.get("text", ""))
            replacement = next((
                chunk for chunk in values["expected_chunks"]
                if chunk["metadata"].get("page") == stale.get("page")
                and normalize(chunk["text"]) == old_text
            ), None)
            if replacement:
                pairs.append((source, stale, replacement))
                if len(pairs) == limit:
                    return pairs
    return pairs


def emptied_sources(report: dict) -> list[str]:
    return [
        source for source, values in report.items()
        if values["atlas_rows"] > 0 and values["in_atlas_and_expected"] == 0
    ]


def print_report(report: dict) -> None:
    print("source | expected | in_atlas_and_expected | stale | missing")
    for source, values in report.items():
        print(
            f"{source} | {values['expected']} | {values['in_atlas_and_expected']} | "
            f"{values['stale']} | {values['missing']}"
        )
    totals = {
        key: sum(values[key] for values in report.values())
        for key in ("expected", "in_atlas_and_expected", "stale", "missing")
    }
    print(
        f"TOTAL | {totals['expected']} | {totals['in_atlas_and_expected']} | "
        f"{totals['stale']} | {totals['missing']}"
    )
    print("stale samples with same normalized page text (deletion uses exact IDs):")
    for source, stale, replacement in samples(report):
        current_id = chunk_id(replacement)
        old_excerpt = " ".join(str(stale.get("text", "")).split())[:100]
        new_excerpt = " ".join(replacement["text"].split())[:100]
        print(
            f"source={source} page={stale.get('page')} "
            f"stale_id={stale.get('chunk_id')} -> current_id={current_id} "
            f"current_page={replacement['metadata'].get('page')}"
        )
        print(f"  stale:   {old_excerpt}")
        print(f"  current: {new_excerpt}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="delete exact stale Atlas IDs")
    args = parser.parse_args()

    expected = build_expected()
    expected_count = sum(len(chunks) for chunks in expected.values())
    if expected_count == 0:
        print("ABORT: local expected chunk ID list is empty; Atlas was not queried or changed.")
        return 2
    if not MONGO_URI:
        print("ABORT: MONGO_URI is not configured.")
        return 2

    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10_000)
    try:
        collection = client[RAG_DB_NAME][RAG_COLLECTION]
        client.admin.command("ping")
        atlas_rows = list(collection.find(
            {}, {"_id": 1, "chunk_id": 1, "source": 1, "page": 1, "text": 1}
        ))
        report = compare_chunks(expected, atlas_rows)
        print(f"collection={RAG_DB_NAME}.{RAG_COLLECTION}")
        print(f"mode={'APPLY' if args.apply else 'DRY RUN (no writes)'}")
        print_report(report)

        emptied = emptied_sources(report)
        if emptied:
            print("ABORT: cleanup would empty source(s): " + ", ".join(emptied))
            return 2

        stale_ids = [
            row["_id"]
            for values in report.values()
            for row in values["stale_rows"]
            if "_id" in row
        ]
        print(f"stale_ids_to_delete={len(stale_ids)}")
        if args.apply and stale_ids:
            result = collection.delete_many({"_id": {"$in": stale_ids}})
            print(f"deleted_documents={result.deleted_count}")
        return 0
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
