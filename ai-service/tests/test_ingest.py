from app.ingest import chunk_id, to_document, upsert_operations


def sample_chunk():
    return {"text": "Example physical activity chunk.", "metadata": {"source": "guide.pdf", "page": 4}}


def test_chunk_id_is_deterministic_and_document_preserves_source_page():
    chunk = sample_chunk()
    assert chunk_id(chunk) == chunk_id(chunk)
    document = to_document(chunk, [0.1, 0.2])
    assert document["source"] == "guide.pdf"
    assert document["page"] == 4
    assert document["embedding"] == [0.1, 0.2]


def test_ingest_uses_set_on_insert_upsert_by_deterministic_chunk_id():
    document = to_document(sample_chunk(), [0.1, 0.2])
    operation = upsert_operations([document])[0]
    assert operation._filter == {"chunk_id": document["chunk_id"]}
    assert operation._doc == {"$setOnInsert": document}
    assert operation._upsert is True
