"""Load PDFs from data/ into page-level documents.

Each returned item is a dict:
    {"text": str, "metadata": {"source": filename, "page": 1-based page number}}

Keeping one item per page makes the page number exact — chunking (step 2)
only splits text, it never mixes pages.
"""

from pathlib import Path

from pypdf import PdfReader

from .config import DATA_DIR


def load_pdf_pages(pdf_path: Path) -> list[dict]:
    reader = PdfReader(str(pdf_path))
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        if text.strip():
            pages.append({
                "text": text,
                "metadata": {"source": pdf_path.name, "page": i},
            })
    return pages


def load_all_documents(data_dir: Path | None = None) -> list[dict]:
    data_dir = data_dir or DATA_DIR
    docs = []
    for pdf_path in sorted(data_dir.glob("*.pdf")):
        docs.extend(load_pdf_pages(pdf_path))
    return docs


if __name__ == "__main__":
    for doc in load_all_documents():
        m = doc["metadata"]
        print(f"{m['source']}  p{m['page']:>3}  {len(doc['text']):>6} chars")
