# PublishAid — AI-Driven Academic Publishing Platform

**PublishAid** is an end-to-end academic publishing support platform designed to assist researchers with manuscript workspace management, journal discovery, side-by-side venue comparison, AI-powered author guideline extraction, and pre-submission workflows.

The project consists of:
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS (`frontend/`)
- **Backend**: FastAPI + SQLAlchemy 2.0 + Alembic + PostgreSQL with `pgvector` (`backend/`)
- **AI / Retrieval**: Hybrid journal matching (`all-mpnet-base-v2` dense embeddings + Okapi BM25) and Google Gemini–powered author guideline extraction

---

## 🖥️ Implemented Screens & Features

### Full-Stack Features (Frontend + Backend + Database)

| Feature / Screen | Route | Description |
|---|---|---|
| **Login** | `/login` | Live authentication with email & password, Argon2 hashing, timing-safe error messaging, JWT session issuance, and password peek toggle. |
| **Sign Up** | `/signup` | Researcher registration with client-side validation, 4-criteria password strength gauge, terms agreement, and direct dashboard onboarding. |
| **Dashboard** | `/dashboard` | Protected route. Live workspace KPI cards, quick-action shortcuts, recent manuscript projects table with status pills, and real-time activity feed (`/activity/recent`). |
| **Workspace Manager** | `/projects` | Protected route. Create, search, filter, and switch between research manuscript workspaces (title, field, abstract, keywords, status). |
| **Workspace Overview** | `/projects/:id` | Protected route. Per-project hub for uploading manuscripts (with ephemeral TTL cleanup), managing target & shortlisted journals, attaching guideline rule sets, and reviewing project activity. |
| **Browse Journal Catalog** | `/browse` | Protected route. Search, filter (subject category, quartile Q1–Q4, 5 canonical publishers: IEEE, Elsevier, Springer, ACM, Wiley, and open access), and sort academic journals with in-place shortlisting into the active project. |
| **Hybrid AI Journal Finder** | `/finder` | Protected route. Matches manuscript title, abstract, and keywords against the journal catalog using **hybrid retrieval** (dense semantic cosine similarity via `all-mpnet-base-v2` + Okapi BM25 lexical scoring), returning calibrated 0–100% match scores and one-click shortlisting. |
| **Journal Comparison** | `/compare` | Protected route. Backend-powered side-by-side comparison matrix evaluating shortlisted journals across Aims & Scope, Subject, CiteScore, Impact Factor, Quartile, Open Access, Review Speed, Acceptance Rate, and resolved formatting guidelines. |
| **AI Guidelines & Rule Sets** | `/guidelines` | Protected route. Instant catalog rules for 50 journals (filterable across IEEE, Elsevier, Springer, ACM, and Wiley) plus an asynchronous Gemini-powered extraction pipeline for URLs or pasted text. Extracts explicit formatting/citation/layout/submission rules alongside structured `additionalGuidelines` (extra formatting, required inclusions, conditional inclusions), backfills safe publisher house-template defaults, and provides an interactive click-to-inspect source-quote review UI (`Extracted`, `Needs Review`, `Publisher Default`, `Edited` badges) with versioned rule sets and project attachment. |

### Frontend UI Prototypes (Backend Integration Pending)

| Screen | Route | Description |
|---|---|---|
| **Manuscript Transformation** | `/transformation` | UI workflow for reformatting manuscripts (`.docx` / `.tex`) to target journal layouts with side-by-side preview and changes checklist. |
| **Document Converter** | `/converter` | UI for bidirectional `Word ↔ LaTeX` conversion with drag-and-drop, preservation toggles, and export options. |
| **Paper Summarizer** | `/summarizer` | UI for generating structured academic summaries (Overview, Key Findings, Methods, Limitations) with Copy and Download actions. |
| **Compliance Checker** | `/compliance` | UI for pre-submission rule auditing with Pass/Fail checklist, actionable fixes, and PDF report export. |
| **Settings** | `/settings` | UI for researcher profile configuration and ephemeral storage privacy preferences. |

---

## ⚙️ Backend Setup (`backend/`)

### 1. Prerequisites
- **Python**: 3.10 or higher
- **PostgreSQL**: 16+ with `pgvector` extension (run locally or via Docker)
- **Docker Desktop** (optional, recommended for database)

### 2. Environment Configuration
From the `backend/` directory, create your `.env` file from the template:
```bash
cp .env.example .env
```
Core required variables:
```ini
POSTGRES_USER=publishaid
POSTGRES_PASSWORD=publishaid_dev
POSTGRES_DB=publishaid
DATABASE_URL=postgresql+psycopg://publishaid:publishaid_dev@localhost:5433/publishaid
TEST_DATABASE_URL=postgresql+psycopg://publishaid:publishaid_dev@localhost:5433/publishaid_test
SECRET_KEY=publishaid_dev_secret_key_super_secure_random_key_12345
ACCESS_TOKEN_EXPIRE_MINUTES=60
CORS_ORIGINS=["http://localhost:3000","http://localhost:5173"]
```
Optional AI, retrieval, and workspace storage settings (defaults shown):
```ini
# Guideline Extraction (Google Gemini)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-flash-lite-latest

# Hybrid Journal Matching
EMBEDDING_MODEL=sentence-transformers/all-mpnet-base-v2
EMBEDDING_DEVICE=cpu
HYBRID_COSINE_WEIGHT=0.7
HYBRID_BM25_WEIGHT=0.3

# Ephemeral Manuscript Storage
STORAGE_ROOT=./storage/workspaces
MAX_UPLOAD_MB=20
WORKSPACE_FILE_TTL_MINUTES=120
CLEANUP_INTERVAL_MINUTES=10
```

### 3. Start Database (Docker)
```bash
docker compose up -d
```
Starts PostgreSQL 16 with `pgvector` mapped to host port `5433`.

### 4. Install Dependencies
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pip install -r requirements-embeddings.txt
```
> `requirements-embeddings.txt` installs the local sentence-transformers stack required for journal embedding generation and live hybrid journal matching.

### 5. Run Database Migrations
Apply Alembic migrations:
```powershell
alembic upgrade head
```

### 6. Seed Data & Generate Embeddings
Seed the demo researcher account (`researcher@publishaid.test` / `ResearcherPassword123!`), journal catalog, vector embeddings, and system guideline rules:
```powershell
python scripts/seed_dev_data.py
python scripts/seed_journals.py
python scripts/embed_journals.py
python scripts/seed_guideline_rules.py
```

### 7. Run Test Suite
Run pytest against the test database:
```powershell
pytest -q
```

### 8. Run FastAPI Server
```powershell
uvicorn app.main:app --reload --port 8000
```
Interactive API docs will be available at [http://localhost:8000/docs](http://localhost:8000/docs).

---

## 💻 Frontend Setup (`frontend/`)

### 1. Prerequisites
- **Node.js**: v18.0.0 or higher
- **npm**: v9.0.0 or higher

### 2. Environment Configuration
From the `frontend/` directory, create `.env`:
```bash
cp .env.example .env
```
Default configuration:
```ini
VITE_API_URL=http://localhost:8000
```

### 3. Install Dependencies & Run Development Server
```bash
cd frontend
npm install
npm run dev
```
Visit [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Production Build
```bash
npm run build
```
Typechecks via `tsc` and builds optimized static assets into `frontend/dist/`.

---

## 🔐 Security & Privacy Model

- **Single Role Model**: All users are Researchers; no administrative or guest access modes.
- **Password Security**: Argon2 password hashing (`pwdlib[argon2]`) with timing-attack mitigation on non-existent accounts during login.
- **Tokens & Session Restoration**: Signed JWT bearer tokens with expiration (`ACCESS_TOKEN_EXPIRE_MINUTES`). The frontend validates stored tokens via `/auth/me` on load and redirects unauthenticated visits on protected routes to `/login`.
- **Ephemeral Manuscript Storage**: Uploaded manuscripts are stored temporarily and automatically purged by a background cleanup runner once `WORKSPACE_FILE_TTL_MINUTES` expires.
