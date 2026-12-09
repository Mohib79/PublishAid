# PublishAid Backend — Database Layer

This directory contains the database layer for PublishAid: PostgreSQL with `pgvector`, SQLAlchemy 2.0 ORM models, Alembic migrations, database seeding scripts, SPECTER journal embeddings, and automated schema tests.

---

## 1. Prerequisites & Quick Start

### Prerequisites
* **Python 3.10+** (Tested on Python 3.10.11)
* **Docker Desktop** (with Docker Compose)
* **Git**

### Setup Commands (from project root)

```bash
# 1. Navigate to backend
cd backend

# 2. Start PostgreSQL + pgvector container
# Note: Host port 5433 is used to avoid collision if port 5432 is already bound
docker compose up -d

# 3. Create the test database inside the container
docker exec publishaid_db psql -U publishaid -c "CREATE DATABASE publishaid_test;"

# 4. Create and activate virtual environment
python -m venv .venv
.\.venv\Scripts\activate   # On Windows PowerShell
# source .venv/bin/activate  # On Linux/macOS

# 5. Install base requirements
pip install -r requirements.txt

# 6. Verify connection to the database
python -m scripts.check_db

# 7. Apply Alembic migrations
alembic upgrade head

# 8. Seed journal catalog and development data
python -m scripts.seed_journals
python -m scripts.seed_dev_data

# 9. (Optional / Embeddings) Install heavy embedding packages & generate vectors
pip install -r requirements-embeddings.txt
python -m scripts.embed_journals

# 10. Run automated tests
pytest -q
```

---

## 2. Managing Migrations (Alembic)

All schema changes must go through Alembic migrations. Never modify tables manually.

* **Generate a new migration after editing models:**
  ```bash
  alembic revision --autogenerate -m "describe your changes"
  ```
* **Apply all pending migrations:**
  ```bash
  alembic upgrade head
  ```
* **Roll back the latest migration:**
  ```bash
  alembic downgrade -1
  ```
* **Roll back all migrations:**
  ```bash
  alembic downgrade base
  ```
* **View current revision:**
  ```bash
  alembic current
  ```

---

## 3. Schema Overview

The database contains 9 relational tables:
The database contains 11 relational tables:

| Table Name | Primary Key | Description |
|---|---|---|
| `users` | `user_id` | User accounts (`researcher`, `admin`) with case-insensitive unique email index. |
| `projects` | `project_id` | Research projects / manuscripts owned by a user. |
| `journals` | `journal_id` | Academic journals catalog with metadata, `vector(768)` embedding, and HNSW cosine index. |
| `project_journals` | `project_journal_id` | Association between projects and shortlisted journals, with match scores and selection flag. |
| `guideline_rules` | `rule_id` | Publisher submission rules stored as flexible JSONB. |
| `templates` | `template_id` | LaTeX / Word manuscript templates linked to journals and guidelines. |
| `conversion_jobs` | `job_id` | Format conversion and transformation tracking. |
| `compliance_reports` | `report_id` | Automated guideline compliance audits for manuscripts. |
| `compliance_issues` | `issue_id` | Individual issues detected during compliance checks. |
| `users` | `user_id` | Researcher user accounts with case-insensitive unique email index and Argon2 password hash. |
| `projects` | `project_id` | Research projects / manuscripts owned by a user, optionally linked to an active `guideline_rule_id`. |
| `journals` | `journal_id` | Curated 50-journal catalog normalized across 5 canonical publishers (`Elsevier`, `Springer`, `ACM`, `Wiley`, `IEEE`), with `vector(768)` embedding and HNSW cosine index. |
| `project_journals` | `project_journal_id` | Association between projects and matched/shortlisted journals, with similarity scores, `is_shortlisted`, and `is_selected` flags. |
| `guideline_rules` | `rule_id` | Versioned publisher/custom submission rule sets (`rules` JSONB) and per-field grounding/source `provenance` JSONB. |
| `guideline_extractions` | `extraction_id` | Asynchronous URL/text guideline extraction jobs storing pipeline step, warnings, extracted `draft` JSONB, token usage, and confirmed rule reference. |
| `templates` | `template_id` | LaTeX / Word manuscript templates linked to journals and guideline rule sets. |
| `conversion_jobs` | `job_id` | Format conversion (`docx` ↔ `tex`) and target-journal manuscript transformation tracking. |
| `compliance_reports` | `report_id` | Automated guideline compliance audits for manuscripts with pass/fail check counts. |
| `compliance_issues` | `issue_id` | Individual rule violations and suggested fixes belonging to a compliance report. |
| `activity_logs` | `log_id` | User and project activity audit trail (`event_type`, `project_title` snapshot, and `details` JSONB). |

### Cascade & Deletion Rules
* **User deleted:** Cascades delete to projects, jobs, reports, issues, and shortlisted journals.
* **Journal deleted:** Deletion is blocked (`RESTRICT`) if matched in `project_journals`. Referenced rows in `conversion_jobs`, `compliance_reports`, and `guideline_rules` set their foreign key to `NULL`. Referenced `templates` cascade delete.
* **User deleted:** Cascades delete to projects, custom guideline rules, guideline extractions, activity logs, jobs, reports, issues, and shortlisted journals.
* **Journal deleted:** Deletion is blocked (`RESTRICT`) if matched in `project_journals`. Referenced rows in `conversion_jobs`, `compliance_reports`, `guideline_extractions`, and `guideline_rules` set their foreign key to `NULL`. Referenced `templates` cascade delete.

---

## 4. FYP Report Deviations (D1 – D7)

The following refinements resolve inconsistencies found in the FYP report data dictionary:

| ID | FYP Report Specification | Implemented In Code | Rationale |
|---|---|---|---|
| **D1** | `Journal` had no embedding column | Added `embedding vector(768)` + HNSW cosine index | Section 5.3.2.2 requires semantic vector matching directly inside the DB. |
| **D2** | `GuidelineRule` had rigid columns (`max_word_count`, `citation_style`, etc.) | Stored inside `rules JSONB` with `CHECK (jsonb_typeof(rules) = 'object')` | Section 5.4.2 requires formatting guidelines decoupled from database schema. |
| **D3** | `ConversionJob` foreign keys typed as `String` | Changed to `Integer` Foreign Keys | Properly references Integer PKs on referenced tables. |
| **D4** | `ConversionJob.conversion_type` was integer `0/1` | String Enum: `format_conversion`, `manuscript_transformation` | Self-documenting values; prevents magic numbers. |
| **D5** | `Project.current_file_path` always present | Nullable `current_file_path` + added `file_deleted_at` | Section 5.4.3 states manuscripts are purged after the session for privacy. |
| **D6** | Status and role fields were unconstrained strings | Constrained with `sa.Enum(..., native_enum=False, create_constraint=True)` | Generates clean SQL CHECK constraints to prevent invalid states. |
| **D7** | No uniqueness on `ProjectJournal` | Added `UNIQUE (project_id, journal_id)` and partial unique index `(project_id) WHERE is_selected = true` | Prevents duplicate journal bookmarks; ensures at most 1 selected journal per project. |
| **D8** | Activity / audit logs not in 9-table schema | Added `activity_logs` table (`user_id`, `project_id`, `project_title`, `event_type`, `details JSONB`) | Section 5.1.1 promises audit logging for workspace management, manuscript operations, and dashboard history. |
| **D9** | Async extraction jobs not persisted separately | Added `guideline_extractions` table (`source_type`, `status`, `step`, `draft JSONB`, `warnings JSONB`, `confirmed_rule_id`) | Tracks live URL/text extraction lifecycle, caching, quotas, and human-in-the-loop draft review before saving a `GuidelineRule`. |

---

## 5. Shape of the Guideline `rules` JSONB Object
## 5. Shape of the Guideline `rules` & `provenance` JSONB Objects

Formatting and guideline specifications are stored in `guideline_rules.rules`:
Formatting and submission requirements are validated against `GuidelineRuleSchema` (`app/services/guidelines/schema.py`, Schema v1) and stored in `guideline_rules.rules`:

```json
{
  "max_word_count": 8000,
  "max_abstract_words": 250,
  "citation_style": "IEEE",
  "required_sections": [
    "Abstract",
    "Introduction",
    "Methodology",
    "Conclusion",
    "References"
  ],
  "column_layout": "double",
  "required_statements": [
    "Conflict of Interest",
    "Data Availability"
  ],
  "font": {
    "family": "Times New Roman",
    "size_pt": 10
  "schemaVersion": 1,
  "general": {
    "maxWords": 8000,
    "minWords": 3000,
    "wordLimitExcludes": ["references", "figureCaptions", "appendices"],
    "maxAbstractWords": 250,
    "abstractStructure": "unstructured",
    "keywords": { "min": 3, "max": 5 },
    "keywordSeparator": "comma",
    "maxTitleChars": 150,
    "requiredSections": ["Abstract", "Introduction", "Methods", "Results", "Conclusion", "References"],
    "requiredStatements": ["conflictOfInterest", "dataAvailability", "funding", "generativeAI"]
  },
  "margins_cm": {
    "top": 2.5,
    "bottom": 2.5,
    "left": 2.0,
    "right": 2.0
  "citation": {
    "style": "IEEE",
    "numbered": true,
    "maxReferences": 55
  },
  "keywords": {
    "min": 3,
    "max": 6
  "layout": {
    "columns": "double",
    "pageSize": "Letter",
    "fontFamily": "Times New Roman",
    "fontSizePt": 10.0,
    "documentClass": "IEEEtran.cls",
    "lineSpacing": 1.0,
    "marginsCm": { "top": 1.9, "bottom": 2.54, "left": 1.6, "right": 1.6 },
    "maxPages": 12
  },
  "figures": {
    "maxFigures": 12,
    "maxTables": 6,
    "minDpi": 300,
    "formats": ["pdf", "eps", "tiff", "png"]
  },
  "submission": {
    "fileFormats": ["pdf", "tex", "docx"],
    "reviewType": "single_blind",
    "coverLetterRequired": true,
    "orcidRequired": true,
    "highlightsRequired": false
  },
  "additionalGuidelines": [
    {
      "category": "formatting",
      "title": "Continuous Line Numbering",
      "requirement": "Include continuous line numbering throughout the review manuscript."
    },
    {
      "category": "conditional_inclusion",
      "title": "Clinical Trial Registration",
      "requirement": "Include trial registry name and registration number at the end of the abstract.",
      "condition": "If reporting a clinical trial",
      "articleType": "Research Article"
    }
  ]
}
```

Per-field quotes, grounding confidence, and origin (`extracted`, `publisher_default`, or `edited`) are stored alongside `rules` in `guideline_rules.provenance`:

```json
{
  "general.maxWords": {
    "confidence": "high",
    "evidence": "Regular papers should not exceed 8,000 words...",
    "source": "extracted",
    "edited": false
  },
  "layout.documentClass": {
    "confidence": "high",
    "evidence": "Not explicitly stated on page — auto-filled from standard IEEE house template defaults.",
    "source": "publisher_default",
    "edited": false
  }
}
```

---

## 6. Journal Finder & Semantic Matching Engine

### Overview
PublishAid implements semantic journal discovery powered by the `allenai-specter` scientific embedding transformer (768-dimensional space) and PostgreSQL `pgvector` with HNSW cosine indexing.

### Endpoints
* **`POST /journals/match`** (and `/api/journals/match`):
  * Body: `{ "title": "...", "abstract": "...", "keywords": ["..."], "limit": 20, "projectId": "optional" }`
  * Response: Ranked array of journals with `matchScore` (0-100), `rawSimilarity` (0.0-1.0), `matchTag` ("Best fit" for rank 1), and `isShortlisted` flag.
  * Validation: Requires authentication. At least `title` or `abstract` must be non-empty (422 otherwise). If `projectId` belongs to another user, returns 404.
* **`POST /projects`** (and `/api/projects`):
  * Body: `{ "title": "...", "abstract": "...", "keywords": ["..."] }`
  * Returns created project. Auto-created when a user shortlists a journal without an active project.
* **`PUT /projects/{projectId}/shortlist/{journalId}`**:
  * Body: `{ "similarityScore": 0.88 }` (optional)
  * Idempotently shortlists the journal for the project and returns the updated journal item.
* **`DELETE /projects/{projectId}/shortlist/{journalId}`**:
  * Removes journal from the project shortlist.
* **`GET /projects/{projectId}/shortlist`**:
  * Returns all shortlisted journals for the specified project.

### Matching Score Computation & Ranking Rationale
* The manuscript query text is constructed using the SPECTER convention: `title + "\n\n" + abstract + (keywords ? "\n\nKeywords: " + ", ".join(keywords) : "")`.
* Cosine distance is queried using pgvector operator `<=>`: `distance = Journal.embedding.cosine_distance(query_vector)`.
* Raw similarity is defined as `raw_similarity = 1.0 - distance`.
* The `matchScore` percentage is computed by clamping raw similarity to `[0.0, 1.0]` and rounding: `int(round(clamped * 100))`.
* **Note on percentages:** In scientific embedding spaces (SPECTER), cosine similarity typically falls between 0.65 and 0.90 for domain-relevant papers. Therefore, **ordinal rank** (1st, 2nd, 3rd) provides the true measure of topical fit, while the percentage serves as an intuitive visual signal.

### Running the Evaluation Harness
PublishAid includes a benchmark suite containing 20 real research papers across the 50 catalog journals.
```bash
python -m scripts.eval_matching
```
Results on the 20-case benchmark (`backend/eval/results_2026-10-19.md`):
* **Top-1 Accuracy:** **55.0%** (11/20)
* **Top-3 Accuracy:** **85.0%** (17/20)
* **Top-5 Accuracy:** **95.0%** (19/20)
* **Mean Reciprocal Rank (MRR):** **0.6884**
* **Mean Top Similarity:** `0.8296`
* **Mean Rank 1–5 Gap:** `0.0596`

### Known Limitations
* **Curated Catalog:** 50 verified journals currently in the database.
* **No File Text Extraction Yet:** Manuscript file uploads must currently have title/abstract entered manually; PDF/DOCX parsing will be introduced in a dedicated phase.
* **Nullable Metrics:** Metrics (`citeScore`, `reviewWeeks`, `acceptanceRate`) that are unverified in external registries return `null` and are rendered as `"N/A"` in the UI (never fabricated).

---

## 7. Next Milestones

1. **Projects & Dashboard Wiring**: Connect project status pills, dynamic project switching, and persistent activity history.
2. **Compare Page Wiring**: Wire live compare table using shortlisted journals from `GET /projects/{id}/shortlist`.
3. **File Extraction Pipeline**: Automated PDF/DOCX title, abstract, and text parser.
4. **Guideline Rules & Compliance Checker**: Automated manuscript compliance evaluation against journal submission guidelines.

---

## 8. Journal Comparison & Catalog Browse API

### Overview
PublishAid provides side-by-side comparison for 2 to 4 candidate journals driven by a centralized server metric registry (`app/services/comparison/registry.py`). Missing metrics strictly resolve to `null` (displayed as `N/A`) rather than being fabricated or estimated, and no composite ranking score is generated.

### Endpoints
* **`GET /journals/compare`** (and `/api/journals/compare`):
  * Query parameters:
    * `ids` (required): comma-separated positive integer journal IDs (2 to 4 unique IDs after deduplication; max 20 raw tokens).
    * `projectId` (optional): attaches project-specific `matchScore` (calibrated via `to_match_score`), `isShortlisted`, and `isTarget` context if owned by the caller (`404` otherwise).
    * `include` (optional): supports `requirements` to batch-resolve active user or built-in submission guidelines via `resolve_effective_rules_for_journals` in a single SQL query.
  * Validation & Error Responses:
    * `422` for `< 2` or `> 4` unique IDs, malformed IDs, `> 20` raw IDs, or unsupported `include` values.
    * `404` with `{ "detail": "Journal not found", "missingIds": [...] }` if any requested journal ID does not exist.
  * Routing Note: Declared before `GET /journals/{journal_id}` in `app/api/journals.py` to avoid path parameter shadowing.
* **`GET /journals`** and **`GET /journals/browse`**:
  * Returns paginated `JournalBrowseResponse` (`items`, `total`, `page`, `limit`, `totalPages`, `categories`, `publishers`).
  * Supports filter and pagination parameter aliases: `subjectCategory` (`category`), `openAccess` (`open_access_type`), `sort` (`sort_by`, including camelCase field names), `order` (`sort_order`), and `pageSize` (`limit`).

---

## 9. Guideline Extraction & Rule Sets Engine

### Overview
PublishAid extracts, normalizes, validates, and manages publisher author guidelines into machine-readable formatting rules. The pipeline transforms arbitrary web URLs or pasted guidelines text into a typed, grounded JSON specification conforming to **Rules Schema v1**.

### Architecture & Safety Guardrails
1. **SSRF Guard (`fetcher.py`)**: All URL fetching enforces strict network validation:
   - Prohibits RFC 1918 private IPv4/IPv6 ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `::1`, link-local, multicast).
   - Only `http` and `https` schemes permitted.
   - Follows at most 3 redirects, re-verifying DNS and IP safety on every hop.
   - 2MB download ceiling and 10s socket timeout.
2. **Text Extraction & Sanitization (`cleaner.py` & `chunker.py`)**:
   - Strips cookie notices, navigation banners, privacy policies, advertisements, and prompt injection traps using Trafilatura and BeautifulSoup.
   - Chunks text into bounded overlapping segments with position offsets for verbatim quote attribution.
3. **Structured Extraction (`gemini_client.py` & `extractor.py`)**:
   - Driven by Gemini 2.5 Flash with structured JSON output enforcing Schema v1.
   - Neutralized prompting prevents prompt injection from malicious webpage content.
   - Extracts 4 categories: `documentStructure`, `citations`, `figuresAndTables`, and `submissionStyle`.
4. **Verbatim Grounding & Validation (`grounding.py` & `schema.py`)**:
   - Every extracted field requires a verbatim evidence quote matching cleaned source text.
   - Low-confidence matches (<0.85) require explicit acknowledgment before activation.
3. **Structured Extraction & Publisher House Defaults (`gemini_client.py`, `prompts/v1.txt` & `extractor.py`)**:
   - Driven by Google Gemini (`gemini-flash-lite-latest` default with automatic fallback rotation across Flash/Flash-Lite models on rate limits or transient errors) with `response_mime_type="application/json"`.
   - Neutralized `<guidelines>` delimiter sanitization prevents prompt injection from untrusted webpage content.
   - Extracts explicit Schema v1 rule groups (`general`, `citation`, `layout`, `figures`, `submission`, `articleTypes`) **plus** publishing-critical **`additionalGuidelines`** categorized into `formatting`, `required_inclusion`, `conditional_inclusion` (with trigger `condition`), and `other`.
   - When the publisher matches one of the 5 canonical publishers (`IEEE`, `ACM`, `Elsevier`, `Springer`, `Wiley`) via linked journal metadata or URL domain, `apply_publisher_defaults()` backfills unmentioned house-template invariants (`documentClass`, house typography/citation defaults, `minDpi`) with `source: "publisher_default"` without guessing journal-specific limits (`maxWords`, `maxPages`, `reviewType`, etc.).
4. **Verbatim Grounding, Provenance & Review (`grounding.py`, `schema.py` & `ruleset_service.py`)**:
   - Every extracted field is deterministically cross-checked against the cleaned source text (exact normalized substring or ≥90% RapidFuzz partial match), producing `high`, `medium`, or `low` confidence scores and storing up to 300-character verbatim quotes.
   - Provenance tracks `source` (`"extracted"`, `"publisher_default"`, or `"edited"`) so the frontend review UI can display clickable `Extracted`, `Needs Review`, `Publisher Default`, and `Edited` quote-inspector badges.
   - Unedited `low`-confidence (`Needs Review`) fields require explicit confirmation (`acknowledgedFields`) before saving.
5. **Quota & Cache Protection (`runner.py`)**:
   - Max 2 concurrent extractions per user; max 20 extractions/day per user.
   - SHA-256 deduplication avoids re-extracting identical text within a 30-day window.
   - Max 2 concurrent extractions per user; max 20 LLM extractions per rolling 24 hours per user.
   - SHA-256 deduplication reuses recent drafts for identical cleaned guideline text.

### API Endpoints
* **`GET /guidelines/schema`**: Returns the JSON Schema specification for Rules v1.
* **`POST /guidelines/extractions`**: Initiates asynchronous extraction (`sourceType`: `"url"` | `"text"`).
* **`GET /guidelines/extractions`**: Lists user's extractions with pagination.
* **`GET /guidelines/extractions/{id}`**: Polling endpoint for live progress and extraction draft.
* **`POST /guidelines/extractions/{id}/cancel`**: Cancels an in-flight job.
* **`POST /guidelines/extractions/{id}/confirm`**: Confirms draft and persists as an active `GuidelineRule` version.
* **`GET /guidelines/rule-sets`**: Lists rule sets with filtering (`search`, `journalId`, `isActive`, `origin`).
* **`GET /guidelines/rule-sets/{id}`**: Inspects a specific rule set.
* **`PATCH /guidelines/rule-sets/{id}`**: Updates a rule set (creates a new active version in the lineage if rules changed).
* **`GET /guidelines/rule-sets/{id}/versions`**: Lists all version history within a lineage.
* **`POST /guidelines/rule-sets/{id}/activate`**: Re-activates an older version in a lineage.
* **`POST /guidelines/rule-sets/{id}/copy`**: Duplicates a rule set into a new lineage.
* **`DELETE /guidelines/rule-sets/{id}`**: Deletes a custom rule set (system seeds are protected).
* **`GET /journals/{journalId}/guidelines`**: Resolves the effective rule set for a journal.
* **`PUT /projects/{projectId}/guidelines/{ruleSetId}`**: Links a project to a guideline rule set.
* **`DELETE /projects/{projectId}/guidelines`**: Unlinks active guideline rule set from a project.
* **`GET /projects/{projectId}/guidelines`**: Resolves the effective rule set for a project.

### Seed Rule Sets & Evaluation
PublishAid includes 5 hand-verified seed rule sets (`backend/seed/guideline_rules/`):
* `ieee_tpami.json`
* `nature.json`
* `elsevier_neurocomputing.json`
* `springer_lncs.json`
* `acm_tog.json`
### Seed Catalog & Rule Sets
* `scripts/seed_journals.py` seeds the 50-journal catalog (`backend/seed/journals.csv`) and normalizes every journal's `publisher` into one of the 5 canonical categories: `Elsevier`, `Springer`, `ACM`, `Wiley`, or `IEEE`.
* `backend/seed/guideline_rules/` contains pre-extracted seed rule sets for the catalog journals (plus reference fixtures such as `ieee_tpami.json`, `nature.json`, `elsevier_neurocomputing.json`, `springer_lncs.json`, and `acm_tog.json`).

To re-seed or evaluate live extraction against the gold standard:
To re-seed journals and system guideline rules:
```bash
python -m scripts.seed_journals
python -m scripts.seed_guideline_rules
python -m scripts.eval_guidelines
```

---

## 10. Troubleshooting

* **Port 5434 in use:**
  If a local PostgreSQL server runs on port 5432 or 5433, Docker maps to host port 5434 (`5434:5432`). Ensure `DATABASE_URL` uses `localhost:5434`.
* **Database password authentication fails after `.env` change:**
  PostgreSQL stores password hashes in the Docker volume. Run `docker compose down -v` and `docker compose up -d` to reset the volume with new credentials.
* **Vector extension missing:**
  The migration runs `CREATE EXTENSION IF NOT EXISTS vector;` on the `pgvector/pgvector:pg16` image.
* **Reset & Re-seed Journals:**
  ```bash
  python -m scripts.seed_journals --reset
  python -m scripts.embed_journals --force
  ```
