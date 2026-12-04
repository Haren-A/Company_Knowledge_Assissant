"""Load the company documents (built-in and uploaded), split them into chunks, and search them with TF-IDF."""
import re
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from uploads import load_uploads

DATA_DIR = Path(__file__).parent / "data"
SENTENCES_PER_CHUNK = 3
MAX_WORDS = 150  # longest chunk of a built-in document, in words
UPLOAD_CHUNK_WORDS = 80  # uploaded files are chunked by lines/sections, up to this many words
MIN_SCORE = 0.1  # chunks scoring below this are treated as "not relevant"


def stem(word):
    """A very light stemmer: strips common endings so that 'projects' matches 'project' and
    'educational' matches 'education'. Used for documents and questions alike."""
    for _ in range(2):  # twice, so 'bookings' -> 'booking' -> 'book'
        for suffix, shortest_stem in (("ing", 4), ("ed", 4), ("al", 4), ("s", 3)):
            if word.endswith(suffix) and not word.endswith("ss") and len(word) - len(suffix) >= shortest_stem:
                word = word[: -len(suffix)]
                break
    return word


def tokenize(text):
    """Lowercase words and numbers of 2+ characters, without English stop words, stemmed."""
    return [stem(word) for word in re.findall(r"[a-z0-9]{2,}", text.lower()) if word not in ENGLISH_STOP_WORDS]


def load_documents():
    """Read every .md file in data/. Each file is a small header, a '---' line, then the body."""
    documents = []
    for path in sorted(DATA_DIR.glob("*.md")):
        header, body = path.read_text(encoding="utf-8").split("\n---\n", 1)
        doc = dict(line.split(": ", 1) for line in header.splitlines())  # title, doc_type, date
        doc["id"] = path.stem
        doc["body"] = body.strip()
        documents.append(doc)
    return documents


def chunk_text(text, location=None):
    """Group sentences into chunks of a few sentences. Returns (location, passage) pairs.
    The location is the block's own label (e.g. "Page 2") or else the sentence numbers."""
    # Split after . ! or ? when the next sentence starts with a capital letter or a digit.
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", text)
    pieces = []
    for i in range(0, len(sentences), SENTENCES_PER_CHUNK):
        group = sentences[i : i + SENTENCES_PER_CHUNK]
        numbers = f"Sentence {i + 1}" if len(group) == 1 else f"Sentences {i + 1}–{i + len(group)}"
        label = location or numbers
        words = " ".join(group).split()
        for j in range(0, len(words), MAX_WORDS):  # cut very long "sentences" (e.g. lists) into pieces
            pieces.append((label, " ".join(words[j : j + MAX_WORDS])))
    return pieces


def is_heading(line):
    """A short line in CAPITALS or ending with ':' (e.g. 'EDUCATION', 'Technical Skills:') starts a section."""
    words = line.rstrip(":").split()
    return 0 < len(words) <= 4 and not line.endswith(".") and (line.isupper() or line.endswith(":"))


def split_long_line(line):
    """Split a line longer than UPLOAD_CHUNK_WORDS into sentences, and very long sentences into word windows."""
    if len(line.split()) <= UPLOAD_CHUNK_WORDS:
        return [line]
    pieces = []
    for sentence in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", line):
        words = sentence.split()
        pieces += [" ".join(words[i : i + UPLOAD_CHUNK_WORDS]) for i in range(0, len(words), UPLOAD_CHUNK_WORDS)]
    return pieces


def chunk_upload(text, block_location=None):
    """Chunks for uploaded files, which often have little punctuation (resumes, slides, lists).
    Lines are kept whole and grouped under their section heading, up to UPLOAD_CHUNK_WORDS words.
    Returns (location, passage) pairs, e.g. ("Page 1 · Education", "EDUCATION\\nB.E. ...")."""
    sections = [[None, []]]  # [heading, lines]; text before the first heading has no heading
    for line in text.splitlines():
        if is_heading(line):
            sections.append([line, []])
        else:
            sections[-1][1].extend(split_long_line(line))

    pieces = []
    for heading, lines in sections:
        label = " · ".join(part for part in (block_location, heading and heading.rstrip(":").title()) if part)
        chunk, size = ([heading] if heading else []), 0  # the first chunk of a section starts with its heading
        for line in lines:
            words = len(line.split())
            if size and size + words > UPLOAD_CHUNK_WORDS:
                pieces.append((label, "\n".join(chunk)))
                chunk, size = [], 0
            chunk.append(line)
            size += words
        if size:
            pieces.append((label, "\n".join(chunk)))
    # Text with no page or heading at all (e.g. a plain TXT file) is labelled by part number.
    return [(label or f"Part {number}", passage) for number, (label, passage) in enumerate(pieces, start=1)]


def chunk_table(doc):
    """One chunk per table row, repeating the column names in each. Returns (location, passage) pairs."""
    rows = [line for line in doc["body"].splitlines() if line.startswith("|")]
    columns = [cell.strip() for cell in rows[0].strip("|").split("|")]
    pieces = []
    for row in rows[2:]:  # skip the header row and the '| --- |' separator row
        cells = [cell.strip() for cell in row.strip("|").split("|")]
        fields = " | ".join(f"{column}: {cell}" for column, cell in zip(columns, cells))
        pieces.append((f"Row: {cells[0]}", fields))
    return pieces


def build_chunks():
    """Chunk the built-in documents and the uploaded ones. Every chunk keeps its document's
    title, date and file type, plus where in the document it came from."""
    chunks = []
    for doc in load_documents():
        is_table = doc["doc_type"] == "rate_sheet"
        pieces = chunk_table(doc) if is_table else chunk_text(doc["body"])
        for location, passage in pieces:
            # The title is part of the searchable text so TF-IDF can match names and places.
            text = f"{doc['title']} | {passage}" if is_table else f"{doc['title']}: {passage}"
            chunks.append({"doc_id": doc["id"], "title": doc["title"], "date": doc["date"], "file_type": "MD",
                           "uploaded": False, "location": location, "passage": passage, "text": text})
    for doc in load_uploads():
        for block in doc["blocks"]:
            for location, passage in chunk_upload(block["text"], block["location"]):
                # Title and section name are searchable too ("education", "skills", "resume" ...).
                chunks.append({"doc_id": doc["id"], "title": doc["title"], "date": doc["date"],
                               "file_type": doc["file_type"], "uploaded": True, "location": location,
                               "passage": passage, "text": f"{doc['title']} | {location}: {passage}"})
    for position, chunk in enumerate(chunks):
        chunk["position"] = position  # chunks of one document are numbered in reading order
    return chunks


def rebuild_index():
    """(Re)build the TF-IDF index. Called at start-up and after every upload or delete.
    The three parts are replaced together in one assignment, so a search running at the
    same moment never sees a half-built index."""
    global INDEX
    chunks = build_chunks()
    vectorizer = TfidfVectorizer(tokenizer=tokenize, token_pattern=None, lowercase=False, ngram_range=(1, 2))
    matrix = vectorizer.fit_transform([chunk["text"] for chunk in chunks])
    INDEX = (chunks, vectorizer, matrix)
    return chunks


rebuild_index()


def document_chunks(doc_id):
    """All chunks of one document, in reading order."""
    return [chunk for chunk in INDEX[0] if chunk["doc_id"] == doc_id]


def search(question, k=5, doc_id=None):
    """Return up to k chunks most similar to the question, best first, skipping weak matches.
    With doc_id, only that document is searched."""
    chunks, vectorizer, matrix = INDEX
    scores = cosine_similarity(vectorizer.transform([question]), matrix)[0]
    if doc_id:
        scores = scores * np.array([chunk["doc_id"] == doc_id for chunk in chunks])
    best = scores.argsort()[::-1][:k]
    results = [
        {**chunks[i], "score": round(float(scores[i]), 3)}
        for i in best
        if scores[i] >= MIN_SCORE
    ]
    return merge_adjacent(results)


def can_join(first, second):
    """Neighbouring passages are joined only within the same page/section, or between sentence ranges."""
    return first == second or (first.startswith("Sentence") and second.startswith("Sentence"))


def merge_adjacent(results):
    """Join retrieved passages that sit next to each other in the same document into one passage,
    so the model reads them as continuous text (e.g. both halves of the payment policy).
    Table rows and different PDF pages stay separate, so their citations stay precise."""
    merged = []
    for chunk in sorted(results, key=lambda c: c["position"]):
        previous = merged[-1] if merged else None
        if (previous and previous["doc_id"] == chunk["doc_id"] and chunk["position"] == previous["last_position"] + 1
                and can_join(previous["location"], chunk["location"])):
            if previous["location"] != chunk["location"]:  # "Sentences 1–3" + "Sentences 4–6" -> "Sentences 1–6"
                start = re.findall(r"\d+", previous["location"])[0]
                end = re.findall(r"\d+", chunk["location"])[-1]
                previous["location"] = f"Sentences {start}–{end}"
            separator = "\n" if chunk["uploaded"] else " "  # uploads keep their line structure
            previous["passage"] += separator + chunk["passage"]
            previous["text"] += separator + chunk["passage"]
            previous["score"] = max(previous["score"], chunk["score"])
            previous["last_position"] = chunk["position"]
        else:
            merged.append({**chunk, "last_position": chunk["position"]})
    return sorted(merged, key=lambda c: c["score"], reverse=True)  # best match first again


def list_documents():
    """Every indexed document with its file type and number of indexed passages."""
    documents = {}
    for chunk in INDEX[0]:
        doc = documents.setdefault(chunk["doc_id"], {
            "id": chunk["doc_id"], "title": chunk["title"], "date": chunk["date"],
            "file_type": chunk["file_type"], "uploaded": chunk["uploaded"], "passages": 0,
        })
        doc["passages"] += 1
    return list(documents.values())
