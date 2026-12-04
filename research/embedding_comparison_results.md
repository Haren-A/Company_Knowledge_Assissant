# Retrieval comparison: TF-IDF vs Gemini embeddings

Run on 2026-12-04 by `research/embedding_comparison.py` over the app's 15 chunks of the five built-in documents. Embeddings: 768 dimensions, cosine similarity.
Each cell is the rank of the first chunk that contains the answer (1 = best). The app sends the top 5 to Gemini, so rank 1-5 counts as a hit.

| # | Question | TF-IDF | gemini-embedding-001 | gemini-embedding-2 |
|---|---|---|---|---|
| Q1 | Which sound vendor did we use for the Jaipur event, and what did it cost? | 4 | 1 | 2 |
| Q2 | What is our policy on advance payments to new vendors? | 1 | 1 | 1 |
| Q3 | 300-person offsite in Goa in monsoon: what did we learn last time? | 2 | 2 | 2 |
| Q5 | What is the current day rate for Stagecraft Lights? | 2 | 2 | 2 |
| Q6 | Find our past work for a pharma client launch. | 3 | 1 | 2 |
| P1 | Which photographer have we hired before? | 7 (below 0.1: dropped) | 1 | 1 |
| P2 | How much upfront money can we give a supplier we've never used? | 1 (below 0.1: dropped) | 1 | 1 |
| P3 | Did we ever lose electricity during a talk? | 12 (below 0.1: dropped) | 1 | 1 |
| P4 | Can I pay a supplier in cash? | 1 | 1 | 1 |
| P5 | How long did the doctors' approval process take? | 1 | 1 | 1 |
| P6 | Who helped us get permissions from local authorities in Goa? | 1 | 1 | 1 |
| P7 | What did the client think of the heart-medicine event? | 1 | 2 | 1 |

**Hits in the top 5** (of 12): TF-IDF: 9, gemini-embedding-001: 12, gemini-embedding-2: 12

## Highest score per question (for setting a 'nothing relevant' threshold)

| Method | Answerable questions: lowest top score | Unanswerable questions (N1-N3): top scores |
|---|---|---|
| TF-IDF | 0.000 | 0.111, 0.129, 0.000 |
| gemini-embedding-001 | 0.656 | 0.679, 0.553, 0.494 |
| gemini-embedding-2 | 0.689 | 0.741, 0.578, 0.568 |

Unanswerable questions: N1: Who is the best photographer we have worked with in Hyderabad?; N2: What is our maternity leave policy?; N3: What is the capital of France?
