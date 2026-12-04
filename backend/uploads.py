"""Uploaded documents: extract text from PDF, DOCX or TXT files, store it, and delete it.

Each upload is saved as one JSON file in backend/uploads/ holding the extracted text
split into "blocks" (a PDF page, a DOCX section, or the whole TXT file), so it
survives a server restart. retrieval.py chunks and indexes these blocks.
"""
import io
import json
import logging
import re
import uuid
import zipfile
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

from pypdf import PdfReader

log = logging.getLogger("assistant")
UPLOAD_DIR = Path(__file__).parent / "uploads"
ALLOWED_TYPES = ("pdf", "docx", "txt")
MAX_BYTES = 10 * 1024 * 1024  # 10 MB
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"  # XML namespace used in .docx


class UploadError(ValueError):
    """A problem with the uploaded file that we can explain to the user."""


def extract_pdf(data):
    """One block per page, so answers can cite page numbers."""
    reader = PdfReader(io.BytesIO(data))
    return [{"location": f"Page {number}", "text": page.extract_text() or ""}
            for number, page in enumerate(reader.pages, start=1)]


def extract_docx(data):
    """A .docx file is a zip archive; the text lives in word/document.xml.
    Paragraphs styled as headings start a new section, so answers can cite sections."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        root = ElementTree.fromstring(archive.read("word/document.xml"))
    blocks = [{"location": None, "text": ""}]  # text before the first heading
    for paragraph in root.iter(f"{WORD}p"):
        text = "".join(node.text or "" for node in paragraph.iter(f"{WORD}t")).strip()
        if not text:
            continue
        style = paragraph.find(f"{WORD}pPr/{WORD}pStyle")
        style_name = style.get(f"{WORD}val", "").lower() if style is not None else ""
        if style_name.startswith("heading") or style_name == "title":
            blocks.append({"location": f"Section: {text}", "text": ""})
        else:
            blocks[-1]["text"] += text + "\n"  # keep one paragraph per line
    return blocks


def extract_txt(data):
    return [{"location": None, "text": data.decode("utf-8", errors="replace")}]


EXTRACTORS = {"pdf": extract_pdf, "docx": extract_docx, "txt": extract_txt}


def tidy_lines(text):
    """Collapse repeated spaces within each line, drop blank lines, keep line breaks."""
    lines = (" ".join(line.split()) for line in text.splitlines())
    return "\n".join(line for line in lines if line)


def save_upload(filename, data, existing_titles):
    """Check, extract and store one uploaded file. Returns the stored document."""
    file_type = Path(filename).suffix.lower().lstrip(".")
    if file_type not in ALLOWED_TYPES:
        raise UploadError("Only PDF, DOCX and TXT files are supported.")
    if not data:
        raise UploadError("The file is empty.")
    if len(data) > MAX_BYTES:
        raise UploadError("The file is larger than 10 MB.")

    try:
        blocks = EXTRACTORS[file_type](data)
    except Exception:
        raise UploadError(f"Could not read this file. Is it a valid {file_type.upper()} file?")

    # Tidy spaces inside each line but KEEP the line breaks: they carry the document's structure
    # (headings, a name on its own line, list items). Then drop empty blocks.
    blocks = [{"location": b["location"], "text": tidy_lines(b["text"])} for b in blocks]
    blocks = [b for b in blocks if b["text"]]
    if not blocks:
        raise UploadError("No text found in this file. Scanned PDFs (images) are not supported.")
    log.info("Upload received: %s (%s, %d bytes) -> %d characters extracted from %d page(s)/section(s)",
             filename, file_type.upper(), len(data), sum(len(b["text"]) for b in blocks), len(blocks))

    base_title = " ".join(Path(filename).stem.replace("_", " ").split()) or "Untitled"
    title, number = base_title, 2
    while title in existing_titles:  # keep titles unique, e.g. "Notes (2)"
        title = f"{base_title} ({number})"
        number += 1

    document = {
        "id": uuid.uuid4().hex[:12],
        "title": title,
        "file_type": file_type.upper(),
        "date": date.today().isoformat(),  # upload date (the document's own date is unknown)
        "blocks": blocks,
    }
    UPLOAD_DIR.mkdir(exist_ok=True)
    (UPLOAD_DIR / f"{document['id']}.json").write_text(json.dumps(document, ensure_ascii=False), encoding="utf-8")
    return document


def load_uploads():
    """All stored uploads, oldest first."""
    if not UPLOAD_DIR.exists():
        return []
    documents = [json.loads(path.read_text(encoding="utf-8")) for path in UPLOAD_DIR.glob("*.json")]
    return sorted(documents, key=lambda doc: (doc["date"], doc["title"]))


def delete_upload(document_id):
    """Delete one stored upload. Returns False if there is no such upload."""
    if not re.fullmatch(r"[0-9a-f]{12}", document_id):  # ids are ours; never treat input as a path
        return False
    path = UPLOAD_DIR / f"{document_id}.json"
    if not path.exists():
        return False
    path.unlink()
    return True
