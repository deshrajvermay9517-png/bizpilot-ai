# BizPilot AI 2.0

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ecf8e?logo=supabase)](https://supabase.com/)
[![Google Gemini API](https://img.shields.io/badge/AI-Google%20Gemini-4285F4?logo=googlegemini&logoColor=white)](https://ai.google.dev/gemini-api/docs)
[![pgvector](https://img.shields.io/badge/Search-pgvector%20384d-5b4fc4)](https://github.com/pgvector/pgvector)

**Automate Leads, Bookings & Payments with AI Operations**

🔗 **Live Demo:** [https://bizpilot-ai-ten.vercel.app](https://bizpilot-ai-ten.vercel.app)

BizPilot AI is a unified business operations platform for local service businesses such as tutoring centers, salons, cleaning agencies, and local contractors. It brings lead tracking, calendar scheduling, invoice collection, and customer feedback into one responsive dashboard. **BizPilot AI 2.0** adds Ask BizPilot, a grounded assistant that can answer questions using a signed-in owner's business records and uploaded knowledge sources.

---

## 📸 Screenshots

| Landing Page Hero | Owner Analytics Dashboard |
|---|---|
| ![Landing Page Hero](./screenshots/landing-page-hero.jpeg) | ![Owner Dashboard](./screenshots/owner-dashboard.jpeg) |

| Lead CRM & Detail Panel | Razorpay Checkout (Test Mode) |
|---|---|
| ![Lead CRM Detail Panel](./screenshots/lead-crm-detail-panel.jpeg) | ![Razorpay Checkout Test Mode](./screenshots/razorpay-checkout.jpeg) |

### Ask BizPilot · Knowledge Base and Grounded Chat

![Ask BizPilot knowledge base upload, source list, and grounded business chat](./screenshots/ask-bizpilot-dashboard.png)

---

## ⚡ Key Features

1. **Operations Landing Page**: Product suites, business use cases, FAQs, and subscription plans connected to legal information.
2. **Interactive Onboarding Wizard**: Configure business preferences, payment methods, working hours, and goals with saved state.
3. **Owner Dashboard**: View outstanding invoices, conversion rates, upcoming appointments, recent leads, and revenue trends.
4. **Lead CRM**: Search and filter leads, view lead histories, and prepare personalized follow-up messages.
5. **AI Follow-up Generator**: Generate reviewable messages in English or Hinglish with professional, friendly, short, or persuasive tones.
6. **Ask BizPilot RAG Q&A**: Ask questions about uploaded PDFs and text notes as well as your leads, invoices, and revenue metrics. Answers include source citations and supporting metric badges.
7. **Private Knowledge Base**: Upload PDF documents or plain text notes; the service extracts content, creates chunks and embeddings, and lists each source's processing status.
8. **384-Dimensional Vector Search**: Store Gemini embeddings in PostgreSQL `pgvector(384)` and retrieve relevant chunks with cosine distance for each signed-in owner's question.
9. **Appointment Scheduler**: Manage weekly and daily bookings and track pending, confirmed, cancelled, and completed appointments.
10. **Automated Invoices**: Create and track invoices, filter by payment status, and generate UPI payment links.
11. **Testimonial Pipeline**: Collect customer feedback and display saved reviews on the public landing page.
12. **Real-time Reports**: Summarize leads, conversion, balances, and monthly growth.
13. **Billing & Subscriptions**: Explore subscription tiers with Razorpay Test Mode checkout.
14. **Responsive Dashboard**: Use the application on desktop, tablet, or mobile.

---

## 🧠 BizPilot AI 2.0 Architecture

Ask BizPilot combines Gemini generation with a retrieval-augmented generation (RAG) pipeline. Business records and knowledge sources are fetched through the authenticated user's Supabase session; the answer is composed from this context, and citation metadata is mapped back to retrieved source chunks.

```mermaid
flowchart LR
    U[Signed-in dashboard] --> API[Authenticated Next.js API routes]
    API -->|PDF or notes| ING[Extract and chunk]
    ING --> EMB[Gemini embeddings · 384 dimensions]
    EMB --> DB[(Supabase Postgres · pgvector)]
    API -->|Question embedding| EMB
    API -->|Cosine similarity RPC| DB
    API -->|Owner-scoped leads and invoices| DB
    DB --> CTX[Retrieved chunks and business metrics]
    CTX --> GEN[Google Gemini generateContent]
    GEN --> RESP[Answer, citations, supporting metrics]
    RESP --> U
```

1. The authenticated dashboard sends a question or a PDF/text upload to a server-side route.
2. Uploads are parsed into page-aware chunks and embedded with the configured Gemini embedding model at **384 dimensions**.
3. Supabase stores document metadata, private source files, chunks, and vectors. Row-Level Security (RLS) and the retrieval RPC scope access to the authenticated owner.
4. For a question, the route embeds the query, retrieves the closest chunks by cosine similarity, and loads that owner's leads and invoices to calculate supporting metrics.
5. The server builds a grounded prompt for Gemini and returns the answer, source citations, and supporting metrics as JSON. The UI renders citations and metric badges beneath the response.

---

## 🛠️ Tech Stack

* **Frontend Framework**: [Next.js 16](https://nextjs.org/) App Router and [React 19](https://react.dev/)
* **Programming Language**: [TypeScript](https://www.typescriptlang.org/)
* **Database, Auth & Storage**: [Supabase](https://supabase.com/) with PostgreSQL, Auth, Storage, and owner-scoped RLS
* **Vector Retrieval**: [pgvector](https://github.com/pgvector/pgvector) with 384-dimensional embeddings and cosine similarity
* **Text Generation & Embeddings**: [Google Gemini API](https://ai.google.dev/gemini-api/docs), configured with `GEMINI_API_KEY`
* **Payments**: [Razorpay API](https://razorpay.com/) (Test Mode checkout and verification)
* **Styling & Theme**: Tailwind CSS v4 with custom theme tokens and micro-animations
* **Icons**: Lucide React
* **Charts**: Recharts

---

## 🔒 Production Safety & Security Notes

* **Owner-scoped access**: Authenticated requests use the user's Supabase session; RLS policies protect private business data and knowledge sources.
* **Server-side AI credentials**: Keep `GEMINI_API_KEY` in server environment variables. Do not expose it through a `NEXT_PUBLIC_` variable or commit secrets.
* **Grounded citations**: Citation IDs and snippets are derived from retrieved chunks; the assistant is instructed to use supplied source and business context when answering.
* **Payment verification**: Payment verification uses a server-side HMAC-SHA256 signature with the merchant secret.
* **Test payments**: The documented Razorpay flow uses Test Mode; it does not collect real payments.
* **Vector compatibility**: Stored vectors must be generated by the same embedding model family used for query vectors. Re-embed existing chunks when changing embedding models; matching dimensions alone do not make vector spaces compatible.

---

## 💻 Developer Setup & Installation

### Prerequisites

Install Node.js `20.16+` (below `21`) or `22.3+`, npm, and a Supabase project with the required database and Storage migrations applied.

### Steps

1. **Install dependencies**:

   ```bash
   npm install
   ```

2. **Configure environment variables**. Copy `.env.example` to `.env.local` at the project root:

   ```bash
   cp .env.example .env.local
   ```

   Set the Supabase project credentials, a server-side Gemini API key, and any Razorpay Test Mode credentials you use:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key

   GEMINI_API_KEY=your-gemini-api-key
   GEMINI_MODEL_ID=gemini-2.5-flash
   GEMINI_EMBEDDING_MODEL_ID=gemini-embedding-001

   NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_your_key_id
   RAZORPAY_KEY_SECRET=your_razorpay_key_secret
   RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret
   ```

   `GEMINI_MODEL_ID` and `GEMINI_EMBEDDING_MODEL_ID` are optional model overrides; the values above are the application defaults. The embedding integration requests 384 output dimensions to match the database vector column.

3. **Apply Supabase migrations** from `supabase/migrations/` to your project, including the Ask BizPilot foundation, ingestion, and retrieval migrations. Apply the existing CRM, invoice, profile, appointment, billing, and review migrations required by the features you enable. Confirm that the private knowledge Storage bucket and its owner policies are present.

4. **Run the development server**:

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser and visit `/dashboard/ask` after signing in.

5. **Run tests and build**:

   ```bash
   npm test
   npm run build
   ```

---

## ⚙️ Current Status

BizPilot AI 2.0 includes the CRM, scheduling, invoicing, reporting, AI follow-up, and Ask BizPilot knowledge Q&A experiences. Supabase and Gemini credentials are required to use authenticated data and AI features. Payment processing is configured for Razorpay Test Mode.
