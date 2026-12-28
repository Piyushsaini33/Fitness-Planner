"""Split page-level documents into ~1000-char chunks with 150-char overlap.

Uses LangChain's RecursiveCharacterTextSplitter, which tries separators in
order (paragraphs, lines, sentences, words) so chunks break at natural
boundaries instead of mid-word.

Input/output shape matches loaders.py:
    {"text": str, "metadata": {"source": ..., "page": ...}}
"""

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from .loaders import load_all_documents

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 150

_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE,
    chunk_overlap=CHUNK_OVERLAP,
)


def chunk_documents(documents: list[dict]) -> list[dict]:
    docs = [
        Document(page_content=d["text"], metadata=d["metadata"])
        for d in documents
    ]
    chunks = _splitter.split_documents(docs)
    return [
        {"text": c.page_content, "metadata": dict(c.metadata)}
        for c in chunks
    ]


def load_and_chunk(data_dir=None) -> list[dict]:
    return chunk_documents(load_all_documents(data_dir))


if __name__ == "__main__":
    chunks = load_and_chunk()
    print(f"{len(chunks)} chunks")
    sizes = [len(c["text"]) for c in chunks]
    print(f"min={min(sizes)} max={max(sizes)} avg={sum(sizes)//len(sizes)}")
