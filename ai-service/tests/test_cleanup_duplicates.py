from app.ingest import chunk_id
from scripts.cleanup_duplicates import compare_chunks, emptied_sources, samples


def make_chunk(source: str, page: int, text: str) -> dict:
    return {"text": text, "metadata": {"source": source, "page": page}}


def test_exact_comparison_reports_present_stale_and_missing_ids():
    current = make_chunk("guide.pdf", 1, "current expected text")
    missing = make_chunk("guide.pdf", 2, "expected but not yet in Atlas")
    stale = {
        "_id": "stale-row",
        "chunk_id": "old-id",
        "source": "guide.pdf",
        "page": 1,
        "text": "old chunk text",
    }
    present = {
        "_id": "current-row",
        "chunk_id": chunk_id(current),
        "source": "guide.pdf",
        "page": 1,
        "text": current["text"],
    }

    report = compare_chunks({"guide.pdf": {chunk_id(current): current, chunk_id(missing): missing}}, [stale, present])
    assert report["guide.pdf"]["expected"] == 2
    assert report["guide.pdf"]["in_atlas_and_expected"] == 1
    assert report["guide.pdf"]["stale"] == 1
    assert report["guide.pdf"]["missing"] == 1
    assert emptied_sources(report) == []


def test_guard_detects_source_that_would_be_emptied():
    report = {
        "retired.pdf": {
            "expected": 0,
            "in_atlas_and_expected": 0,
            "stale": 2,
            "missing": 0,
            "atlas_rows": 2,
            "stale_rows": [],
            "expected_chunks": [],
        }
    }
    assert emptied_sources(report) == ["retired.pdf"]


def test_sample_pair_uses_same_normalized_page_text():
    current = make_chunk("guide.pdf", 3, "Updated guidance describes weekly activity recommendations.")
    stale = {
        "_id": "stale-row",
        "chunk_id": "old-id",
        "source": "guide.pdf",
        "page": 3,
        "text": "  Updated   guidance describes weekly activity recommendations. ",
    }
    report = {
        "guide.pdf": {
            "expected": 1,
            "in_atlas_and_expected": 0,
            "stale": 1,
            "missing": 1,
            "atlas_rows": 1,
            "stale_rows": [stale],
            "expected_chunks": [current],
        }
    }
    assert samples(report) == [("guide.pdf", stale, current)]


def test_empty_expected_list_aborts_before_atlas_connection(monkeypatch, capsys):
    import scripts.cleanup_duplicates as cleanup
    import sys

    monkeypatch.setattr(cleanup, "build_expected", lambda: {})
    monkeypatch.setattr(cleanup, "MONGO_URI", "")
    monkeypatch.setattr(sys, "argv", ["cleanup_duplicates.py"])
    assert cleanup.main() == 2
    assert "expected chunk ID list is empty" in capsys.readouterr().out
