# RentLedger BD — Event Equipment Rental Ledger, AI Assistant & MCP Server

**RentLedger BD** is a production-ready FastAPI + PostgreSQL (`pgvector`) backend, bilingual (English & Bangla) AI counter assistant, Model Context Protocol (MCP) server, and static ES6 web workspace built for **small and mid-sized event, sound, lighting, camera, and catering rental shops in Bangladesh**.

---

## Submission Links

| Deliverable | Link |
| --- | --- |
| **GitHub Repository** | https://github.com/Mahbub0001/rentledger-bd |
| **Demo Video (Google Drive)** | https://drive.google.com/file/d/15zP3evZOf3lWe4NnpG2T2FMk2RqxzzTh/view |
| **Live Swagger UI (`/docs`)** | https://rentledger-bd-api.onrender.com/docs |
| **Live Web App** | https://rentledger-bd-api.onrender.com/ |

> **Demo Accounts (seeded automatically):**
> - **Owner / Admin** (`admin` role — full CRUD + settlements + ingest): `mahbub@gmail.com` / `mahbub123`
> - **Counter Staff** (`staff` role — read access + AI chat; writes return `403`): `staff@rentledger.bd` / `Staff@123`

---

## What RentLedger BD Does & Who It Is For

### Target Customer
**Small and mid-sized event equipment, sound, lighting, camera, and banquet rental shops in Bangladesh** — such as wedding planners, stage & pandal decorators, and AV rental vendors in Dhaka (Banani, Dhanmondi, Mirpur) and Chattogram (Nasirabad, Agrabad).

### Real Problems Solved
1. **Weekend Double-Booking Prevention:** Wedding and corporate events cluster on Thursdays–Saturdays. RentLedger BD calculates live overlapping quantities across `confirmed` and `checked_out` bookings for any `start_date`–`end_date` range (`409 Conflict` when requested units exceed remaining stock).
2. **SKU-Level Inventory Tracking:** Tracks `total_quantity`, daily rental rate (`daily_rate_bdt`), security deposit per unit (`deposit_per_unit_bdt`), late fee per day (`late_fee_per_day_bdt`), and replacement cost (`replacement_cost_bdt`) across categories (`Seating`, `Tables`, `Sound`, `Lighting`, `Camera`, `Power`).
3. **Late-Return & Cutoff Disputes:** Enforces documented shop rules (`docs/policies/late_return_rules.md`) — an **11:00 AM** warehouse return cutoff, a **2-hour free grace period** with prior phone notice, **50% 1-day fee** for 2–6 hours late, **1 full late day** past 6 hours, and deterministic multi-day late fees.
4. **Arbitrary Damage Deductions:** Replaces verbal counter arguments with a fixed **BDT Damage Rate Card** (`docs/policies/damage_rate_card.md`) — e.g., BDT 0 for minor cabinet scuffs, BDT 450 per broken XLR/power cable, BDT 550 per cracked RFL chair, and BDT 4,500 per blown speaker driver or burnt mixer channel — searchable in English or Bangla via pgvector RAG.
5. **Deposit Refund Math Errors:** Computes exact return settlements automatically and records an immutable `rental_transactions` audit row:
   - `booked_days = max(1, (end_date - start_date).days + 1)`
   - `rental_charge_bdt = booked_days * sum(quantity * unit_daily_rate_bdt)`
   - `late_fee_bdt = late_days * sum(quantity * unit_late_fee_bdt)`
   - `net_payable_bdt = rental_charge_bdt + late_fee_bdt + damage_charge_bdt - deposit_paid_bdt` (negative = instant cash/bKash/Nagad refund; positive = balance due).

### Business Model & Why Shops Pay
- **Model:** Monthly B2B SaaS subscription in BDT:
  - **Starter (BDT 1,500 / month):** Single warehouse, up to 150 equipment SKUs, 2 staff accounts, date-conflict protection, and instant BDT deposit settlement receipts.
  - **Pro (BDT 3,500 / month):** Unlimited SKUs, multi-staff RBAC (`admin` + `staff`), bilingual Bangla/English AI counter assistant, pgvector policy RAG, and MCP integration for external AI workflows.
- **Why shops pay instead of paper khata, Excel, or WhatsApp:** Paper ledgers and spreadsheets cannot block overlapping weekend bookings automatically, and WhatsApp chats lose verbal return-cutoff promises and deposit receipts. Preventing just **one** weekend double-booking (e.g., JBL EON715 PA + 5kVA generator = BDT 10,000/day) or recovering one disputed speaker/cable repair covers months of subscription cost.

---

## Architecture & 5 DataFlows

All backend endpoints live under `/api/v1`, with the MCP JSON-RPC endpoint at `/mcp` and the static ES6 web app mounted at `/`.

### 1. API Flow (Layered Modular Architecture)

```mermaid
flowchart LR
    C["Client / Frontend / Swagger"] --> R["Controller (/api/v1/*)"]
    R --> D["Depends: get_db, get_current_user, require_admin"]
    D --> S["Service (Business Logic & Settlement Math)"]
    S --> Repo["Repository (Async SQLAlchemy Queries)"]
    Repo --> DB[("PostgreSQL 16 + pgvector")]
    S --> P["Pydantic Response Schema (or AppError Handler)"]
    P --> C
```

### 2. Chat + Tools Flow (Multi-Turn Bilingual Agent)

```mermaid
flowchart LR
    U["User (Bangla / English)"] --> CC["POST /api/v1/chat"]
    CC --> CS["ChatService (system prompt + history + pre-fetched RAG)"]
    CS --> LLM["app/integrations/llm/client.py (Groq -> Gemini fallback)"]
    LLM -->|"tool_calls"| T["Tool Executor: check_equipment_availability / calculate_booking_settlement / list_active_bookings / search_rental_policies"]
    T --> CR["ChatRepository / KnowledgeService"]
    CR --> DB[("PostgreSQL")]
    DB --> T -->|"JSON result"| LLM
    LLM -->|"Final Answer"| Resp["ChatResponse { reply, tools_used, sources }"]
```

### 3. RAG Flow (Multilingual Policy Retrieval via `pgvector`)

```mermaid
flowchart LR
    Docs["docs/policies/*.md"] --> Ing["app/scripts/ingest.py or POST /api/v1/knowledge/ingest"]
    Ing --> Chunk["Markdown Heading Chunker (max 1000 chars)"]
    Chunk --> Emb["Embedding Service (POST /embed, 384-dim MiniLM-L12-v2)"]
    Emb --> Vec[("knowledge_chunks.embedding Vector(384)")]
    Q["User Policy Question"] --> EmbQ["Embed Query (384-dim)"]
    EmbQ --> Search["Cosine Distance Search (max_distance = 0.55)"]
    Vec --> Search
    Search -->|"Matches found"| Ans["LLM answers grounded in chunks + cites source_doc"]
    Search -->|"Empty / below threshold"| NoMatch["Explicitly states nothing relevant was found"]
```

### 4. MCP Flow (HTTP `/mcp` + `stdio`)

```mermaid
flowchart LR
    MC["MCP Client (Claude Desktop / Inspector / curl)"] -->|"POST /mcp (JSON-RPC 2.0)"| HTTP["app/mcp/http.py"]
    MC -->|"stdin / stdout"| STDIO["app/mcp/stdio.py"]
    HTTP --> Srv["app/mcp/server.py (MCPServer: rentledger-bd)"]
    STDIO --> Srv
    Srv --> Tools["Tools: check_equipment_availability, calculate_booking_settlement, search_rental_policies"]
    Srv --> Res["Resource: rentledger://policies/summary"]
    Srv --> Prm["Prompt: settlement_dispute_helper"]
    Tools & Res & Prm --> DB[("ChatRepository / KnowledgeService / PostgreSQL")]
```

### 5. Auth Flow (Argon2 + HS256 JWT + Per-Request DB Role Check)

```mermaid
flowchart LR
    Reg["POST /api/v1/auth/register"] --> Hash["Argon2 Hash (pwdlib)"] --> Save["Insert into users (role: staff | admin)"]
    Log["POST /api/v1/auth/login"] --> Verify["Verify Email + Argon2 (identical 401 on wrong email or password)"]
    Verify --> JWT["Issue Expiring HS256 JWT (pyjwt)"]
    Req["Protected Endpoint"] --> Decode["get_current_user: Decode JWT -> Query users table for fresh role"]
    Decode -->|"Read routes"| Allow["200 OK (admin & staff)"]
    Decode -->|"Write / Settle / Ingest"| AdminCheck["require_admin: 403 Forbidden if role != admin"]
```

---

## Tech Stack & Project Structure

- **Package & Env Management:** `uv` (`pyproject.toml` + `uv.lock`), `pydantic-settings` (`.env` required; app fails fast if `DATABASE_URL`, `JWT_SECRET_KEY`, or `GROQ_API_KEY` is missing)
- **Web Framework:** FastAPI (`/api/v1/*` REST API + `/docs` Swagger UI + static frontend at `/`)
- **Database & Migrations:** PostgreSQL 16 + `pgvector`, async SQLAlchemy 2.0 (`asyncpg`), Alembic (`001_initial_schema.py` creating 7 tables: `users`, `customers`, `equipment`, `bookings`, `booking_items`, `rental_transactions`, `knowledge_chunks`)
- **Auth & Security:** `pwdlib[argon2]` password hashing, `pyjwt` expiring HS256 tokens, DB-backed RBAC (`admin` vs `staff`), global exception handlers (`401`, `403`, `404`, `409`, `422` — zero stack trace leaks)
- **AI & Embeddings:** Groq (`llama-3.3-70b-versatile`) with automatic Gemini (`gemini-2.0-flash`) fallback via `app/integrations/llm/client.py`, plus a dedicated FastEmbed microservice (`embedding_service/`) running `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (384 dimensions, Bangla + English)
- **MCP Server:** Official `mcp` SDK exposed on both HTTP JSON-RPC (`POST /mcp`) and `stdio` (`python -m app.mcp.stdio`)
- **Frontend:** Vanilla HTML/CSS/ES6 modules (`frontend/`) with live KPI strip, date-range availability checker, booking & settlement calculator, customer registry, policy RAG & AI chat drawer, and offline sample-data preview mode

```text
rentledger-bd/
├── alembic/
│   ├── env.py
│   └── versions/
│       └── 001_initial_schema.py        # pgvector extension + 7 tables
├── app/
│   ├── core/
│   │   ├── config.py                    # pydantic-settings (.env validation)
│   │   ├── database.py                  # AsyncEngine & AsyncSessionLocal
│   │   ├── exceptions.py                # Global AppError & status handlers
│   │   └── security.py                  # Argon2 hashing & PyJWT helpers
│   ├── integrations/
│   │   ├── embeddings/client.py         # HTTP client for embedding_service
│   │   └── llm/client.py                # Groq + Gemini tool-calling client
│   ├── mcp/
│   │   ├── server.py                    # 3 tools, 1 resource, 1 prompt
│   │   ├── http.py                      # POST /mcp JSON-RPC 2.0 router
│   │   └── stdio.py                     # python -m app.mcp.stdio entrypoint
│   ├── modules/
│   │   ├── auth/                        # controllers, services, repositories, schemas, models, dependencies
│   │   ├── equipment/                   # Equipment CRUD + date-range availability
│   │   ├── customers/                   # Customer CRUD + search
│   │   ├── bookings/                    # Bookings, conflict check & settlement math
│   │   ├── knowledge/                   # Markdown chunking, ingest & pgvector search
│   │   └── chat/                        # System prompt, tool loop & RAG grounding
│   ├── scripts/
│   │   ├── seed.py                      # Demo users, 6 equipment items, 3 customers, 3 bookings
│   │   └── ingest.py                    # Ingests docs/policies/*.md into pgvector
│   └── main.py                          # FastAPI app, routers, /mcp & static frontend
├── docs/policies/
│   ├── late_return_rules.md
│   ├── damage_rate_card.md
│   ├── deposit_and_weather.md
│   └── booking_cancellation_policy.md
├── embedding_service/
│   ├── Dockerfile
│   ├── main.py                          # FastEmbed 384-dim /embed & /health
│   └── requirements.txt
├── frontend/                            # Static ES6 UI served at /
├── .env.example
├── alembic.ini
├── docker-compose.yml                   # db (pgvector) + embedding + backend
├── Dockerfile                           # Python 3.12 + uv production image
├── pyproject.toml
├── uv.lock
└── render.yaml                          # Render Blueprint (Postgres + Web Service)
```

---

## Complete Setup Steps

### 1. Clone & Configure Environment

```bash
git clone https://github.com/Mahbub0001/rentledger-bd.git
cd rentledger-bd
cp .env.example .env
```

Edit `.env` and fill in your real secrets (the backend intentionally refuses to start if `DATABASE_URL`, `JWT_SECRET_KEY`, or `GROQ_API_KEY` is missing):

```env
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/rentledger
JWT_SECRET_KEY=replace-with-a-long-random-secret-key
GROQ_API_KEY=gsk_your_real_groq_api_key
LLM_PROVIDER=groq
EMBEDDING_SERVICE_URL=http://localhost:8001
```

### 2. Option A — Run Everything with Docker Compose (Recommended)

`docker-compose.yml` starts PostgreSQL with `pgvector` (`db`), the FastEmbed microservice (`embedding` on `:8001`), and the FastAPI backend (`backend` on `:8000`), automatically running migrations, seeding demo data, and ingesting the policy docs:

```bash
docker compose up --build
```

Once healthy:
- **Web App UI:** http://localhost:8000/
- **Swagger UI:** http://localhost:8000/docs
- **Health Check:** http://localhost:8000/health
- **Embedding Service:** http://localhost:8001/health

### 3. Option B — Local Development with `uv`

Requires **Python 3.11+**, [`uv`](https://docs.astral.sh/uv/), and running PostgreSQL 16 (with `pgvector`) + `embedding_service`:

```bash
# 1. Install backend dependencies into .venv from uv.lock
uv sync

# 2. (In another terminal) Start Postgres + Embedding service via Docker if not installed locally
docker compose up -d db embedding

# 3. Run Alembic migrations (creates pgvector extension + 7 tables)
uv run alembic upgrade head

# 4. Seed realistic demo users, equipment, customers, and bookings
uv run python -m app.scripts.seed

# 5. Chunk, embed, and store docs/policies/*.md into knowledge_chunks
uv run python -m app.scripts.ingest

# 6. Start FastAPI development server
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Deploy to Render (`render.yaml`)

1. Push the repository to GitHub and create a **New Blueprint Instance** on Render pointing to `render.yaml`.
2. Render provisions `rentledger-db` (PostgreSQL 16) and `rentledger-bd` (Docker web service running `alembic upgrade head && python -m app.scripts.seed && uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
3. Set the placeholder environment variables in the Render dashboard:
   - `DATABASE_URL`: your Render PostgreSQL URL using the `postgresql+asyncpg://...` scheme
   - `GROQ_API_KEY`: your Groq API key
   - `EMBEDDING_SERVICE_URL`: URL of your deployed embedding microservice (from `embedding_service/Dockerfile`)
4. Open `https://<your-render-service>.onrender.com/docs` to verify Swagger UI and run `POST /api/v1/knowledge/ingest` as an admin user to populate `knowledge_chunks`.

---

## API Endpoints & Example `curl` Requests

### Endpoint Summary

| Area | Method & Path | Auth | Description |
| --- | --- | --- | --- |
| **Health** | `GET /health`, `GET /api/v1/health` | Public | Service liveness check |
| **Auth** | `POST /api/v1/auth/register` | Public | Register `staff` or `admin` user (`201`) |
| **Auth** | `POST /api/v1/auth/login` | Public | Login & receive expiring JWT (`200` / uniform `401`) |
| **Auth** | `GET /api/v1/auth/me` | Bearer | Current user profile & DB role |
| **Equipment** | `GET /api/v1/equipment` | Bearer | List/search (`?search=&category=&start_date=&end_date=`) |
| **Equipment** | `GET /api/v1/equipment/{id}` | Bearer | Get single item (+ optional date availability) |
| **Equipment** | `POST /api/v1/equipment` | Admin | Create equipment SKU (`201`) |
| **Equipment** | `PATCH /api/v1/equipment/{id}` | Admin | Update equipment fields |
| **Equipment** | `DELETE /api/v1/equipment/{id}` | Admin | Delete equipment (`204`) |
| **Customers** | `GET /api/v1/customers` | Bearer | List/search (`?search=`) |
| **Customers** | `GET /api/v1/customers/{id}` | Bearer | Get single customer |
| **Customers** | `POST /api/v1/customers` | Admin | Create customer (`201`) |
| **Customers** | `PATCH /api/v1/customers/{id}` | Admin | Update customer |
| **Customers** | `DELETE /api/v1/customers/{id}` | Admin | Delete customer (`204`) |
| **Bookings** | `GET /api/v1/bookings` | Bearer | List/filter (`?search=&status=`) |
| **Bookings** | `GET /api/v1/bookings/{id}` | Bearer | Get booking with items & settlement |
| **Bookings** | `POST /api/v1/bookings` | Admin | Create booking with overlap stock check (`201` / `409`) |
| **Bookings** | `PATCH /api/v1/bookings/{id}` | Admin | Update status/dates/deposit (with conflict check) |
| **Bookings** | `DELETE /api/v1/bookings/{id}` | Admin | Delete booking (`204`) |
| **Bookings** | `POST /api/v1/bookings/{id}/settle` | Admin | Finalize return & compute BDT settlement |
| **Knowledge** | `GET /api/v1/knowledge/chunks` | Bearer | List ingested policy chunks |
| **Knowledge** | `POST /api/v1/knowledge/ingest` | Admin | Re-chunk & embed `docs/policies/*.md` |
| **AI Chat** | `POST /api/v1/chat` | Bearer | Multi-turn Bangla/English assistant with DB tools & RAG |
| **MCP** | `POST /mcp` | Public | JSON-RPC 2.0 MCP HTTP transport |

---

### 1. Register & Login

```bash
# Register a new staff account (201 Created)
curl -X POST http://localhost:8000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "full_name": "Mehedi Hasan",
    "email": "mehedi@rentledger.bd",
    "password": "Password@123",
    "role": "staff"
  }'

# Login as Admin (200 OK) — copy access_token into $TOKEN
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "mahbub@gmail.com",
    "password": "mahbub123"
  }'

# Verify token & DB-backed role
curl http://localhost:8000/api/v1/auth/me \
  -H "Authorization: Bearer $TOKEN"
```

### 2. Equipment CRUD & Date-Range Availability

```bash
# List Sound equipment with live availability between two dates
curl "http://localhost:8000/api/v1/equipment?category=Sound&start_date=2026-12-18&end_date=2026-12-19" \
  -H "Authorization: Bearer $TOKEN"

# Create new equipment (Admin only -> 201 Created; staff -> 403 Forbidden)
curl -X POST http://localhost:8000/api/v1/equipment \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Shure SM58 Wireless Mic Set",
    "sku": "MIC-SHR-58",
    "category": "Sound",
    "total_quantity": 8,
    "daily_rate_bdt": 1200,
    "deposit_per_unit_bdt": 2500,
    "late_fee_per_day_bdt": 600,
    "replacement_cost_bdt": 24000
  }'

# Update equipment rate (PATCH)
curl -X PATCH http://localhost:8000/api/v1/equipment/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"daily_rate_bdt": 30}'

# Delete equipment (204 No Content)
curl -X DELETE http://localhost:8000/api/v1/equipment/7 \
  -H "Authorization: Bearer $TOKEN"
```

### 3. Customer CRUD

```bash
# Search customers by name, phone, or organization
curl "http://localhost:8000/api/v1/customers?search=Banani" \
  -H "Authorization: Bearer $TOKEN"

# Create customer (Admin only -> 201 Created)
curl -X POST http://localhost:8000/api/v1/customers \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Farhana Akter",
    "phone": "01755-882211",
    "organization": "Gulshan Event Studio",
    "address": "Road 45, Gulshan 2, Dhaka",
    "nid_or_ref": "NID-99210455"
  }'

# Update customer
curl -X PATCH http://localhost:8000/api/v1/customers/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"address": "Banani Road 12, Dhaka"}'
```

### 4. Booking Creation, Overlap Conflict & Return Settlement

```bash
# List bookings filtered by status
curl "http://localhost:8000/api/v1/bookings?status=checked_out" \
  -H "Authorization: Bearer $TOKEN"

# Create a booking (returns 409 Conflict if requested quantity exceeds available stock for those dates)
curl -X POST http://localhost:8000/api/v1/bookings \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_id": 1,
    "start_date": "2026-12-25",
    "end_date": "2026-12-26",
    "deposit_paid_bdt": 10000,
    "status": "confirmed",
    "items": [
      {"equipment_id": 1, "quantity": 50},
      {"equipment_id": 3, "quantity": 1}
    ]
  }'

# Settle a booking upon return (computes booked days, late fee, damage charge, and net payable/refund)
curl -X POST http://localhost:8000/api/v1/bookings/1/settle \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "actual_return_date": "2026-12-06",
    "damage_charge_bdt": 450,
    "damage_notes": "1 broken XLR cable"
  }'
```

### 5. AI Chat (Bangla & English Tool Calling + RAG)

```bash
# Tool calling: Live DB stock check + multi-turn conversation in Bangla
curl -X POST http://localhost:8000/api/v1/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {"role": "user", "content": "আগামী শুক্রবারের জন্য কয়টা RFL Chair আর JBL Sound System খালি আছে?"},
      {"role": "assistant", "content": "আমি স্টক চেক করছি—অনুগ্রহ করে তারিখটি নিশ্চিত করুন।"},
      {"role": "user", "content": "2026-12-11 থেকে 2026-12-12 তারিখের জন্য এবং BK-2026-001 এর আজকের settlement কত?"}
    ]
  }'

# RAG policy question (grounded in docs/policies/*.md via pgvector)
curl -X POST http://localhost:8000/api/v1/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {"role": "user", "content": "What is the late return cutoff, grace period, and repair charge for a blown speaker driver or broken XLR cable?"}
    ]
  }'
```

### 6. MCP Server (HTTP `/mcp` & `stdio`)

**Over HTTP (`POST /mcp`):**

```bash
# 1. Initialize MCP session
curl -X POST http://localhost:8000/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}'

# 2. List registered MCP tools
curl -X POST http://localhost:8000/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}'

# 3. Call live settlement tool
curl -X POST http://localhost:8000/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {
      "name": "calculate_booking_settlement",
      "arguments": {"booking_code": "BK-2026-001", "damage_charge_bdt": 450}
    }
  }'

# 4. Read policy summary resource
curl -X POST http://localhost:8000/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc": "2.0", "id": 4, "method": "resources/read", "params": {"uri": "rentledger://policies/summary"}}'

# 5. Get settlement dispute prompt template
curl -X POST http://localhost:8000/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 5,
    "method": "prompts/get",
    "params": {
      "name": "settlement_dispute_helper",
      "arguments": {"booking_code": "BK-2026-001", "customer_concern": "Asking why deposit deduction happened"}
    }
  }'
```

**Over `stdio` (for Claude Desktop / local MCP clients):**

```bash
uv run python -m app.mcp.stdio
```
