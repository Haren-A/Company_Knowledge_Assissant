"""Part C experiment: does Gemini Embedding 2 retrieve better than the prototype's TF-IDF?

Uses the same chunks as the app (the five built-in documents only; uploads are ignored).
For each question it records the rank of the first chunk that contains the answer, for:
  - TF-IDF (the prototype's retriever, including its 0.1 minimum score),
  - gemini-embedding-001 (task types RETRIEVAL_DOCUMENT / RETRIEVAL_QUERY),
  - gemini-embedding-2 (task given in the text, as its docs describe).
Embeddings use 768 dimensions and cosine similarity. One API call per text (about 70 calls).

Run from the project root:  .venv/Scripts/python research/embedding_comparison.py
Writes research/embedding_comparison_results.md
"""
import datetime
import os
import sys
from pathlib import Path

import numpy as np
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
load_dotenv(ROOT / ".env")

import retrieval  # noqa: E402  (the app's own chunking and TF-IDF)
from google import genai  # noqa: E402
from google.genai import types  # noqa: E402

retrieval.load_uploads = lambda: []  # compare on the five built-in documents only
CHUNKS = retrieval.rebuild_index()
_, VECTORIZER, MATRIX = retrieval.INDEX

# (label, question, document id, text the correct chunk must contain)
QUESTIONS = [
    ("Q1", "Which sound vendor did we use for the Jaipur event, and what did it cost?", "03_recap_jaipur_product_launch", "₹55,000"),
    ("Q2", "What is our policy on advance payments to new vendors?", "01_vendor_payment_policy", "maximum advance is 20%"),
    ("Q3", "300-person offsite in Goa in monsoon: what did we learn last time?", "04_recap_goa_leadership_offsite", "indoor backup"),
    ("Q5", "What is the current day rate for Stagecraft Lights?", "03_recap_jaipur_product_launch", "₹52,000"),
    ("Q6", "Find our past work for a pharma client launch.", "05_recap_mumbai_pharma_launch", "180 cardiologists"),
    # Paraphrases: the same facts asked without the documents' own key words.
    ("P1", "Which photographer have we hired before?", None, "Frame & Light"),
    ("P2", "How much upfront money can we give a supplier we've never used?", "01_vendor_payment_policy", "maximum advance is 20%"),
    ("P3", "Did we ever lose electricity during a talk?", "04_recap_goa_leadership_offsite", "lost power"),
    ("P4", "Can I pay a supplier in cash?", "01_vendor_payment_policy", "Cash payments"),
    ("P5", "How long did the doctors' approval process take?", "05_recap_mumbai_pharma_launch", "9 working days"),
    ("P6", "Who helped us get permissions from local authorities in Goa?", None, "permits"),
    ("P7", "What did the client think of the heart-medicine event?", "05_recap_mumbai_pharma_launch", "9/10"),
]
# Questions the documents cannot answer: used to compare the top scores (threshold setting).
UNANSWERABLE = [
    ("N1", "Who is the best photographer we have worked with in Hyderabad?"),
    ("N2", "What is our maternity leave policy?"),
    ("N3", "What is the capital of France?"),
]


def is_answer(chunk, doc_id, needle):
    return (doc_id is None or chunk["doc_id"] == doc_id) and needle in chunk["passage"]


def rank_of_answer(scores, doc_id, needle):
    order = np.argsort(-scores)
    return next(r for r, i in enumerate(order, start=1) if is_answer(CHUNKS[i], doc_id, needle))


def tfidf_scores(question):
    return (VECTORIZER.transform([question]) @ MATRIX.T).toarray()[0]  # rows are L2-normalised = cosine


client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])


def embed(model, text, task_type=None):
    config = types.EmbedContentConfig(output_dimensionality=768, task_type=task_type)
    vector = np.array(client.models.embed_content(model=model, contents=text, config=config).embeddings[0].values)
    return vector / np.linalg.norm(vector)  # reduced dimensions must be normalised before cosine


def embedding_scorer(model):
    if model == "gemini-embedding-2":  # no task_type for this model: the task goes in the text
        docs = np.array([embed(model, f"title: {c['title']} | text: {c['passage']}") for c in CHUNKS])
        return lambda q: docs @ embed(model, f"task: search result | query: {q}")
    docs = np.array([embed(model, f"{c['title']}: {c['passage']}", "RETRIEVAL_DOCUMENT") for c in CHUNKS])
    return lambda q: docs @ embed(model, q, "RETRIEVAL_QUERY")


METHODS = {"TF-IDF": tfidf_scores}
for model_id in ("gemini-embedding-001", "gemini-embedding-2"):
    print("Embedding chunks with", model_id, flush=True)
    METHODS[model_id] = embedding_scorer(model_id)

rows, top_scores = [], {name: {"answerable": [], "unanswerable": []} for name in METHODS}
for label, question, doc_id, needle in QUESTIONS:
    row = [label, question]
    for name, scorer in METHODS.items():
        scores = scorer(question)
        rank = rank_of_answer(scores, doc_id, needle)
        top_scores[name]["answerable"].append(scores.max())
        cell = str(rank)
        if name == "TF-IDF" and scores[np.argsort(-scores)[rank - 1]] < retrieval.MIN_SCORE:
            cell += " (below 0.1: dropped)"
        row.append(cell)
    rows.append(row)
for label, question in UNANSWERABLE:
    for name, scorer in METHODS.items():
        top_scores[name]["unanswerable"].append(scorer(question).max())


def hit_at_5(column):
    return sum(r[column].split()[0].isdigit() and int(r[column].split()[0]) <= 5 and "dropped" not in r[column] for r in rows)


names = list(METHODS)
lines = [
    "# Retrieval comparison: TF-IDF vs Gemini embeddings",
    "",
    f"Run on {datetime.date.today()} by `research/embedding_comparison.py` over the app's {len(CHUNKS)} chunks "
    "of the five built-in documents. Embeddings: 768 dimensions, cosine similarity.",
    "Each cell is the rank of the first chunk that contains the answer (1 = best). "
    "The app sends the top 5 to Gemini, so rank 1-5 counts as a hit.",
    "",
    "| # | Question | " + " | ".join(names) + " |",
    "|---|---|" + "---|" * len(names),
    *("| " + " | ".join(r) + " |" for r in rows),
    "",
    "**Hits in the top 5** (of " + str(len(rows)) + "): " + ", ".join(f"{n}: {hit_at_5(i + 2)}" for i, n in enumerate(names)),
    "",
    "## Highest score per question (for setting a 'nothing relevant' threshold)",
    "",
    "| Method | Answerable questions: lowest top score | Unanswerable questions (N1-N3): top scores |",
    "|---|---|---|",
    *(f"| {n} | {min(s['answerable']):.3f} | {', '.join(f'{x:.3f}' for x in s['unanswerable'])} |" for n, s in top_scores.items()),
    "",
    "Unanswerable questions: " + "; ".join(f"{label}: {q}" for label, q in UNANSWERABLE),
]
out = Path(__file__).with_name("embedding_comparison_results.md")
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))
