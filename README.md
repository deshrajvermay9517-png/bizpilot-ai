# BizPilot AI 2.0

**AI-assisted business operations for local service businesses.** Manage leads, appointments, invoices, and reviews, then ask grounded questions across your business records and private knowledge base.

Live demo: [bizpilot-ai-ten.vercel.app](https://bizpilot-ai-ten.vercel.app)

## What it includes

- Lead CRM, appointments, invoices, reviews, reports, and subscription screens.
- IBM watsonx.ai Granite follow-up drafts and Ask BizPilot business chat.
- Private PDF and notes ingestion with page-aware chunk citations.
- Owner-scoped lead, invoice, and revenue summaries in chat answers.
- Responsive dashboard navigation and knowledge base management at `/dashboard/ask`.

## Architecture

```mermaid
flowchart LR
  UI[Next.js dashboard] -->|Bearer Supabase session| API[Authenticated API routes]
  API -->|PDF or notes| INGEST[Document ingestion]
  INGEST -->|Original file| STORE[(Private Supabase Storage)]
  INGEST -->|Text chunks + 384d embeddings| DB[(Supabase Postgres + pgvector)]
  INGEST -->|Embedding requests| WX[IBM watsonx.ai]
  API -->|Question embedding| WX
  API -->|match_knowledge_chunks RPC| DB
  API -->|Owner-scoped leads + invoices| DB
  API -->|Grounded prompt| WX
  WX -->|Granite answer + citation indexes| API
  API -->|Answer, source citations, metrics| UI
```

### Ask BizPilot RAG flow

1. The signed-in owner uploads a PDF or plain text notes in the dashboard. The authenticated `POST /api/ai/documents` route validates the input, extracts and chunks text, and creates embeddings with the configured watsonx embedding model.
2. The original file is stored in the private `bizpilot-knowledge` bucket. The document and chunks are stored in `public.knowledge_documents` and `public.knowledge_chunks`; vectors use `extensions.vector(384)`.
3. On `POST /api/ai/ask`, the route embeds the question and calls `public.match_knowledge_chunks`. The RPC sorts by cosine distance, joins the source filename/page metadata, and is restricted to the authenticated owner through `auth.uid()`, invoker permissions, and RLS.
4. The route reads that owner's leads and invoices through the same bearer-authenticated Supabase client, calculates business metrics server-side, and sends bounded records plus retrieved document evidence to Granite.
5. Granite returns an answer and citation indexes. The server maps only valid indexes back to retrieved source chunks and returns `{ answer, citations, supportingMetrics }` to the UI.

Retrieved text and business records are treated as untrusted prompt context. The model cannot execute SQL; chat queries use fixed, read-only Supabase operations. Business metrics are calculated in application code and returned alongside the answer.

## Stack

- [Next.js 16](https://nextjs.org/) App Router, React 19, and TypeScript.
- Tailwind CSS 4 and Lucide React.
- Supabase Auth, Postgres, private Storage, and row-level security.
- PostgreSQL `pgvector` with a 384-dimension cosine index.
- IBM watsonx.ai embeddings and Granite text generation.
- Razorpay test-mode checkout flows.

## Local setup

### Requirements

- Node.js `20.16+` and below `21`, or Node.js `22.3+`.
- npm.
- A Supabase project and an IBM watsonx.ai project with an API key, a Granite generation model, and an embedding model that returns exactly 384 dimensions.

### Install and configure

```bash
npm install
cp .env.example .env.local
```

Set the values in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key

NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_your_key_id
RAZORPAY_KEY_SECRET=your-razorpay-key-secret
RAZORPAY_WEBHOOK_SECRET=your-razorpay-webhook-secret

WATSONX_API_KEY=your-ibm-cloud-api-key
WATSONX_PROJECT_ID=your-watsonx-project-id
WATSONX_URL=https://your-region.ml.cloud.ibm.com
WATSONX_MODEL_ID=your-granite-generation-model-id
WATSONX_EMBEDDING_MODEL_ID=your-384-dimension-embedding-model-id
```

Keep IBM and Razorpay secrets server-side. Do not add the `NEXT_PUBLIC_` prefix to them or commit real credentials. Configure the same server variables in your deployment environment.

### Apply the Supabase migrations

Apply these SQL migrations in order to the Supabase project:

1. `supabase/migrations/20261213090000_ask_bizpilot_foundation.sql` — private bucket, document/chunk tables, RLS, and vector index.
2. `supabase/migrations/20261213100000_ask_bizpilot_ingestion.sql` — text-note support and authenticated inserts.
3. `supabase/migrations/20261213110000_ask_bizpilot_retrieval.sql` — owner-scoped `match_knowledge_chunks` RPC.

The app also uses the existing profile, leads, invoices, appointments, billing, and review tables. Apply those project migrations as appropriate for a new Supabase project.

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign in, and go to **Ask BizPilot** in the dashboard sidebar. Add PDFs (up to 4 MB) or plain text notes, then ask questions about your sources, leads, invoices, and revenue.

## Verification

```bash
npm test
npm run build
```

The test suite covers document ingestion, watsonx configuration/generation, vector retrieval, metric aggregation, prompt grounding, and citation validation.

## Security and data handling

- Dashboard routes require a Supabase-authenticated session. AI API calls carry that session as a bearer token.
- Knowledge documents and chunks use owner-scoped RLS. The vector RPC is `SECURITY INVOKER`, checks `auth.uid()`, returns ready documents only, and limits matches.
- Source files are held in a private Storage bucket with user-folder policies.
- Leads and invoices are queried with both the authenticated bearer token and the owner's `user_id`; only bounded record summaries are included in the AI context.
- The model receives no credentials and cannot run generated SQL. Citation records are resolved from retrieved rows on the server.
- Razorpay is configured for test mode in the sample setup. Do not use test keys for real payments.
