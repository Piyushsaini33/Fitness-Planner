import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.chunking import CHUNK_OVERLAP, CHUNK_SIZE, chunk_documents


def test_chunks_keep_metadata_and_overlap():
    # ~2500 chars of text forces at least 2 chunks
    text = ("Sentence about exercise and health. " * 90).strip()
    docs = [{"text": text, "metadata": {"source": "test.pdf", "page": 7}}]

    chunks = chunk_documents(docs)

    assert len(chunks) >= 2
    for c in chunks:
        assert c["metadata"] == {"source": "test.pdf", "page": 7}
        assert len(c["text"]) <= CHUNK_SIZE + CHUNK_OVERLAP + 200

    # consecutive chunks must share overlap text: a slice taken from the
    # tail of chunk 0 (safely inside the overlap zone) must appear near
    # the start of chunk 1
    assert chunks[0]["text"][-120:-20] in chunks[1]["text"][:300]


def test_short_page_stays_single_chunk():
    docs = [{"text": "Short page.", "metadata": {"source": "a.pdf", "page": 1}}]
    chunks = chunk_documents(docs)
    assert len(chunks) == 1
    assert chunks[0]["text"] == "Short page."
