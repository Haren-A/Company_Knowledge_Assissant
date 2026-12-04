# Company Knowledge Assistant

A small, working prototype of an internal knowledge assistant for an experiential events company. Staff ask questions in plain language and get answers **only** from the company's documents, with the source document named for every answer. If the documents don't contain the answer, the assistant says so instead of guessing.

Built for Part D of an AI Engineering Intern take-home assessment. The written answers for Parts A, B, C, E and F are in [Haren_A_AI_Engineering_Intern_Assessment.pdf](Haren_A_AI_Engineering_Intern_Assessment.pdf).

> This is a prototype, not a production system. It has no login, no access control and no database. See [Known limitations](#known-limitations).

## Problem

The company (120 people, 400+ events) keeps what it has learned in scattered documents: vendor rate sheets, payment policies and event recaps. Finding "what did we pay that vendor last time?" or "what went wrong in Goa?" means asking colleagues or searching files by hand. A general chatbot can't help: it doesn't know these documents and may invent an answer that sounds right.

## Key features

- **Grounded answers:** answers come only from retrieved passages. Every answer names its source documents.
- **Honest not-found:** if nothing relevant is retrieved, the model is not called at all. If the model can't answer from the passages, the user sees "I couldn't find this in the company documents."
- **Checked citations:** the code accepts only citations of passages that were actually retrieved. It rejects an answer containing a number (price, date, count) that appears in no source passage.
- **Conflicting information:** every passage carries its document's date. When sources disagree, the newer one is treated as current and the older value is mentioned (see test question 5).
- **Clickable sources:** each source chip shows the document, date and location (sentence range, table row, PDF page or section). Clicking it shows the exact passage.
- **Document upload:** add PDF, DOCX or TXT files (up to 10 MB). They are searchable immediately and can be deleted. Click a document to ask about that document only.
- **Chat:** history is saved in the browser, follow-up questions work ("What did they charge?"), and errors show a message with a Retry button.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 4, lucide-react icons |
| Backend | Python 3.12, FastAPI, Uvicorn |
| Retrieval | TF-IDF with scikit-learn, cosine similarity |
| Generation | Google Gemini API (`google-genai` SDK), default model `gemini-3.5-flash-lite` |
| Document parsing | `pypdf` for PDF; DOCX via Python's built-in `zipfile` and XML |

Not used: LangChain, LlamaIndex, vector databases, embeddings (in the app), Docker or any other database.

## System architecture

```mermaid
flowchart LR
    U[User in browser] -->|question| FE[React + Vite frontend]
    FE -->|POST /api/ask via Vite proxy| API[FastAPI backend]
    subgraph Backend
      API --> R[Retriever: TF-IDF + cosine similarity]
      R --> IDX[(In-memory index of chunks)]
      DOCS[5 built-in .md documents + uploaded PDF/DOCX/TXT] --> CH[Extract + chunk + add metadata] --> IDX
      R -->|top 5 passages above 0.1| P[Prompt with numbered, dated passages]
      P --> G[Gemini API: one call, temperature 0, JSON]
      G --> V[Citation + number check]
    end
    R -->|nothing above 0.1| NF[Not-found answer, no LLM call]
    V -->|valid| FE
    V -->|invalid| NF
    NF --> FE
```

The Gemini API key stays on the server in `.env`. The browser only talks to the backend through the Vite proxy (`/api` → `localhost:8000`).

## RAG methodology

This is a small retrieval-augmented generation (RAG) pipeline written by hand, with no framework.

1. **Loading:** `backend/retrieval.py` reads the five documents in `backend/data/`. Each has a header with its title, type and date. Uploaded files are read from `backend/uploads/`.
2. **Chunking:**
   - Policies and recaps are split into groups of 3 sentences, capped at 150 words.
   - The rate sheet becomes one chunk per vendor row, with the column names repeated (`Vendor: Stagecraft Lights | City: Mumbai | ...`).
   - Uploads are split by section: a short heading line starts a new section, and sections are capped at about 80 words.
   - Every chunk keeps its document title, date and location. The title is included in the searchable text.
3. **TF-IDF:** each chunk becomes a vector of word weights. A word weighs more if it is frequent in that chunk and rare across all chunks.
   - English stop words are removed.
   - Single words and two-word phrases are used.
   - A light stemmer maps "projects" to "project".
4. **Cosine similarity:** the question is turned into a vector the same way, and compared to every chunk by the cosine of the angle between the vectors (0 = no shared words, 1 = identical).
5. **Selection:** the 5 highest-scoring chunks are kept if they score at least 0.1. Neighbouring chunks from the same document are joined into one passage.
6. **Generation:** one Gemini call (temperature 0, JSON output).
   - The passages are numbered and labelled `[Source: title | location | Date: date]`.
   - The system instruction says: use only these sources, name the document for every fact, newest date wins, no judgements the documents don't make (such as "best").
   - The model returns `{answer, found, sources: [passage numbers]}`.
7. **Validation in code:**
   - Cited numbers must point to retrieved passages.
   - Every number in the answer must appear in a passage.
   - If `found` is false or no valid citation remains, the user gets the not-found answer.

## Retrieval and generation workflow

1. The user types a question. The frontend sends `POST /api/ask` with `{question, history, document_id}`.
2. The backend retrieves passages. Follow-up questions also search with the previous question.
3. No passage above the threshold: return not-found (no Gemini call).
4. Otherwise: build the prompt, call Gemini, and validate the citations and numbers.
5. Return `{answer, found, sources}`. Each source lists `{document, date, file_type, passages: [{location, text}]}`.
6. The frontend shows the answer, the "Grounded in N sources" badge and clickable source chips.

## Project structure

```
company_knowledge_assistant/
├── .env.example              # GEMINI_API_KEY placeholder (copy to .env)
├── README.md
├── TEST_RESULTS.md           # real outputs of the six test questions
├── Haren_A_AI_Engineering_Intern_Assessment.pdf
├── backend/
│   ├── app.py                # FastAPI app, prompt, Gemini call, citation checks
│   ├── retrieval.py          # loading, chunking, TF-IDF search
│   ├── uploads.py            # PDF/DOCX/TXT text extraction and storage
│   ├── run_tests.py          # runs the six questions, writes TEST_RESULTS.md
│   ├── requirements.txt
│   └── data/                 # the five sample documents (fictional)
├── frontend/
│   ├── index.html, vite.config.ts, package.json
│   └── src/                  # App.tsx, components/, documents.ts, types.ts
└── research/
    ├── embedding_comparison.py          # Part C experiment: TF-IDF vs Gemini embeddings
    └── embedding_comparison_results.md
```

## Prerequisites

- Python 3.10 or newer
- Node.js 20 or newer
- A Google Gemini API key ([Google AI Studio](https://aistudio.google.com/))

## Setup and run (4 steps)

First create `.env` in the project root with your key (see `.env.example`):

```
GEMINI_API_KEY=your_key_here
```

1. **Install the backend** (from the project root):
   ```
   python -m venv .venv
   .venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
   pip install -r backend/requirements.txt
   ```
2. **Run the backend** on port 8000:
   ```
   cd backend
   uvicorn app:app --port 8000
   ```
3. **Run the frontend** in a second terminal:
   ```
   cd frontend
   npm install
   npm run dev
   ```
4. **Open http://localhost:5173** and ask a question, for example "What is the current day rate for Stagecraft Lights?"

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | yes | Gemini API key. Read only on the server; never sent to the browser. |
| `GEMINI_MODEL` | no | Overrides the default model `gemini-3.5-flash-lite`. |
| `LOG_PASSAGES` | no | Set to `1` to also log retrieved passage text (local debugging only). |

## Tests

```
cd backend
python run_tests.py          # all six questions (six real Gemini calls)
python run_tests.py 2 5      # only questions 2 and 5
```

The script sends the six assessment questions through the same `answer_question()` function the API uses. It checks each answer against the acceptance criteria (required facts, `found`, cited documents) and writes the verbatim outputs to [TEST_RESULTS.md](TEST_RESULTS.md). Latest run: **6 of 6 pass**.

The Part C retrieval experiment (about 70 embedding calls):

```
python research/embedding_comparison.py
```

## Known limitations

- **Keyword matching:** TF-IDF matches words, not meanings.
  - "photographer" doesn't match "Photography", and "lose electricity" doesn't match "lost power".
  - In the Part C experiment, TF-IDF found the answer for 9 of 12 questions; Gemini embeddings found all 12.
- **Fixed threshold:** the 0.1 minimum score was tuned by hand on five documents and will not transfer to thousands.
- **Dates come from document headers:** the newest-wins rule uses the document date, not the date a fact takes effect. Uploaded files are dated by upload day.
- **Vague questions:** "What is the person's name?" without saying which document may come back not-found when all documents are searched. Select the document first.
- **Scanned PDFs:** files with no text layer are rejected (no OCR). Tables and multi-column PDFs may extract in the wrong order.
- **Prototype only:** no authentication, no per-user permissions, no audit log. The index lives in memory and is rebuilt on start. Chat history is stored only in this browser.

## Future improvements

- **Hybrid retrieval:** keyword search plus embeddings (e.g. Gemini Embedding 2), with a reranker, and an evaluation set to measure it.
- **Metadata:** effective dates and "supersedes" links on facts such as rates, so conflicts are resolved by the date a value takes effect.
- **Access control:** login (company SSO) and per-document permissions, applied at retrieval time.
- **Ingestion:** connectors for shared drives (e.g. Google Drive), OCR for scanned files, slide decks, and scheduled re-indexing.
- **Storage:** a persistent index and a database for documents and chat history.
- **Monitoring:** answer quality, not-found rate and user feedback.
