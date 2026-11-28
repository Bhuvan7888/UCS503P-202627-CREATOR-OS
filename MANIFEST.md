# Manifest

What every tracked top-level file and folder in this repository is for.

## Root

| Path | Purpose |
|---|---|
| `README.md` | Overview, quick tutorial, setup, checks, deployment and security notes |
| `MANIFEST.md` | This file |
| `LICENSE` | MIT licence |
| `.env.example` | Template for the single root `.env` read by both apps (no real secrets) |
| `.gitignore` | Keeps `.env`, build output and caches out of git |
| `.github/workflows/ci.yml` | CI: backend tests (incl. architecture and contract tests), frontend type check and lint |
| `.github/workflows/keep-backend-awake.yml` | Pings the hosted API every 10 minutes so the free host never sleeps |
| `AUDIT.md` | Codebase audit and restructure proposal (9 Nov 2026) |
| `REFACTOR_BASELINE.md` | Measured state of every check before the restructure |
| `REFACTOR_LOG.md` | Step-by-step record of the restructure checkpoints |

## `backend/` (FastAPI, Python 3.13, `uv`)

| Path | Purpose |
|---|---|
| `main.py` | App entry point: CORS and router registration |
| `features/<feature>/` | One package per feature: `router.py`, `service.py`, `models.py`, `rules.py`, `repository.py` (ports), `supabase_repository.py` (adapters) |
| `shared/` | Code used by two or more features: config, errors, Supabase client, email port + Resend adapter, LLM port + Gemini/Groq adapters |
| `scripts/` | Demo seed/reset, `perf_check` (per-route latency), `load_test` (concurrent users) |
| `tests/` | Unit, service and API tests per feature; `architecture/` (layering contracts); `smoke/` (locked API surface, demo-mode contract) |
| `.importlinter` | Layering contracts checked by `lint-imports` |
| `pyproject.toml`, `uv.lock`, `.python-version` | Dependencies, tool configuration (ruff, mypy, pytest), pinned lockfile |

## `frontend/` (Next.js 16, React 19, TypeScript)

| Path | Purpose |
|---|---|
| `src/app/` | Routes only (thin `page.tsx` files that re-export feature pages) |
| `src/features/<feature>/` | Pages, components, hooks and utils of each feature |
| `src/shared/` | App shells, UI primitives, typed API client (`lib/api-types.ts` is generated from the backend's OpenAPI schema), session, query cache |
| `tests/e2e/` | Playwright end-to-end flows for both roles |
| `public/` | Static assets |
| `package.json`, `package-lock.json` | Dependencies and scripts |
| `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `prettier.config.mjs`, `postcss.config.mjs`, `playwright.config.ts` | Tool configuration |
| `AGENTS.md`, `CLAUDE.md` | Notes for AI coding assistants about this Next.js version |

## `supabase/`

| Path | Purpose |
|---|---|
| `migrations/` | 16 SQL migrations, applied in filename order in the Supabase SQL editor (row-level security on every table) |

## `docs/`

| Path | Purpose |
|---|---|
| `ARCHITECTURE.md` | Folder structure, layering and import rules, access control, conventions, verification commands |
| `FEATURES.md` | Every feature mapped to its backend folder, frontend folder, endpoints and pages |
