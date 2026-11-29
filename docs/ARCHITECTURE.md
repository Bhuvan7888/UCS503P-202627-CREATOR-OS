# Architecture

Creator OS is split into two apps and a database:

- **`backend/`**: a FastAPI app (Python 3.13, managed with `uv`). It provides the HTTP API and talks to Supabase (Postgres, Auth and Storage), an LLM (Gemini, or Groq while `GROQ_API_KEY` is set) and Resend.
- **`frontend/`**: a Next.js 16 App Router app (React 19, managed with `npm`). It talks only to the backend, through a typed client generated from the backend's OpenAPI schema.
- **`supabase/migrations/`**: the SQL schema, applied by hand in the Supabase SQL editor.

Both apps are organised **by feature first, then by layer**. The same feature name is used in the backend, the frontend, the tests and the docs, so you can go from a feature name straight to its code. [FEATURES.md](FEATURES.md) maps every feature to its folders, URLs and endpoints.

## Folder structure

```
backend/
├── main.py                 FastAPI app: CORS + router registration (entry point: main:app)
├── features/<feature>/     one package per feature (snake_case)
│   ├── __init__.py         public API of the feature (domain API only, see "Import rules")
│   ├── router.py           HTTP endpoints + service wiring (composition root)
│   ├── dependencies.py     FastAPI dependency providers shared with other features (optional)
│   ├── service.py          application logic (orchestrates repositories and rules)
│   ├── models.py           Pydantic models (API and domain)
│   ├── rules.py            pure domain rules (transitions, calculations) (optional)
│   ├── repository.py       repository ports (typing.Protocol)
│   ├── supabase_repository.py   Supabase implementation of the ports
│   └── *_adapter.py        other external adapters (storage, email) (optional)
├── shared/                 cross-cutting code used by 2+ features; never imports features/
│   ├── config.py  errors.py  http_errors.py  pagination.py
│   ├── email/              email port + Resend adapter (escalations, invitations)
│   ├── supabase_client.py  supabase_query.py
│   └── llm/                LLM port, Gemini + Groq adapters, factory.make_llm() picks one; ocr.py (Gemini OCR for scanned contracts)
├── scripts/                dev scripts: `uv run python -m scripts.<name>`
└── tests/
    ├── features/<feature>/ unit and API tests per feature
    ├── shared/             tests for shared/
    ├── fakes/              in-memory fakes of every repository port
    ├── smoke/              refactor safety net (API contract, demo-mode snapshot)
    └── architecture/       runs import-linter

frontend/
├── src/
│   ├── app/                routing only: layouts + one-line page stubs
│   ├── features/<feature>/ one folder per feature (kebab-case)
│   │   ├── <Name>Page.tsx  page components (default export)
│   │   ├── components/  hooks/  constants/  utils/  services/
│   │   └── index.ts        public API: only what other features import (optional)
│   ├── shared/
│   │   ├── components/ui/  primitives used by 2+ features
│   │   ├── components/shell/ shell.module.css, page.module.css, PageHeader — the look both app shells share
│   │   ├── lib/            api-client, api-types (generated), session, query-cache, brand-queries, formatting, status colours
│   │   └── constants/
│   └── styles/globals.css
└── tests/
    ├── smoke/              route-manifest check (run after `npm run build`)
    └── e2e/                Playwright flows for both roles against a demo-mode backend
```

Route files only re-export. `src/app/(brand)/deals/[id]/page.tsx` contains only:

```tsx
export { default } from "@/features/deals/DealDetailPage";
```

### Two app shells

| Who | Routes | Shell |
|---|---|---|
| Brands | `src/app/(brand)/…` (`/brand`, `/deals`, `/deals/[id]`, `/creators`, `/contracts`, `/settings`, …) | `features/brand-shell/BrandShell.tsx`: the same sidebar groups, top bar, ⌘K (`BrandCommandPalette`) and account menu as the creator shell; renders only for brand sessions (creators are sent to `/dashboard`) |
| Creators (and, from Phase 6, invited team members) | `src/app/dashboard/[workspace]/…` | `features/workspaces/WorkspaceShell.tsx`: sidebar, ⌘K, workspace context (`useWorkspace()`) |

Both shells and every page use the shared look in `shared/components/shell/` (`shell.module.css` for the frame and
tabs, `page.module.css` for KPI cards, cards, lists, tables, filters and forms, `PageHeader` for the breadcrumb/title
row). Brand pages read their lists through `shared/lib/brand-queries.ts` (`useDeals`, `useCreators`, `useContracts`,
`useDeliverables`, `usePayments`): one cached copy per list shared by every brand page, so moving between pages is
instant. **The deal page (`/deals/[id]`) is where a brand changes contracts, deliverables and invoices**; Contracts /
Deliverables / Payments are filterable lists that link to the deal (Contracts also has an "Upload a contract" form that
posts to the same `POST /deals/{deal_id}/contracts`). The creator answers a contract (accept / request changes) on
their clause review page (`POST /contracts/{id}/creator-decision`) and confirms invoices (received / not received) on
their Payments page (`POST /payments/{payment_id}/creator-answer`); they move deliverables forward on their
Deliverables page and the brand approves on `/deliverables` (`PATCH /deliverables/{id}/status`, role rules in the
service). Brand ↔ creator
chat is one component (`features/messages/components/ChatView.tsx`) used by the brand `/chat` page and the creator
`/dashboard/[workspace]/messages` page; a creator connects to a brand by entering the brand's invite code in
Settings → Brands (`POST /creators/me/link-brand`) and edits the handle and niche brands see there (`PATCH /creators/me`). Follower numbers are entered per platform,
dated, in Settings → Platform analytics (`platform_stats`, table `growth_snapshots`); each save syncs the totals onto the
creator record, which is what the Creators table, profile and AI matching read.
Creator stats are never verified (no platform connection): AI creator matching combines them with the real track
record on Creator OS and a fixed confidence rule (`creators.rules.stats_confidence`) rather than trusting them.

Creator pages live in their feature (e.g. `features/content/HomePage.tsx`), read the active workspace with
`useWorkspace()` from `@/features/workspaces`, and call `/workspaces/{workspace}/…` endpoints with `workspace.slug`.
The sidebar lists only pages that exist (`features/workspaces/constants/nav.ts`). The UI is light only and uses the
colour tokens in `src/styles/globals.css` — no new palettes. Modals use `shared/components/ui/Dialog.tsx` (native `<dialog>`).

## Layers inside a backend feature

`router → service → (models, rules, repository ports)`

import-linter enforces this order inside every feature (`backend/.importlinter`, contract `feature-layers`):
- a lower layer may never import a higher one;
- `shared` may never import `features`.

`tests/architecture/test_layering.py` runs the linter as part of pytest. Layers are optional per feature. Wiring modules (`dependencies`, `supabase_repository`, `*_adapter`) are composition code and aren't part of the layer list.

The one documented exception: `shared/llm/gemini_adapter.py` and `shared/llm/groq_adapter.py` import `ClauseInput` from contract-intelligence, because that model is the LLM's structured-output schema.

Every LLM user gets its adapter from `shared/llm/factory.py::make_llm()`: Groq (`GROQ_MODEL`, default `qwen/qwen3.8-27b`) while `GROQ_API_KEY` is set — a temporary switch made 2026-11-15 while the Gemini key was rejected — otherwise Gemini. Unset `GROQ_API_KEY` to go back to Gemini. When the provider's per-minute limit is used up, the adapter waits for a short `retry-after` (≤20 s) and otherwise raises `LLMRateLimitError`; the AI services turn it into a 429 that tells the user how long to wait.

## Import rules

1. **Within a feature:**
   - backend: absolute `features.<feature>.<module>`;
   - frontend: relative `./…`.
2. **Across features, through the index:**
   - backend: `from features.deals import Deal, DealService`;
   - frontend: `import { DELIVERABLE_STATUS_LABEL } from "@/features/deliverables"`.
3. **Indexes export only the domain API:** models, rules, repository ports, services, constants and hooks. They **never** export wiring modules. Importing a wiring module through an index pulls in Supabase, the demo store and other features' code, which creates import cycles; the import-linter contract caught exactly that during the restructure.
4. **Composition roots import wiring modules directly:**
   - backend: `router.py` and `dependencies.py` import `features.<x>.supabase_repository`, `features.<x>.dependencies` and `*_adapter` modules;
   - `main.py` and the tests import `features.<x>.router`;
   - frontend: the route stubs in `src/app/` import page modules directly, which keeps each route's client bundle limited to its own page.
5. **Aliases:** the frontend uses `@/` (→ `frontend/src/`). There are no `../../` imports.

## The shared-vs-feature rule

A file belongs in `shared/` **only** when two or more features use it. Otherwise it lives in its feature, even if it looks generic. For example, `ClauseCard` is only used by contract-intelligence, and the deliverable status labels belong to `deliverables`, which exports them for `deals`.

## Cross-cutting behaviour

| Concern | Where it lives |
|---|---|
| Config / env vars | one root `.env` (see `/.env.example`): backend `shared/config.py` loads it by absolute path; `frontend/next.config.ts` loads it for Next (`NEXT_PUBLIC_*` only reach the browser) |
| Authentication | backend `features/auth/dependencies.py` (`get_current_actor`, `get_current_brand`, `get_current_user_id`); frontend `shared/lib/session.ts` + bearer middleware in `api-client.ts` (keeps a request's own `Authorization`; refreshes via `shared/lib/session-refresh.ts` before expiry and once on a 401) |
| Google sign-in | `GoogleButton` → Supabase `/auth/v1/authorize?provider=google&redirect_to=<origin>/auth/callback` → `OAuthCallbackPage` reads the tokens from the URL fragment → `POST /auth/creator/oauth` → same `AuthSession` as password login. Supabase **Redirect URLs** must list `<origin>/auth/callback` for every frontend origin |
| Errors → HTTP | services raise `shared/errors.py` exceptions. Routers translate them with `with map_errors({ExceptionType: status}, by_message={...})`, so each route says exactly what it maps |
| Database access | `supabase_repository.py` per feature, using `run_query()` / `first_or_none()` from `shared/supabase_query.py`. One shared client per key with pooled HTTP/1.1 sessions (`shared/supabase_client.py` — supabase-py's HTTP/2 sessions are not thread-safe); queries run in a 64-thread pool (`main.py`) |
| Speed | Each database round trip is the cost (~190 ms from far away, ~5 ms in the same region). Keep requests to 1–2 sequential queries: membership comes from `workspaces.service.membership_cache` (15 s, invalidated on team changes); run independent queries with `asyncio.gather`; side effects go to background tasks. Frontend pages read through `shared/lib/query-cache.ts` (`useQuery`: cached value first, refresh in the background); sign-out clears it. Measure with `uv run python -m scripts.perf_check` |
| Hosting / cold starts | frontend on Vercel, backend on Render's free plan (both deploy from `main`). Render stops the API after 15 idle minutes and the next request waits ~30–60 s for it to boot; `.github/workflows/keep-backend-awake.yml` pings `/health` every 10 minutes so it stays up (one always-on free service ≈ 744 of the 750 free hours a month). The sign-in page also pings `/health` when it opens and, while a sign-in is in flight, shows a skeleton and, after 4 s, a "server is waking up" note (`features/auth/components/LoginForm.tsx`) |
| Demo mode | every Supabase repository inherits `DemoFallbackMixin`; see `features/demo_mode/` |
| Logging | standard `logging.getLogger(__name__)` per module (backend) |
| Formatting / lint | backend: `ruff format`, `ruff check` (config in `pyproject.toml`), `mypy`, `lint-imports`. Frontend: `npm run format` (Prettier), `npm run lint` (ESLint), `npx tsc --noEmit` |

## Product rules

- Creator OS is **free for everyone** (MVP): there is no plan, trial, subscription or billing code or data. Do not add
  plan checks; the only limit is the fair-use cap `MAX_WORKSPACES_PER_OWNER` (3) in `features/workspaces/rules.py`.
- No social-platform posting and no payment gateway are integrated.

## Access control (read before adding an endpoint)

- Every endpoint except sign-up/login and the static sample PDF requires a session: `Depends(get_current_actor)`
  (or `get_current_brand`). `backend/tests/smoke/test_api_contract.py` lists the public routes; adding one there is a deliberate decision.
- Anything scoped to a deal or contract **must** go through `load_accessible_deal(deal_id, actor)`
  (`features/deals/dependencies.py`) or `load_accessible_contract(contract_id, actor)` (`features/contracts/dependencies.py`).
  Child records (deliverables, payments, escalations) are loaded first and checked through their parent —
  never trust a `deal_id` / `contract_id` sent by the client. The rule itself is `deals.can_access_deal`.
- Workspace routes that read or change data **must** use `require_permission("<permission>", ...)` (any-of) from
  `features/workspaces/dependencies.py`; refusals are written to the audit log. Add the matching `anyOf` to the page's
  nav entry in `features/workspaces/constants/nav.ts` so the sidebar and the "no access" panel agree with the API.
  Owner-only actions (roles, removing members, role permissions) are checked in `TeamService`.
- Anything inside a workspace **must** depend on `require_workspace_member` (`features/workspaces/dependencies.py`), which
  resolves the slug or id and returns 404 (unknown) / 403 (not a member). Look child records up **within** that
  workspace (`ContentService.update` returns 404 for an item of another workspace). Workspace routes use
  `get_current_user_id`, not `get_current_actor`, because invited members have no brand/creator profile.
- AI endpoints go through `AiAssistService`, which applies the per-workspace rate limit (429) and turns a missing or failing
  provider into 503; never call the LLM directly from a router.
- API keys reach workspace routes as role `agent` (see FEATURES.md › integrations). Anything only a person may do must use
  `require_human(...)` (or an owner check); never grant a key-reachable permission to a human-only action.
- Outgoing webhook URLs must pass `integrations.rules.is_public_https_url` (blocks requests to internal addresses).
- Personal routes (inbox, tickets) use `require_person`: an API key acts as the person who issued it and must never read their inbox.
- Side effects after an action (webhooks, notifications) go through `integrations.dependencies.emit_event` / `notifications.dependencies.notify` as background tasks — they must never fail or slow the action.
- Demo accounts work only when `features.demo_mode.demo_access_enabled()` is true (offline demo dataset, not production).
- Tests: `tests/features/auth/test_access_control_api.py` (cross-tenant 403s). Add a case for every new scoped endpoint;
  API tests point the access checks at fakes with `tests/fakes/access.py::use_fake_access_repos`.

## Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Frontend folders | kebab-case | `contract-intelligence/` |
| Python packages | snake_case | `contract_intelligence/` |
| Backend modules in a feature | role names | `router.py`, `service.py`, `rules.py` |
| React components and pages | PascalCase, one per file, file = component | `DealDetailPage.tsx`, `ClauseCard.tsx` |
| Hooks | `useCamelCase.ts` | `useUnreadMessages.ts` |
| Other TS files | kebab-case, role suffix where useful | `deal-stages.ts`, `find-highlights.utils.ts`, `format-currency.ts` |
| Constants | `UPPER_SNAKE_CASE` | `DEAL_STAGE_LABEL`, `MAX_PAGE_SIZE` |
| Python tests | `test_<feature>_<unit>.py` | `test_deals_service.py`, `test_payments_api.py` |
| Banned file names | `helper`, `utils2`, `misc`, `temp`, `new`, `final`, `data`, `repos` | |

API paths are a public contract. They were left unchanged by the restructure and must not be renamed casually; `backend/tests/smoke/test_api_contract.py` will fail if they change.

## How to add a new feature

Example: `content-calendar`.

1. **Backend:** create `backend/features/content_calendar/` with `models.py`, `repository.py` (Protocol), `supabase_repository.py` (inherit `DemoFallbackMixin` and use `run_query`), `service.py` and `router.py`. Add `__init__.py`, exporting only what other features need.
2. Register the router in `backend/main.py` (`from features.content_calendar.router import router as content_calendar_router`, then `app.include_router(...)`).
3. Add `features.content_calendar` to the `containers` list in `backend/.importlinter`.
4. If demo mode should cover it, add an in-memory repository in `features/demo_mode/in_memory_repositories.py`, register it in `DemoStore`, and seed it in `seed.py`.
5. Add tests in `backend/tests/features/content_calendar/`, plus a fake in `tests/fakes/fake_repos.py` if a service needs one. Update `tests/smoke/test_api_contract.py` with the new routes.
6. Write a migration in `supabase/migrations/` if you add tables.
7. **Frontend:** run `npm run generate:api` with the backend running to refresh `src/shared/lib/api-types.ts`.
8. Create `frontend/src/features/content-calendar/ContentCalendarPage.tsx` and its `components/` etc., and add the route stub `src/app/(brand)/content-calendar/page.tsx`:
   ```tsx
   export { default } from "@/features/content-calendar/ContentCalendarPage";
   ```
9. Add the URL to `frontend/tests/smoke/routes.snapshot.json` and a nav entry: creator pages go under
   `src/app/dashboard/[workspace]/` with an entry in `features/workspaces/constants/nav.ts`; brand pages under
   `src/app/(brand)/` with an entry in `features/brand-shell/constants/nav.ts`. Add an e2e step in `frontend/tests/e2e/app-flows.spec.ts`.
10. Add the feature to [FEATURES.md](FEATURES.md).

## Verification commands

```bash
# backend (from backend/)
uv run pytest -q              # includes tests/architecture (import-linter) and tests/smoke
uv run lint-imports
uv run ruff check . && uv run ruff format --check .
uv run mypy .

# frontend (from frontend/)
npx tsc --noEmit
npm run lint
npm run format:check
npm run build && npm run test:smoke

# end-to-end (browser): backend in demo mode on :8000 with AI switched off (one test expects
# "AI unavailable"), production frontend on :3100
cd backend && SUPABASE_URL=http://dummy.invalid SUPABASE_SERVICE_ROLE_KEY=dummy SUPABASE_ANON_KEY=dummy \
  GEMINI_API_KEY=dummy GROQ_API_KEY=dummy uv run uvicorn main:app --port 8000
cd frontend && npm run build && npx next start -p 3100
npx playwright install chromium   # once
E2E_BASE_URL=http://127.0.0.1:3100 npm run test:e2e
```
