# Creator OS

**Brand deals between creators and brands, direct, with no middleman.** Creators and brands usually negotiate
sponsorships through agencies, chat apps, spreadsheets and PDFs: creators miss risky contract terms, and both sides
lose track of deliverables and payments. Creator OS puts the whole deal, and the creator's content work, in one place.
It is free for everyone.

- **Creators** get a workspace to plan content from idea to published: Home with KPIs, a Content Pipeline kanban, a 5-step Add Content wizard, Scripts, a Calendar, Approvals, a Brand CRM, contracts with red-flag review, a team with roles, and AI help that writes in the creator's own style.
- **Brands** manage sponsorship deals in the same layout: a Home with KPIs and analytics, deals (each deal page holds its contract with automatic red-flag clause scanning, deliverables and invoices), a creator roster with an invite code creators use to connect, AI creator matching and campaign briefs, two-way chat, and an activity log.

- **Backend:** FastAPI (Python 3.13, `uv`) on Supabase (Postgres, Auth incl. Google sign-in, Storage), Gemini or Groq for AI features, Resend for email
- **Frontend:** Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, and a typed API client generated from the backend's OpenAPI schema
- **Live:** frontend https://ucs-503-p-202627-creator-os.vercel.app · API https://ucs503p-202627-creator-os.onrender.com (interactive API reference at [`/docs`](https://ucs503p-202627-creator-os.onrender.com/docs))

## For evaluators

How the project meets each evaluation criterion, with evidence you can open or run:

| Criterion | In one line |
|---|---|
| Conceptual strength | A real problem; fixed, testable rules for anything risky (contract red flags) with AI only explaining and a person deciding; design choices backed by measurements |
| Contractual completeness and consistency | API contract generated from the backend into the frontend's types; the exact route set and "401 without a session" locked by tests; state machines and access rules written down and tested |
| Span and fitness of evaluation | 262 backend tests, layering contracts, 14 browser flows, a 100-concurrent-user load test on the live database (0 errors in 5,566 requests), dependency and secret audits |
| SE principles | Feature folders (cohesion), import contracts enforced by `lint-imports` (coupling), ports and adapters (SOLID), generated types and one `.env` (DRY), RLS, hashed secrets and signed webhooks (security) |
| Revisited and redefined | 177 commits over 3 months, a written audit and restructure, an 8-phase rebuild, a project journal revised 29 times |

## Try it in 5 minutes (no accounts or keys needed)

```bash
cp .env.example .env                                            # placeholder values start the API in demo mode
cd backend && uv sync && uv run uvicorn main:app --port 8000    # terminal 1
cd frontend && npm install && npm run dev                       # terminal 2, then open http://localhost:3000
```

1. **Creator:** Log in → Creator → pick "3. Zara Khan (Nykaa)". You land on Home (KPIs, recent content).
2. **Plan content:** Content → **Add Content** (5 steps) → drag the card across the pipeline → open it. (With a
   `GEMINI_API_KEY` or `GROQ_API_KEY` in `.env`, *Generate Title / Hook* writes them for you; without one the buttons
   say AI is unavailable.)
3. **Write and schedule:** Scripts (auto-saves as you type) → Calendar → **Schedule Post** with a go-live time → it
   appears on the calendar → open it → **Request approval** → Approvals → approve → it moves to Published.
4. **Brand:** Log out → Log in → Brand → pick "1. Mamaearth". Open the deal with Rohan Mehta → its contract shows
   **red-flag clauses** (perpetual usage rights, unlimited revisions) with a plain-language explanation → escalate and
   decide.
5. **Talk:** Chat with Rohan from the brand side, then log in as creator "2. Rohan Mehta (Mamaearth)" and see the
   message on his Messages page.

## Features

| Feature | What it does | Main URLs |
|---|---|---|
| `auth` | Brand and creator sign-up and login (creators: email/password or Google), sessions, demo accounts | `/brand/login`, `/creator/login`, `/brand/signup`, `/creator/signup`, `/auth/callback` |
| `workspaces` | Creator workspace shell (switcher, sidebar, ⌘K), team: invites, roles and permissions, audit log | `/dashboard`, `/dashboard/[workspace]`, `/dashboard/[workspace]/settings/workspace`, `/invite/[token]` |
| `content` | Home KPIs, Content Pipeline kanban, Add Content wizard, item editor, Scripts with auto-save, Calendar | `/dashboard/[workspace]`, `/dashboard/[workspace]/kanban`, `/dashboard/[workspace]/scripts` |
| `contract-intelligence` (creator side) | Contracts from brand deals with the red-flag clause review | `/dashboard/[workspace]/contracts` |
| `account` | Profile and notification preferences | `/dashboard/[workspace]/settings/profile`, `/dashboard/[workspace]/settings/notifications` |
| `notifications` | Bell and inbox fed by workspace events | `/dashboard/[workspace]/notifications` |
| `support` | Help tickets and FAQ | `/dashboard/[workspace]/support` |
| `integrations` | API keys for agents (scoped, audited) and signed webhooks | `/dashboard/[workspace]/settings/api-keys`, `/dashboard/[workspace]/settings/webhooks` |
| `crm` | Brand CRM: own deals, KPIs, New Deal wizard, Creator OS brand deals | `/dashboard/[workspace]/crm` |
| `approvals` | Publish requests approved or rejected by a person | `/dashboard/[workspace]/approvals` |
| `ai-assist` | AI knowledge, Generate Title/Description/Hook/outline, AI Content Suggestions | `/dashboard/[workspace]/ai-suggestions`, `/dashboard/[workspace]/settings/ai-knowledge` |
| `brand-shell` | Brand app shell: sidebar, ⌘K search, account menu | `(brand)` layout |
| `brand-settings` | Brand Settings: profile, AI knowledge, account | `/settings`, `/settings/ai`, `/settings/account` |
| `platform_stats` | Per-platform analytics creators update by hand (dated) until platform APIs are connected; shown on creator Home and to brands | `/dashboard/[workspace]/settings/platform-analytics` |
| `brand_ai` | AI campaign briefs, AI creator matching, AI chat reply drafts for brands | deal Brief tab, `/creators`, `/chat` |
| `deals` | Brand deal list and the deal page (contract, deliverables, invoices) | `/deals`, `/deals/[id]` |
| `creators` | Creator roster with invite code, profiles, creator Settings → Brands | `/creators`, `/creators/[id]`, `/dashboard/[workspace]/settings/brands` |
| `contracts` | Contract upload, status lifecycle, sample contract PDF | `/contracts` |
| `contract-intelligence` | Red-flag clause scanning, AI explanations, escalations | `/contracts/[id]/clauses` |
| `deliverables` | Deliverables and their production workflow | `/deliverables` |
| `payments` | Invoices, platform fees, payment status | `/payments` |
| `messages` | Two-way brand ↔ creator chat with unread indicators | `/chat`, `/dashboard/[workspace]/messages` |
| `analytics` | Brand Home: KPIs, revenue, pipeline, recent deals, top campaigns, creator performance | `/brand` |
| `activity-log` | Audit trail of actions | `/activity` |
| `demo-mode` | Seeded in-memory dataset when Supabase is unavailable | demo logins |
| `landing` | Public landing page | `/` |

## Documentation

| Type | Where |
|---|---|
| Overview, tutorial, setup, checks, deploy | this README |
| Manifest (what every file and folder is) | [MANIFEST.md](MANIFEST.md) |
| Usage guide: every feature with its endpoints and pages | [docs/FEATURES.md](docs/FEATURES.md) |
| API reference | `/docs` on the backend (OpenAPI, interactive); generated client types in `frontend/src/shared/lib/api-types.ts` |
| Architecture: folders, layering and import rules, access control, conventions, how to add a feature | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Reports: codebase audit, refactor baseline and log | [AUDIT.md](AUDIT.md), [REFACTOR_BASELINE.md](REFACTOR_BASELINE.md), [REFACTOR_LOG.md](REFACTOR_LOG.md) |
| Licence | [LICENSE](LICENSE) (MIT) |

## Repository layout

```
backend/            FastAPI app: features/<feature>/, shared/, scripts/, tests/
frontend/           Next.js app: src/app (routing), src/features/<feature>/, src/shared/
supabase/migrations SQL schema (apply in the Supabase SQL editor)
docs/               ARCHITECTURE.md, FEATURES.md
MANIFEST.md         what every top-level file and folder is
LICENSE             MIT
```

## Setup

### Prerequisites
- Python 3.13 and [`uv`](https://docs.astral.sh/uv/)
- Node.js 20+ (CI uses 22) and npm

### Environment (one file)
```bash
cp .env.example .env      # at the repo root: Supabase, Gemini, Resend and the NEXT_PUBLIC_* values
```
Both apps read this single root `.env`; there are no per-app env files.

### Backend
```bash
cd backend
uv sync                   # installs runtime + dev tools (pytest, ruff, mypy, import-linter)
uv run uvicorn main:app --reload --port 8000
```
- API: http://localhost:8000. Interactive docs: http://localhost:8000/docs
- **Demo mode:** if Supabase is unreachable, or the keys contain `dummy`, the API runs on a seeded in-memory dataset (never when `ENVIRONMENT=production`). Log in with any demo account (`demo.brand1@creatoros.dev` … `demo.brand3@…`, `demo.creator1@creatoros.dev` … `demo.creator5@…`, password `DemoPass123!`).
- **Demo data in a real Supabase project:** `uv run python -m scripts.reset_demo`, then `uv run python -m scripts.seed_demo`.

### Frontend
```bash
cd frontend
npm install
npm run dev                  # http://localhost:3000
```

### Regenerating the API types
After changing backend models or routes, start the backend and run:
```bash
cd frontend && npm run generate:api   # writes src/shared/lib/api-types.ts
```

## Checks

| | Command (run in the app folder) |
|---|---|
| Backend tests (incl. architecture and smoke tests) | `uv run pytest -q` |
| Backend layering | `uv run lint-imports` |
| Backend lint / format / types | `uv run ruff check .` · `uv run ruff format --check .` · `uv run mypy .` |
| Frontend types / lint / format | `npx tsc --noEmit` · `npm run lint` · `npm run format:check` |
| Frontend build + route smoke test | `npm run build && npm run test:smoke` |
| End-to-end browser flows (both roles, demo mode) | `E2E_BASE_URL=http://127.0.0.1:3100 npm run test:e2e`; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#verification-commands) |

CI (`.github/workflows/ci.yml`) runs the backend tests (including the architecture and API-contract tests), the
frontend type check and the frontend lint on every push to `main` and every PR.
`.github/workflows/keep-backend-awake.yml` pings the hosted API every 10 minutes so the free host never sleeps.

## Deploying

1. **Database:** run every file in `supabase/migrations/` in the Supabase SQL Editor, in filename order (the
   creator-workspace ones are `20261113000000_…` to `20261119000000_…`; all are safe to re-run). Run new migrations
   **before** deploying a backend that needs them.
2. **Backend environment** (see `/.env.example`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`,
   `ENVIRONMENT=production`, `GEMINI_API_KEY`, `GEMINI_MODEL_FLASH`, `GEMINI_MODEL_FALLBACK` (optional),
   `GROQ_API_KEY` (optional; when set, AI features use Groq instead of Gemini),
   `TRANSACTIONAL_EMAIL_API_KEY` (Resend), `APP_URL` (public frontend address, used in invitation emails),
   `SUPPORT_EMAIL` (optional). Start command: `uv run uvicorn main:app --host 0.0.0.0 --port $PORT`;
   health check: `GET /health`.
3. **Frontend environment:** `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   Supabase → Authentication → URL Configuration → Redirect URLs must include `<frontend>/auth/callback`.
4. **Speed:** host the backend in the same region as the Supabase project. Every request makes 1–2 database round
   trips; across regions each costs ~190 ms, in the same region ~2–5 ms.
5. **Email:** Resend's test sender only delivers to the Resend account owner; verify a domain in Resend and set the
   sender in `backend/shared/email/resend_adapter.py` for invitations and notifications to reach everyone.

Performance tools (from `backend/`, real `.env`): `uv run python -m scripts.perf_check` (per-route latency) and
`uv run python -m scripts.load_test --users 100 --duration 60 --think 4 8` against a running backend (concurrent
users; temporary accounts are always deleted).

## Security notes

- Demo accounts work only in offline demo mode and never when `ENVIRONMENT=production`; every endpoint except sign-up/login and the sample PDF needs a session, and deal/contract data is checked per tenant (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#access-control-read-before-adding-an-endpoint)).
- Database tables have row-level security on with no policies: only the backend (service-role key) can read or write them.
- Workspace routes check the caller's permissions server-side; API keys are scoped, hashed and audited; webhook URLs
  must be public https (no internal addresses); invitation and API-key secrets are stored only as hashes.
- Frontend pages send security headers (no framing, no MIME sniffing, HSTS, strict referrer, no camera/mic/location).
- Dependency audits (2026-11-14): `npm audit --omit=dev` and `pip-audit` report no known vulnerabilities.
