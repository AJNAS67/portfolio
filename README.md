# Muhammed Ajnas KP — Portfolio & Hybrid RAG Assistant ("Ask AJ")

Personal engineering portfolio built with **React 18**, **Vite 5**, **TypeScript**, **Tailwind CSS**, **shadcn/ui**, and a production-grade **Retrieval-Augmented Generation (RAG)** assistant backed by **Supabase `pgvector` + PostgreSQL Full-Text Search** and **Vercel Serverless Functions**.

## RAG Architecture Highlights

- **Ingestion & Structure-Aware Chunking** (`src/lib/rag/chunker.ts`, `api/_lib/parser.ts`):
  - Supports **PDF** (`unpdf`), **DOCX** (`mammoth`), **Markdown**, **TXT**, custom Bio/FAQ notes, and one-click **Sync Portfolio Data**.
  - Cleans PDF extraction artifacts (word-wrap hyphenation, unicode bullets, page footers), preserves resume section/company/project boundaries, enriches chunks with contextual headers (`[Source | Category | Section | Entity | Period]`), and uses SHA-256 hashing for idempotent updates.
- **Hybrid Search + Reciprocal Rank Fusion (RRF)** (`supabase/migrations/001_rag_schema.sql`, `src/lib/rag/rrf.ts`):
  - Combines **Dense Vector Cosine Similarity** (1536d HNSW index) with **Sparse PostgreSQL `tsvector` Full-Text Search** (GIN index) via **RRF** so both conceptual questions and exact entity/metric queries (`KINFRA`, `K-SWIFT`, `SuperTokens`, `28×`, `MCP`) retrieve accurately.
  - Supports optional **Cohere Rerank** (`COHERE_API_KEY`) and multi-turn **Conversational Query Rewriting**.
- **Provider-Agnostic AI Adapter** (`api/_lib/providers.ts`):
  - Supports **OpenAI** (`text-embedding-3-small` + `gpt-4o-mini`) and **Google Gemini** (`gemini-embedding-001` + `gemini-3.5-flash-lite`), both L2-normalized to **1536 dimensions** in `pgvector`.
- **Grounded SSE Streaming & Security** (`api/chat.ts`, `src/lib/rag/prompt.ts`):
  - Streams answers over Server-Sent Events with clickable source citations, strict anti-hallucination grounding, prompt-injection defense, IP rate limiting, and zero secret exposure in client bundles.

---

## Setup Guide

### 1. Install Dependencies

```sh
npm install
```

### 2. Provision Supabase Vector Database

1. Create a free project at [Supabase](https://supabase.com/).
2. Open the **SQL Editor** in your Supabase Dashboard and execute the entire migration script:
   - [`supabase/migrations/001_rag_schema.sql`](supabase/migrations/001_rag_schema.sql)
3. From **Project Settings → API**, copy your **Project URL** (`SUPABASE_URL`) and **service_role secret** (`SUPABASE_SERVICE_ROLE_KEY`).

### 3. Configure Environment Variables

Copy `.env.example` to `.env.local` (for local development) and fill in your credentials:

```sh
cp .env.example .env.local
```

Required variables:
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`
- Either `OPENAI_API_KEY` or `GEMINI_API_KEY` (set `AI_PROVIDER=openai`, `gemini`, or `auto`)
- `ADMIN_API_SECRET` (your passphrase to unlock `/admin/knowledge`)
- Optional: `COHERE_API_KEY` for cross-encoder reranking

> **Security Note:** Never prefix API keys or `SUPABASE_SERVICE_ROLE_KEY` with `VITE_`. Only server code under `api/` reads them.

> **Embedding Consistency:** If you switch between OpenAI and Gemini embeddings after indexing documents, re-upload or re-sync your documents so all stored vectors share the same embedding model space.

### 4. Run Locally

```sh
npm run dev
```

Vite starts on `http://localhost:8080` and automatically mounts all `/api/*` endpoints via local dev middleware (`api/_lib/viteApiPlugin.ts`).

### 5. Index Your Portfolio & Upload Your Resume

1. Visit `http://localhost:8080/admin/knowledge` directly (intentionally hidden from the public navbar).
2. Unlock with your `ADMIN_API_SECRET` passphrase.
3. Click **Sync Portfolio Data** to immediately index your portfolio sections (`About`, `Experience`, `Projects`, `Skills`).
4. Drag & drop your **Resume (PDF / DOCX / MD / TXT)** and add any extra **Bio / FAQ notes** (e.g., notice period, availability, role preferences).
5. Use the **Live Hybrid Retrieval Debugger** on `/admin/knowledge` to verify cosine similarity, FTS rank, and RRF scores, then test the **Ask AJ** floating widget on `/`.

---

## Verification Scripts

```sh
npx tsc --noEmit
npm run lint
npm test
npm run build
```

## Deploying to Render (Web Service — Frontend + API Together)

> **Important:** Do **not** deploy as a Render Static Site — static sites cannot execute `/api/chat` or `/api/admin/*`. Deploy as a **Render Web Service** (Node) instead (`render.yaml` is included).

1. In **Render Dashboard → New → Web Service** (or update your existing service settings):
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
2. Under **Environment → Environment Variables**, add all server secrets from `.env.example`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `AI_PROVIDER=gemini` (or `openai`)
   - `GEMINI_API_KEY` (or `OPENAI_API_KEY`)
   - `ADMIN_API_SECRET`
   - Leave `VITE_API_BASE_URL` unset/blank.
3. Deploy and verify `https://<your-service>.onrender.com/api/health`.

## Deploying to Vercel

1. Push the repository to GitHub and import it in [Vercel](https://vercel.com/).
2. Vercel automatically builds the Vite frontend (`dist/`) and deploys `api/*.ts` as serverless functions (`vercel.json` handles SPA routing for `/admin/knowledge`).
3. Add all server variables from `.env.example` in **Vercel → Project Settings → Environment Variables**, then redeploy.
