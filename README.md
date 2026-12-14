# BizPilot AI

**Automate Leads, Bookings & Payments with AI Operations**

🔗 **Live Demo:** [https://bizpilot-ai-ten.vercel.app](https://bizpilot-ai-ten.vercel.app)

BizPilot AI is a modern, unified business operations platform designed specifically for local service businesses (such as tutoring centers, salons, cleaning agencies, and local contractors). It consolidates critical administrative workflows—lead tracking, calendar scheduling, invoice collection, and testimonial feedback—into a single responsive SaaS dashboard.

---

## 📸 Screenshots

| Landing Page Hero | Owner Analytics Dashboard |
|---|---|
| ![Landing Page Hero](./screenshots/landing-page-hero.jpeg) | ![Owner Dashboard](./screenshots/owner-dashboard.jpeg) |

| Lead CRM & Detail Panel | Razorpay Checkout (Test Mode) |
|---|---|
| ![Lead CRM Detail Panel](./screenshots/lead-crm-detail-panel.jpeg) | ![Razorpay Checkout Test Mode](./screenshots/razorpay-checkout.jpeg) |

---

## ⚡ Key Features

1. **Operations Landing Page**: A visually premium marketing showcase highlighting the core product suites, use cases by business type, FAQs, and subscription plans, connected directly to legal disclaimers.
2. **Interactive Onboarding Wizard**: A step-by-step interactive business configuration setup (saving preferences, payment methods, working hours, and goals) with stateful persistence.
3. **Owner Dashboard**: At-a-glance analytics showing outstanding invoices, conversion rates, upcoming appointments, and recent leads, paired with a dynamic SQL-driven revenue trends chart.
4. **Lead CRM**: Full-featured CRM to view, search, and filter client leads. View individual lead detail pages with action histories, timeline logs, and AI follow-up message generators.
5. **AI Follow-up Messages**: Generates business-aware follow-up drafts with custom tones (Professional, Friendly, Hinglish, Short, or Persuasive) for WhatsApp, SMS, or email. Drafts use the signed-in user's business name/type when available and remain editable before copying or opening a messaging app.
6. **Appointment Scheduler**: Organized weekly and daily calendar views to schedule client bookings, track reminders, and manage appointment states (Pending, Confirmed, Cancelled, Completed).
7. **Automated Invoices**: Create, track, and filter invoices, with automatic status badges (`Paid`, `Unpaid`, `Overdue`) and local UPI payment link generators.
8. **Testimonial Pipeline**: A feedback management interface. Submitting a review rating and comment updates the Supabase record and dynamically renders the new review onto the public landing page testimonials grid.
9. **Real-time Reports**: Non-technical summary reports calculating leads acquired, conversion rates, outstanding balances, and monthly growth rates.
10. **Billing & Subscriptions**: Simulated subscription plan tiers allowing users to trigger a Razorpay Test Mode checkout and track transaction histories.
11. **Mobile Responsive**: Fully optimized bottom-bar navigation and drawer modal overlays for modern mobile and tablet viewports.

---

## 🛠️ Tech Stack

* **Frontend Framework**: [Next.js 15](https://nextjs.org/) (App Router, Turbopack, React 19)
* **Programming Language**: TypeScript
* **Database & Auth**: [Supabase](https://supabase.com/) (PostgreSQL & Supabase Auth)
* **Simulated Payments**: [Razorpay API](https://razorpay.com/) (Test Mode Checkout & Verifications)
* **Styling & Theme**: TailwindCSS v4 with custom HSL theme tokens and micro-animations
* **Icons**: Lucide React
* **Charts & Visuals**: Recharts (fully responsive canvas overlays)

---

## 🔒 Production Safety & Security Notes

BizPilot AI is architected with modern SaaS security standards:
* **Row-Level Security (RLS)**: Public access to database tables is revoked. PostgreSQL policies ensure that authenticated sessions can only perform SELECT, INSERT, UPDATE, or DELETE queries on records where `auth.uid() = user_id`.
* **Cryptographic Signatures**: The payment verification API computes a secure `HMAC-SHA256` signature using the private merchant secret to validate Razorpay checkout tokens server-side, preventing client-side spoofing.
* **Referential Integrity**: Cascading foreign keys (`ON DELETE SET NULL`) ensure that deleting a lead preserves historical invoices and appointment logs for accounting purposes.
* **Resilient SDK Script Loading**: The Razorpay SDK script injection handles 10-second network timeouts gracefully, cleaning up appended scripts and reverting checkout loaders on failure.
* **Zero-State Integrity**: Graph calculations and metrics fall back gracefully to a zero-state if no paid invoices or leads are registered in the database, avoiding divide-by-zero crashes.

---

## 💻 Developer Setup & Installation

### Prerequisites
Make sure you have Node.js 20.16+ (but below 21) or Node.js 22.3+ and `npm` installed. The PDF parser dependency requires these Node.js versions.

### Steps
1. **Clone the repository and install dependencies**:
   ```bash
   npm install
   ```

2. **Configure Environment Variables**:
   Copy `.env.example` to `.env.local` at the root of the project:
   ```bash
   cp .env.example .env.local
   ```
   Open `.env.local` and configure your API keys:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
   NEXT_PUBLIC_RAZORPAY_KEY_ID=your-razorpay-key-id
   RAZORPAY_KEY_SECRET=your-razorpay-key-secret
   RAZORPAY_WEBHOOK_SECRET=your-razorpay-webhook-secret
   WATSONX_API_KEY=your-ibm-cloud-api-key
   WATSONX_PROJECT_ID=your-watsonx-project-id
   WATSONX_URL=https://your-region.ml.cloud.ibm.com
   WATSONX_MODEL_ID=your-granite-model-id
   WATSONX_EMBEDDING_MODEL_ID=your-384-dimension-embedding-model-id
   ```
   The watsonx.ai values are placeholders until you create an IBM Cloud API key and a watsonx.ai project with an accessible Granite model. Keep these values server-side: do not prefix them with `NEXT_PUBLIC_`, commit real credentials, or share them in chat. Add the real values to your local `.env.local` and the Vercel Preview environment when configuring the integration.

   The authenticated `POST /api/ai/follow-up` endpoint loads the lead and optional business name/type under the signed-in user's account. Only these values are sent to watsonx.ai; customer contact details and credentials stay out of the prompt. The follow-up page calls this endpoint and lets the user review and edit drafts before copying or opening WhatsApp/email.

   Ask BizPilot Phase 2 adds `POST /api/ai/documents`, which accepts multipart form data containing either a PDF `file` (max 4 MB) or `notes` text and an optional `fileName`. Apply `supabase/migrations/20261213100000_ask_bizpilot_ingestion.sql` after the Phase 1 migration. Configure `WATSONX_EMBEDDING_MODEL_ID` to an IBM embedding model that returns exactly 384 dimensions, matching the existing pgvector column. The route stores the original privately, extracts page-aware text chunks, generates embeddings server-side, and saves owner-scoped rows. It does not expose a chat/retrieval API yet.

### Ask BizPilot (phased rollout)
Ask BizPilot is being added in phases:
1. **Foundation (complete):** private PDF storage, owner-scoped document/chunk tables, RLS, and pgvector cosine index. Applied via `supabase/migrations/20261213090000_ask_bizpilot_foundation.sql`. Embeddings use 384 dimensions; ingestion requires a compatible embedding model.
2. **Document ingestion (current):** authenticated PDF/notes upload, text extraction, chunking, and server-side embedding generation. Apply `supabase/migrations/20261213100000_ask_bizpilot_ingestion.sql`.
3. **Document Q&A:** retrieve only the signed-in user's relevant chunks and generate answers with document/page citations.
4. **Live business data:** expose a bounded set of authenticated read-only lead, invoice, and sales summaries to the assistant; never execute model-generated SQL.
5. **Ask BizPilot UI and hardening:** add chat/upload screens, source previews, limits, and end-to-end verification.

Phase 1 creates the storage/database foundation. Phase 2 adds a server-side document/notes ingestion API; the upload screen, retrieval/chat endpoint, and live business-data assistant remain future phases.

3. **Run Development Server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

4. **Run Tests, Type Checks, and Production Build**:
   ```bash
   npm test
   npx tsc --noEmit
   npm run build
   ```

---

## ⚙️ Current Status
This application is configured as a **production-ready showcase**:
* **Database & Auth**: Live (requires configuring Supabase keys).
* **Payment Processing**: Configured for **Razorpay Test Mode** only. No actual financial transactions take place.
* **AI Features**: Follow-up drafts use the authenticated server-side watsonx.ai endpoint and require valid IBM credentials in `.env.local` or the deployment environment.
