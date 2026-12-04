"""FastAPI app: retrieve relevant chunks, then ask Gemini to answer only from them."""
import json
import logging
import os
import re
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from retrieval import document_chunks, list_documents, merge_adjacent, rebuild_index, search
from uploads import MAX_BYTES, UploadError, delete_upload, save_upload

# The API key lives only in the project-root .env file and is never sent to the browser.
load_dotenv(Path(__file__).parent.parent / ".env")

# Logs show counts, document names, locations and scores. Passage text is logged only when
# LOG_PASSAGES=1 is set (for local debugging), so document contents stay out of normal logs.
logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(message)s")
log = logging.getLogger("assistant")
LOG_PASSAGES = os.getenv("LOG_PASSAGES") == "1"
WHOLE_DOCUMENT_CHUNKS = 15  # a focused document this small is sent to the model in full (~1,200 words)
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
# Time out after 60 s instead of hanging, and retry a few times on temporary errors (e.g. 503 busy).
client = genai.Client(
    api_key=os.environ["GEMINI_API_KEY"],
    http_options=types.HttpOptions(
        timeout=60_000, retry_options=types.HttpRetryOptions(attempts=4, initial_delay=2)
    ),
)

NOT_FOUND = "I couldn't find this in the company documents."

SYSTEM_INSTRUCTION = """You answer questions for an events company using ONLY the sources provided.
1. Use only facts stated in the sources. Never use general knowledge.
2. Name the source document for every fact you state.
3. If the sources do not contain the answer, set found=false and say:
   "I couldn't find this in the company documents." Do not guess.
4. Sources have dates. If two sources disagree, the most recent dated
   information is current. State the current value and when it takes effect
   (if the source says), then mention the older value and which document it came from.
5. Do not judge things the sources do not judge (e.g. "best"). Only report
   what the sources say.
6. Be complete: go through every passage and include every relevant rule,
   number, condition, lesson and recommendation, including general rules that
   also cover the specific case asked about (a rule for all vendors, payments
   or events also applies to a specific one). Do not summarise them away. Keep
   every clause of a relevant sentence, including advice and lead times.
7. Copy amounts exactly as written in the sources, including the ₹ symbol.
8. Format: one short opening sentence, then one bullet point ("- ") per fact,
   rule or lesson, so nothing relevant is left out.
9. The conversation so far is only there to understand follow-up questions
   (for example what "it" or "they" refers to). Facts must still come from the sources.
Each source passage is numbered, like [2]. Put those numbers only in "sources";
in the answer text, name the documents instead.
Return JSON: {"answer": string, "found": boolean, "sources": [numbers of the passages that support the answer]}"""

NOT_FOUND_RESULT = {"answer": NOT_FOUND, "found": False, "sources": []}

# Words that suggest a question refers back to the previous one ("What did it cost?").
FOLLOW_UP_WORDS = {"it", "its", "they", "them", "their", "that", "this", "those", "these", "there", "he", "she", "her", "him"}


def search_with_history(question, history, doc_id=None, k=5):
    """Search with the question. For a follow-up (or when nothing matched), search again with
    the previous question added, so "What did they charge?" still finds the right vendor."""
    chunks = search(question, k, doc_id)
    if history:
        words = set(re.findall(r"[a-z']+", question.lower()))
        if not chunks or words & FOLLOW_UP_WORDS:
            chunks = search(f"{history[-1]['question']} {question}", k, doc_id)
    return chunks


def retrieve(question, history, document_id=None):
    """Find the passages to give the model.
    - Focused on one document (e.g. one just uploaded): a small document is given in full, so
      nothing can be missed; a larger one is searched on its own.
    - Otherwise all documents are searched together.
    - When an uploaded document matches, its first passage is added as well: the top of a file
      usually says what it is and who it is about (a name, a title), and questions like
      "What is the person's name in this resume?" share no words with that line."""
    if document_id:
        chunks = document_chunks(document_id)
        if len(chunks) <= WHOLE_DOCUMENT_CHUNKS:
            return merge_adjacent([{**chunk, "score": 1.0} for chunk in chunks])
        return search_with_history(question, history, document_id, k=8)

    chunks = search_with_history(question, history)
    for doc_id in {chunk["doc_id"] for chunk in chunks if chunk["uploaded"]}:
        first = document_chunks(doc_id)[0]
        if not any(c["doc_id"] == doc_id and c["position"] <= first["position"] <= c["last_position"] for c in chunks):
            chunks.append({**first, "score": 0.0, "last_position": first["position"]})
    return chunks


def cited_chunks(numbers, chunks):
    """The retrieved passages the model cited by number. Numbers that don't exist are ignored."""
    cited = []
    for value in numbers:
        digits = re.sub(r"\D", "", str(value))  # accept 2, "2" or "[2]"
        number = int(digits) if digits else 0
        if 1 <= number <= len(chunks) and chunks[number - 1] not in cited:
            cited.append(chunks[number - 1])
    return cited


def check_numbers(answer, question, cited, chunks):
    """Every number in the answer must appear in a passage given to the model (or in the question).
    If it only appears in a retrieved passage the model forgot to cite, that passage is cited too.
    Returns the final list of cited passages, or None if a number appears in no passage at all."""
    for number in re.findall(r"\d+(?:[.,]\d+)*", answer):
        def contains(chunk):
            return number in chunk["text"] or number in chunk["date"] or number in chunk["location"]
        if number in question or any(contains(c) for c in cited):
            continue
        extra = next((c for c in chunks if contains(c)), None)
        if extra is None:
            return None
        cited.append(extra)
    return cited


def group_sources(cited):
    """One source per document, each listing the passages (with page/section) it supports."""
    sources = []
    for chunk in cited:
        source = next((s for s in sources if s["document"] == chunk["title"]), None)
        if source is None:
            source = {"document": chunk["title"], "date": chunk["date"], "file_type": chunk["file_type"], "passages": []}
            sources.append(source)
        source["passages"].append({"location": chunk["location"], "text": chunk["passage"]})
    return sources


def answer_question(question, history=(), document_id=None):
    """Answer one question. Used by the API and by run_tests.py (same code path).
    history: earlier turns of this chat as [{"question": ..., "answer": ...}], for follow-ups.
    document_id: optionally limit the question to one document."""
    history = list(history)[-3:]
    chunks = retrieve(question, history, document_id)
    log.info("Question (%d chars)%s -> %d passage(s): %s", len(question),
             f" [focused on {document_id}]" if document_id else "", len(chunks),
             "; ".join(f"{c['title']} · {c['location']} (score {c['score']})" for c in chunks) or "none")
    if LOG_PASSAGES:
        for c in chunks:
            log.info("   passage from %s · %s: %s", c["title"], c["location"], c["passage"][:200].replace("\n", " / "))
    if not chunks:  # nothing relevant: do not call the model at all, so it cannot guess
        log.info("No passage above the threshold: answered 'not found' without calling Gemini.")
        return NOT_FOUND_RESULT

    passages = "\n\n".join(
        f"[{number}] [Source: {c['title']} | {c['location']} | "
        f"Date: {c['date']}{' (upload date)' if c['uploaded'] else ''}]\n{c['passage']}"
        for number, c in enumerate(chunks, start=1)
    )
    contents = f"Sources:\n\n{passages}\n\n"
    if history:
        conversation = "\n".join(f"User: {turn['question']}\nAssistant: {turn['answer']}" for turn in history)
        contents += f"Conversation so far (context only):\n{conversation}\n\n"
    contents += f"Question: {question}"

    response = client.models.generate_content(
        model=MODEL,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0,
            # Plain JSON mode. (A strict response_schema made the model garble the ₹ sign.)
            response_mime_type="application/json",
        ),
    )
    result = json.loads(response.text)
    log.info("Gemini replied: found=%s, cited passages=%s", result.get("found"), result.get("sources"))
    if not result.get("found"):
        return NOT_FOUND_RESULT

    # Remove passage markers like "[1]" or "[1, 3]" if the model still put them in the text.
    answer = re.sub(r"\s*\[\d+(?:,\s*\d+)*\]", "", result.get("answer", "")).strip()

    # Keep only passages we actually retrieved, then check the answer's numbers against them.
    cited = cited_chunks(result.get("sources", []), chunks)
    cited = check_numbers(answer, question, cited, chunks) if cited else None

    # No source, no answer: every answer must be backed by passages we gave the model.
    if not cited:
        log.warning("Answer rejected: no valid citation, or a number not found in any source.")
        return NOT_FOUND_RESULT
    return {"answer": answer, "found": True, "sources": group_sources(cited)}


app = FastAPI(title="Company Knowledge Assistant")
app.add_middleware(  # only the Vite dev server may call this API from a browser
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


class Turn(BaseModel):
    question: str
    answer: str


class AskRequest(BaseModel):
    question: str
    history: list[Turn] = []  # earlier turns of the same chat, for follow-up questions
    document_id: str | None = None  # set when the user asks about one specific document


@app.get("/api/health")
def health():
    return {"status": "ok", "model": MODEL}


@app.post("/api/ask")
def ask(request: AskRequest):
    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Please type a question.")
    if request.document_id and not document_chunks(request.document_id):
        raise HTTPException(status_code=404, detail="That document is no longer in the knowledge base.")
    try:
        return answer_question(question, [turn.model_dump() for turn in request.history], request.document_id)
    except errors.APIError as error:  # Gemini answered with an error
        log.error("Gemini call failed: %s", error.code)
        if error.code == 429:
            raise HTTPException(status_code=503, detail="The AI service is busy (usage limit reached). Please wait a minute and try again.")
        raise HTTPException(status_code=502, detail="The AI service returned an error. Please try again.")
    except Exception as error:  # e.g. timeout, network problem, or a reply that isn't valid JSON
        log.error("Gemini call failed: %s", type(error).__name__)
        raise HTTPException(status_code=502, detail="The AI service failed. Please try again.")


@app.get("/api/documents")
def documents():
    return list_documents()


@app.post("/api/documents")
def upload_document(file: UploadFile):
    data = file.file.read(MAX_BYTES + 1)  # read at most one byte over the limit
    existing_titles = {doc["title"] for doc in list_documents()}
    try:
        document = save_upload(file.filename or "", data, existing_titles)
    except UploadError as error:
        log.warning("Upload rejected: %s (%s)", file.filename, error)
        raise HTTPException(status_code=400, detail=str(error))
    all_chunks = rebuild_index()  # the new document is searchable from the next question on
    created = sum(chunk["doc_id"] == document["id"] for chunk in all_chunks)
    log.info("Indexed '%s': %d chunks created; the search index now holds %d chunks", document["title"], created, len(all_chunks))
    return next(doc for doc in list_documents() if doc["id"] == document["id"])


@app.delete("/api/documents/{document_id}")
def remove_document(document_id: str):
    if not delete_upload(document_id):
        raise HTTPException(status_code=404, detail="Uploaded document not found. Built-in documents can't be deleted.")
    all_chunks = rebuild_index()
    log.info("Deleted document %s; the search index now holds %d chunks", document_id, len(all_chunks))
    return {"deleted": document_id}
