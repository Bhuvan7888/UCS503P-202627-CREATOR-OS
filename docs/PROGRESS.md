# Creator OS — Progress Log

> **Note (2026-11-09):** the code was reorganised into feature folders on the
> `refactor/feature-structure` branch. File paths in this log (`domain/`, `application/`,
> `infrastructure/`, `interface/`, `frontend/lib/`, `frontend/components/`, root-level
> `seed_demo.py`) describe the layout at the time and no longer exist. For the current layout see
> [ARCHITECTURE.md](ARCHITECTURE.md) and [FEATURES.md](FEATURES.md).

## ▶ Current work: creator workspace rebuild (branch `feature/creator-workspace`)

**Read this section first in every session.** Goal: rebuild the *creator* side as the workspace product in
"CreatorOS — Full Frontend Reference & Rebuild Spec" (Nov 9 2026), keeping today's colours and components; the
brand side stays as it is.

### Decisions (owner, 2026-11-13)
- Today's creator views (dashboard, board, negotiation, creator use of contracts/deliverables/payments/chat) are **dropped**.
- **No** social posting integrations (YouTube, LinkedIn, X, Instagram, Facebook) and **no** payment gateway.
- **Free for everyone (MVP), decided 2026-11-13:** no subscription, plan, trial or Billing page anywhere — not in the
  database, API, sidebar (no "Plan · Trial" row) or docs. The only limit is a fair-use cap of 3 owned workspaces per
  person (`features/workspaces/rules.py::MAX_WORKSPACES_PER_OWNER`).
- Google sign-in via Supabase Auth — owner will configure the Google OAuth client (steps given 2026-11-13).
- Migrations: Claude writes one SQL file per phase in `supabase/migrations/`; **the owner runs it** in the Supabase SQL editor.
  Until then features are built and tested on the demo dataset, then re-verified on the real database.
- Full team model: workspaces, members, roles (Owner, Script Writer, Video Editor, Brand Manager; 2 seats each), 11 permissions, audit log.
- One `.env` at the repo root for backend and frontend (`/.env.example`).
- **Brand link:** deals a brand creates on Creator OS with a creator appear as rows in that creator's Brand CRM
  (marked "via Creator OS") next to the creator's own CRM deals. Creator-facing brand features (creator replies in brand
  chat, creator deliverable/contract updates, invite-code linking) are removed with the old creator views.
- **Sign-in:** creators use Google *and* email/password (both Supabase Auth). Invited team members sign in the same way.
- **Theme:** today's light palette only — no dark mode, no theme toggle (Appearance keeps only the sidebar settings).
- **RLS:** live tables already have row-level security on with no public policies (verified 2026-11-13: the public anon
  key sees 0 rows of non-empty tables). Every new table must `enable row level security` with no policies; the backend
  uses the service-role key.

### Phases
| # | Phase | Status |
|---|---|---|
| 1 | Foundations: single .env ✅, security fixes ✅, workspace backend ✅ (verified on live DB), Google provider configured ✅ | done (Google button built in Phase 2) |
| 2 | New creator shell + content core: shell, Home, 5-step Add Content wizard, Content Pipeline kanban, Google sign-in, old creator views removed | done (verified on live DB) |
| 3 | Scripts + AI: Scripts editor, AI knowledge settings, AI Assistant suggestions, Generate Title/Description/Hook | done (verified on live DB + live Gemini) |
| 4 | Calendar + Approvals (publish state machine without platform posting) | done (verified on live DB) |
| 5 | Brand CRM (creator's own deals table, KPIs, New Deal wizard) | done (verified on live DB) |
| 6 | Workspace & team: members, invites, roles, permissions, audit log, API keys, webhooks | done (verified on live DB) |
| 7 | Notifications, Support, remaining Settings tabs (no Billing — the app is free) | done (verified on live DB) |
| 8 | Hardening: 100-concurrent-user load test, full e2e, security review, docs | done (2026-11-14) |

### Small UI fixes (2026-11-28)
- Landing page: removed the internal "Phase 1 & 2 in active build · Phase 3 fully specified" banner.
- Scripts empty state: "AI-powered outlines · Auto-save drafts" stacked one word/icon per line (global styles make
  icons block-level and the line inherited the paragraph style); it is now one centred row (`.featureHint`).
- Known, not fixed yet: at phone width the collapsed sidebar rail still takes ~half the screen and squeezes every page.

### Calendar fixes, fast first sign-in, sign-in skeleton (2026-11-18)
Owner reported: no schedules visible on the calendar; "Today" should read next month / next week; demo sign-in very
slow after a long gap; no sign that Sign in was pressed.
- **Why the calendar looked empty (live data, read-only check):** the 3 live items had only due dates — 5 Dec 2026
  (next month) and 5 Dec **2006** (a year typo the date box accepted). The list under the calendar only showed items
  with a go-live/publish time, so it said "No items found", and "Schedule Post" opened the idea wizard, which had no
  go-live field, so nothing could be scheduled from that page. Fixes:
  - The list under the calendar now includes due-dated items (pill "Due", "Due 5 Dec 2026"); published items are
    plotted on their publish day even without a go-live time.
  - "Schedule Post" opens the wizard as **Schedule Post** with a required **Go Live** time (optional when adding an
    idea); `POST /workspaces/{w}/content` accepts `scheduled_at` and then creates the item in the Scheduled stage.
  - Due / go-live dates must be between last year and five years ahead (`dateBounds` / `outOfBounds` in
    `content/utils/calendar-dates.ts`; wizard blocks Next, the item editor refuses to save with a clear message).
    The two live items dated 2006 will ask for a corrected date the next time they're edited.
  - Navigation: `‹` · **Next month** / **Next week** · and **This month** / **This week** (shown only after moving
    away) replaces "Today".
- **Slow first sign-in:** Render's free plan sleeps after 15 idle minutes, so the first request waits ~30–60 s for a
  cold boot (warm sign-in is ~2 s; health ~0.5 s). New `.github/workflows/keep-backend-awake.yml` pings `/health`
  every 10 minutes (public repo, so Actions minutes are free). GitHub pauses scheduled workflows after 60 days with no
  repo activity — re-enable from the Actions tab if sign-ins get slow again.
- **Sign-in skeleton:** pressing Sign in swaps the form for a shimmering skeleton and "Signing you in as …"; after 4 s
  it explains the server is waking up. It stays until the dashboard takes over (no flash back to the form); demo
  buttons are disabled meanwhile. Respects reduced motion.
- Verified: 262 backend tests (new: create with a go-live time is Scheduled), e2e 14/14 (new: sign-in skeleton while
  the request is held; calendar shows a due-only item in the list, Next month / This month, typo year refused,
  Schedule Post lands on the calendar as Scheduled), tsc/eslint/prettier clean.

### Platform analytics, updated by hand (started 2026-11-15)
Until the Instagram (and other) APIs are connected, creators log each platform's numbers themselves, dated, so both
dashboards stay current. Migrations 009 + 010 confirmed live (brand AI profile/brief 200, creators carry
`stats_updated_at`, AI matching answers via Groq).
| # | Step | Status |
|---|---|---|
| P1 | Migration 011: reuse the unused `growth_snapshots` table — add `platform`, `avg_views`; one row per creator, platform and day | done (run by the owner, confirmed live) |
| P2 | Backend feature `platform_stats`: `GET/PUT /platform-stats/me`, `GET /platform-stats/creators/{id}`; saving syncs the creator's totals (followers, weighted engagement, weekly views, tier) used by the Creators table and AI matching | done |
| P3 | Creator Settings → Platform analytics (update for today, change since last update); Home "Audience" card; "Your creator stats" keeps handle + niche only (one source for numbers) | done |
| P4 | Brand: creator profile "Platform analytics" card (self-reported, as of date) | done |
| P5 | Tests, docs, deploy, live check | done |

Details:
- Totals synced onto the creator on every save (`platform_stats.rules.creator_totals`): follower total, engagement
  weighted by followers, summed weekly views, tier from the total (nano <10K, micro <50K, mid <200K, macro <1M, mega).
  The Creators table, creator profile header, stats age ("Self-reported · today") and AI matching all read these.
- "Your creator stats" became "Your creator profile" (`CreatorProfileCard`: handle + niche only; `PATCH /creators/me`
  takes `CreatorProfileUpdate`) so numbers are entered in one place.
- `PLATFORMS` moved to `frontend/src/shared/constants/platforms.ts` (content + platform-stats use it).
- Bug found by the new e2e and fixed: the new settings forms reloaded saved values in the background over what the user
  had typed. Brand profile, brand AI knowledge, creator profile and platform analytics now load once and keep their
  fields disabled until then (`page.fieldset`).
- Verified: 261 backend tests (rules: change since last update, weighted totals, tiers; API: same-day save replaces,
  totals sync, one row per platform, brand access), e2e 13/13 (creator logs Instagram + YouTube → Home Audience
  80,000 → boAt sees 80,000 "Self-reported · today" and the per-platform card).
- Live check (2026-11-15, read-only): `GET /platform-stats/me` 200; connected brand 200, unconnected brand 403; duplicate
  platform 422; brand saving 403. Creator Home Audience card, Settings → Platform analytics (pre-filled, editable) and the
  brand's creator profile card render with no API errors. The old `growth_snapshots` rows became Instagram history
  (Ananya: 67,108, "+3,127 since 12 Aug"). The save path was verified locally (unit, API and e2e tests); a live save was
  not run because the live check must not write to the production database without the owner's go-ahead.

### Better creator matching data (started 2026-11-15)
No platform (Instagram) connection, so matching relied on unverified stats typed in once. Owner chose to build:
| # | Step | Status |
|---|---|---|
| M1 | Track record from Creator OS's own data (deals completed/cancelled, deliverables approved / needed revisions) fed to matching and shown with each match | done |
| M2 | Creators keep their stats current (creator Settings → Brands → "Your creator stats", `GET/PATCH /creators/me`, `creators.stats_updated_at` — migration 010, owner runs it); brands see the source and age of each creator's stats | done (migration 010 written; waiting for the owner) |
| M3 | Weak data flagged by a fixed rule (missing stats or older than 90 days → "Low confidence" with the reason); the AI is told to weigh track record above unverified numbers | done |
| M4 | Tests, docs, deploy, live check | done locally; live check after migrations 009 + 010 |

Details:
- Track record (`brand_ai.rules.track_record` / `track_record_text`): deals completed / in progress / cancelled and
  deliverables approved / in progress / needed revisions, between this brand and the creator. Work still under way
  reads "in progress" (the first real run called a creator with only open deals "unreliable"; wording and prompt
  fixed). Deliverables have no due dates, so on-time delivery is not measured.
- Confidence (`creators.rules.stats_confidence`, a fixed rule, not the AI): low when there are no follower numbers
  (incl. Google sign-ups' unset tier) or the stats are over 90 days old; the note says who entered them and when.
- Creator Settings → Brands → "Your creator stats" (`CreatorStatsCard`, `PATCH /creators/me` stamps
  `stats_updated_at`); brand Creators table gets a "Stats" column and the creator profile a "stats: …" note.
- Verified: 252 backend tests, e2e 13/13 (creator saves stats → boAt sees "Self-reported · today"), and a real Groq run:
  Ananya 85 (proven record), a no-numbers creator 45 with "Low confidence", Rohan 30 (wrong niche, work in progress).

### Brand Settings + brand AI features (started 2026-11-15)
Owner asked for a brand Settings page (like the creator side) and AI features that help brands. Plan:
| # | Step | Status |
|---|---|---|
| S1 | Migration 009 `20261120000000_brand_settings_and_ai.sql`: `brands.website`, `brands.industry`; `brand_ai_profiles`; `deal_briefs` (RLS on, no policies) — **owner runs it** | written; waiting for the owner |
| S2 | Backend: `brands` gets `GET/PATCH /brands/me`; new feature `brand_ai` (AI knowledge, campaign brief, creator matching, chat reply drafts) | done |
| S3 | Frontend: brand Settings (Brand profile · AI knowledge · Account), deal Brief tab, AI creator matching on Creators, "Draft with AI" in Chat | done |
| S4 | Tests (unit + API + e2e), docs, deploy, live check after the migration | done locally; live check after the migration |

Verified (2026-11-15): 244 backend tests (new: brand profile API, brand AI API incl. access rules and rate limits,
match/clean-up rules), e2e 13/13 (Settings save + reload, Brief save + send to chat, AI buttons degrade politely),
and the three AI features for real on Groq/Qwen in the browser: brief 1.8 s, matching 0.8 s, reply draft 0.3 s.
Also fixed on the way: chat messages had no length limit (now 1–20,000 chars); AI rate limits now say how long to wait.
**Groq limit:** this key's plan allows 1,000 output tokens per minute across the whole app — one AI brief uses ~700 —
so AI features queue up under real use. A paid Groq tier (or the Gemini key, once fixed) removes this.

### Brand Home: Revenue by month redesigned (2026-11-15)
The old chart showed only months that had invoices (one month = one bar stretched across the card), no amounts, no
axis and a bare "09" label, and hid overdue invoices inside "pending". Now:
- backend `analytics.rules.revenue_by_month(payments, today)` returns the **last 6 months, empty ones included**, split
  into paid / pending / **overdue** (unpaid and past due — the same rule as the Overdue payments KPI); new
  `RevenueMonth.overdue` field (default 0); unit test `tests/features/analytics/test_revenue_by_month.py`.
- frontend `RevenueChart`: summary row (Invoiced · 6 months, Paid, Pending, Overdue — the swatches are the legend),
  stacked columns (24px, 2px gaps, rounded tops) on a ₹ axis with round ticks, month names (current month bold),
  hover tooltip with the month's breakdown, and a screen-reader table with the same numbers. Status colours checked
  with the dataviz palette validator (all pass; amber's low contrast is covered by the visible amounts).
Verified: 226 backend tests, e2e 13/13 (asserts the 6-month table), screenshots for boAt and Mamaearth.

### AI provider: Groq (temporary, 2026-11-15)
The Gemini key on Render is rejected by Google (401 `ACCESS_TOKEN_TYPE_UNSUPPORTED`). Owner asked to use Groq for now with
model `qwen/qwen3.8-27b`. `shared/llm/groq_adapter.py` (OpenAI-compatible chat completions over httpx, JSON mode for
structured output, Qwen's `<think>` reasoning hidden) and `shared/llm/factory.py::make_llm()` (Groq while
`GROQ_API_KEY` is set, else Gemini) — used by ai-assist, contract upload segmentation and clause explanations.
Verified on the real database: Generate hook 0.8 s, outline, AI suggestions (6) 3.3 s, clause segmentation and
explanation; 225 backend tests pass. **Render needs `GROQ_API_KEY` set** (it doesn't read the repo's `.env`).
To return to Gemini: remove `GROQ_API_KEY`.

### Brand side redesign (started 2026-11-14)
Goal: the brand app gets the creator workspace's layout (same shell, page headers, cards, tables) and its features are
cleaned up. Audit of the live brand app (all pages load, no API/console errors) found: the brand invite code could not
be used (no creator UI to enter it), chat was one-way (creators had no chat), and contract upload / deliverables /
invoices / chat were each repeated on 2–3 pages.

Owner decisions (2026-11-14):
- **Linking:** creators connect to a brand by entering the brand's invite code in their workspace
  (Settings → Brands, owner only). Brand-added (offline) creators stay.
- **Chat:** two-way — creators get a Messages page for their connected brands; one shared chat component.
- **Deal page is the hub:** contract upload/status, deliverables and invoices are created and changed only on the deal
  page (tabs). Contracts / Deliverables / Payments become filterable lists that link to the deal.
- **Analytics merges into a brand Home** (KPIs, revenue, pipeline, recent deals). Contract status control and activity
  notes stay as they are.

Steps:
| # | Step | Status |
|---|---|---|
| B1 | Shell styles + `PageHeader` move to `shared/components/shell/` (used by both shells) | done |
| B2 | Brand shell (same sidebar/top bar/⌘K/user menu), brand Home (merged analytics), Deals and Creators pages | done |
| B3 | Deal hub (tabs), Contracts/Deliverables/Payments lists, creator profile, Chat, Activity, clause review restyled | done |
| B4 | Creator side: Settings → Brands (enter code, list connected brands), Messages page | done |
| B5 | e2e, docs, deploy, live check | done (e2e 13/13 ×2; live check after deploy) |

What changed (2026-11-14):
- Brand sidebar: Overview (Home) · Partnerships (Deals, Creators, Chat) · Operations (Contracts, Deliverables,
  Payments) · Account (Activity); ⌘K search over pages, deals and creators; account menu with Sign out.
- `/brand` is the Home (KPIs + everything the Analytics page showed); `/analytics` redirects to it.
- New `/deals` list (search, stage filter, New deal dialog with optional value) and `/creators` roster (invite code,
  Onboard creator dialog, "On Creator OS" vs "Added by you").
- Deal page tabs: Contract (upload, status, clause review, sample PDF), Deliverables (add, status), Payments (invoice,
  status). The contract → deal-stage rules live in one place (`stageAfterContract`).
- Creator profile = profile, KPIs, their deals, Message button (the inline chat and upload were duplicates).
- Creator workspace: Messages page (owner only, unread badge in the sidebar) and Settings → Brands.
- Removed: `app/_shell/AppShell.tsx`, `BrandDealsPage.tsx`, the `/analytics` route, the unused `dealStageVariant`.
- The upload button says "Uploading & scanning…": the upload waits for the AI clause scan (slow Gemini model).


"Sign-in failed — Invalid or expired session" on the live site. Causes and fixes:
1. A stale stored session overrode the token the Google callback sent explicitly → the bearer middleware keeps a
   request's own `Authorization` header, and `OAuthCallbackPage` clears the old session first.
2. Sessions never refreshed (Supabase access tokens last ~1 h) → `shared/lib/session-refresh.ts` renews with the
   refresh token before expiry and once on a 401 (single-flight); a dead session goes to `/<role>/login?expired=1`.
3. Render free tier cold-starts → the login page pings `/health` on load to wake the backend.
4. Local only: `next.config.ts` now force-reloads the root `.env` (`@next/env` returned its cached result).
Verified against real Supabase (callback with old session, silent refresh, expired-session redirect); e2e 12/12.


### Phase 1 notes (done)
1. ✅ (2026-11-13) Backend feature `features/workspaces/`: models (Workspace, WorkspaceMember, role Literal), repository port,
   supabase_repository, in-memory demo repo + seed one primary workspace per demo creator, rules (slug `ws-` + 8 hex,
   fair-use cap of 3 owned workspaces), service (ensure primary workspace for a creator — idempotent, race-safe via the
   unique index; list mine; resolve slug-or-uuid for a member; create within the cap), router `/workspaces`
   (GET list, GET {ref}, POST).
2. ✅ (2026-11-13) Identity: split `features/auth/dependencies.py` so a `get_current_user` (token → user id, demo tokens included)
   exists alongside `get_current_actor`; workspace routes use `require_workspace_member(ref)` → WorkspaceContext
   (user, workspace, role). Invited members have no creators/brands row, so they must not depend on get_current_actor.
3. Google sign-in (after the owner confirms the Supabase Google provider is configured): frontend
   `signInWithOAuth` → `/auth/callback` → backend endpoint that creates the creator profile for a new Google user.
4. Then Phase 2 (shell + Home + wizard + pipeline) — the old creator views are removed in Phase 2, in the same change that
   replaces them, so creator login always lands on a working page.

### Phase 2 (done, 2026-11-13)
Backend
1. ✅ Migration 002 `content_items` (workspace-scoped; RLS on): title, description, type (long_form_video | post | reel |
   story | short_form_video), pillar, hook, target_platforms text[] (youtube | instagram | x | linkedin | facebook —
   planning tags only, no posting), due_date, assignee_user_id, stage (idea | scripted | in_production | scheduled |
   published), created_by, timestamps. Owner runs it.
2. ✅ Feature `content`: model/rules/port/Supabase + demo repos/service; router under `/workspaces/{workspace}/content`
   (GET list, POST create, PATCH update incl. stage move, GET stats for Home KPIs) — every route uses
   `require_workspace_member`. `GET /workspaces/{workspace}/members` for the wizard's "Assign To".
3. ✅ Google sign-in completion: `POST /auth/creator/oauth` creates the creator profile for a new Supabase (Google) user.
4. ✅ Remove backend code used only by the dropped creator views (negotiation, benchmarks, growth snapshots,
   `/creators/me*`, deal stats/weekly value, personal contracts, creator contract status, upload-sample), after grepping
   the brand frontend for any use. Keep `deals.list_for_creator` (Brand CRM, Phase 5).
Frontend
5. ✅ Remove old creator pages (`/creator`, `/creator/board`, `/creator/negotiate/[dealId]`) and their features;
   creator login → `/dashboard/<slug>`.
6. ✅ Workspace shell at `src/app/dashboard/[workspace]/` (today's colours): sidebar groups (only built pages listed),
   workspace switcher, user menu (Sign out), top bar (sidebar toggle, ⌘K palette with quick actions), page header
   component; custom 404.
7. ✅ Home (KPIs, Recent Content, content-by-platform card instead of followers — no connections, quick actions),
   onboarding banner; Content Pipeline (empty state + 3 step cards, Filters panel, kanban with drag-and-drop between
   stages); 5-step Add Content wizard (deal association arrives in Phase 5, AI generate buttons in Phase 3).
8. ✅ Google button on creator login/signup + `/auth/callback`.
Verify: backend tests, API contract, e2e for every new page/flow, real-DB check after migration 002.

Phase 2 notes
- **Owner actions pending:** (1) run `supabase/migrations/20261113010000_content_items.sql` in the SQL editor (the two
  `drop column` lines of migration 001 too, if not done); (2) Supabase → Authentication → URL Configuration → Redirect
  URLs: add `http://localhost:3000/auth/callback` and `https://ucs-503-p-202627-creator-os.vercel.app/auth/callback`;
  (3) Vercel env must have `NEXT_PUBLIC_SUPABASE_URL` (the Google button needs it). Then: live check of content CRUD +
  a real Google sign-in.
- Google sign-in uses the Supabase authorize redirect + URL-fragment tokens — no Supabase JS SDK added.
- Creator branches left in shared brand pages (chat creator list, deliverable/payment creator views) are unreachable
  now that creators are redirected to `/dashboard`; Phase 5 (Brand CRM) decides whether creators get deal pages back —
  delete or reuse them then.
- Unused DB tables after the cleanup: `negotiation_sessions`, `negotiation_offers`, `negotiation_conversations`,
  `growth_snapshots` (and benchmark data read from deals). Not dropped — ask the owner before writing a drop migration.
- Known gaps by design: no theme toggle (light only), no bell / Notifications (Phase 7), no Publish button (no posting),
  Deal Association in the wizard arrives with Brand CRM (Phase 5), AI Generate buttons in Phase 3.

### Phase 3 (done, 2026-11-14)
Backend
1. ✅ Migration 003: `content_scripts` (content_item_id PK → content_items on delete cascade, body text ≤ 50k, updated_by,
   timestamps), `workspace_ai_knowledge` (workspace_id PK: brand, audience, strategy, custom_output_format, ≤ 4k each),
   `ai_suggestions` (workspace_id, suggestions jsonb, generated_at, dismissed ids) — RLS on, no policies.
2. ✅ Scripts (built inside `features/content` — a script always belongs to an item): `GET/PUT /workspaces/{ws}/content/{item}/script` (auto-save; first non-empty save moves an
   `idea` item to `scripted`; `content.rules.is_scripted` becomes "has a script"), `POST …/script/outline` (Gemini).
3. ✅ `features/ai_assist`: `GET/PUT /workspaces/{ws}/ai-knowledge`; `POST /workspaces/{ws}/ai/generate`
   (field = title | description | hook, from the draft + knowledge); `GET /workspaces/{ws}/ai/suggestions` (24 h cache),
   `POST …/suggestions/refresh`, `POST …/suggestions/{id}/dismiss`, create-from-suggestion via the content API.
   Add LLM port methods in `shared/llm`; 503 "temporarily unavailable" without a Gemini key (as contract-intelligence);
   per-workspace rate limit on AI calls (100-user target).
Frontend
4. ✅ Sidebar "Create" group: Scripts (`/scripts`: two panes — item list + editor with debounced auto-save and Generate
   outline) and AI Assistant (`/ai-suggestions`: 3 info cards, suggestions card, tips card).
5. ✅ Settings shell with the AI knowledge tab only (`/settings/ai-knowledge`); other tabs arrive in Phases 6–7.
6. ✅ Wizard + board: Generate Title / Description / Hook buttons; clicking a card opens an item editor (edit fields,
   inline generate, link to its script).
Verify: unit tests for rules, API tests with a fake LLM, cross-workspace 403/404 tests, e2e for Scripts/AI pages.

Phase 3 notes
- **Owner actions pending:** (1) run `supabase/migrations/20261114000000_scripts_and_ai.sql`; (2) the `GEMINI_API_KEY`
  in the root `.env` is rejected by Google (401 "API key not valid" — it is not an AI Studio API key). Create one at
  https://aistudio.google.com/apikey, put it in the root `.env` and in the deployed backend's env. Until then every AI
  button answers "AI is temporarily unavailable" (503) and the rest of the app works.
- Rate limit: 30 AI calls per workspace per 10 minutes, in process memory (`ai_assist/rules.py::RateLimiter`) — move to
  Redis/DB if the API runs on several instances (Phase 8).
- AI success paths are tested with a fake LLM (`tests/features/ai_assist/test_ai_assist_api.py`); e2e checks the
  "unavailable" path because the e2e backend has no key.

### Phase 4 (done, 2026-11-15)
Read spec §4.3 Calendar (`/schedule`) and §4.4 Approvals (`/approvals`) in the Rebuild Spec PDF first.
Backend
1. ✅ Migration 004: `scheduled_at timestamptz` on `content_items` (+ index); `publish_requests` (workspace_id,
   content_item_id, requested_by, source human|agent, status pending|approved|rejected|published, reason, decided_by,
   timestamps) — RLS on.
2. ✅ content: schedule/unschedule an item (sets `scheduled_at`, moves it to Scheduled); list by date range for the calendar.
3. ✅ `features/approvals`: create a publish request, list pending, approve / reject with a reason; approving marks the item
   Published (no platform posting — "publish" means the creator confirms it went live). Agents (API keys) arrive in Phase 6.
Frontend
4. ✅ Calendar page (month/week grid, day cell → Add Content wizard with that date, "Schedule Post" button, drag an item to
   a day); Approvals page (pending list, approve/reject dialog, empty state "Nothing waiting").
5. ✅ Sidebar Plan group: Calendar, Approvals; ⌘K "Schedule Content".
Verify: rules/service/API tests (cross-workspace 403/404), e2e for both pages, live DB check after migration 004.
Phase 4 notes
- **Deploy order:** run `supabase/migrations/20261115000000_calendar_and_approvals.sql` BEFORE deploying this backend —
  the new `scheduled_at`/`published_at` fields make content inserts fail on a database without those columns.
- Requests are created by people for now ("Request approval" in the item editor); Phase 6 adds agent requests
  (`source='agent'`, `agent_name`) and role rules for who may decide.
- The feed has no "Native (Graph)" source or Engaged sort: there are no platform connections.

### Phase 5 (done, 2026-11-16)
Read spec §4.8 Brand CRM (`/crm`) and workflow 5 ("New Deal → content") in the Rebuild Spec PDF first.
Owner decision already made: brand deals made on Creator OS with this creator show in the CRM.
Backend
1. ✅ Migration 005: `crm_deals` (workspace_id, contact name/company/email, deal size, currency, status prospect|pending|
   negotiating|signed|active|completed|lost, priority, start/end/next-follow-up dates, notes, deliverables text,
   created_by, timestamps) — RLS on; `content_items.crm_deal_id` (nullable FK) for the wizard's Deal Association.
2. ✅ `features/crm`: CRUD + KPIs (pipeline value, active, won, follow-ups due); a read-only list of Creator OS brand
   deals for the workspace's creator (`deals.list_for_creator` via `workspaces.creator_id`) merged into the CRM table
   (marked "On Creator OS").
3. ✅ Content: optional `crm_deal_id` on create/update, validated to the same workspace.
Frontend
4. ✅ Brand CRM page (KPI cards, filters, deals table, status pills), 4-step New Deal wizard (Contact, Deal, Timeline &
   Notes, Content — "Create a content item for this deal"), deal drawer/edit.
5. ✅ Wizard step 4 Deal Association search; sidebar "Monetize › Brand CRM"; ⌘K "Manage Brands".
6. ✅ Decide (with the owner) what happens to the unreachable creator branches in the shared brand deal pages.
Verify: rules/service/API tests (cross-workspace), e2e for CRM + deal association, live DB after migration 005.
Phase 5 notes
- **Deploy order:** run `supabase/migrations/20261116000000_brand_crm.sql` BEFORE deploying this backend (content
  inserts write `crm_deal_id`).
- One status vocabulary everywhere (the spec mixed Lead/Prospect/Closed/Urgent): prospect, pending, negotiating,
  signed, active, completed, paid, cancelled; Closed = completed + paid; priorities low/medium/high.
- Total Value is shown per currency; there is no FX conversion.
- Item 6: creator-only branches removed from chat, contracts, deliverables and payments (commit `e49effc`).
  Owner decision (2026-11-16): the red-flag clause review is shown to **both** brands (`/contracts/[id]/clauses`) and
  creators (workspace › Monetize › Contracts → `/dashboard/[ws]/contracts/[id]`), one shared `ClauseReview` component.
  Invited team members (Phase 6) have no creator profile, so `/contracts` (actor-scoped) won't list for them yet —
  revisit with the permission map.
- `AppShell` renders brand pages only once the session is known not to be a creator's (a creator opening `/chat` used
  to fire brand-only API calls before the redirect).
- Skipped from the spec table: bulk-select checkboxes and the column-visibility toggle.

### Phase 6 (6a done 2026-11-17; 6b pick up here)
Read spec §4.12 Settings (Workspace, Members, Roles, API keys, Webhooks, Audit log) and workflows 5.3–5.5 first.
Backend
1. ✅ Migration 006: `workspace_invites` (email, role, token hash, expires, accepted_at), `api_keys` (name, prefix,
   hash, scopes, approval_required, last_used_at, revoked_at), `webhooks` (url, secret, events, active),
   `audit_log` (actor, action, target, allowed/denied, at) — RLS on.
2. ✅ Members: invite by email (Resend), accept link → membership (invited users have no creator profile; they use
   `get_current_user_id`), change role, remove; owner can't be removed; 2 seats per role (spec).
3. ✅ Roles → permissions map in `workspaces/rules.py` (owner all; script_writer: content + scripts; video_editor:
   content + calendar; brand_manager: CRM + approvals); enforce with a `require_permission(...)` dependency on every
   workspace route; hide sidebar items the role can't open.
4. API keys (hashed, shown once) with scopes; agent requests create publish requests with `source='agent'`; no key can
   approve. Webhooks with HMAC-signed payloads for content.stage_changed, publish.* events; audit log writes.
Frontend
5. ✅ Settings tabs: Workspace (rename), Members, Roles, API keys, Webhooks, Audit log; invite accept page.
Verify: permission matrix tests per role and endpoint, invite flow e2e, live DB after migration 006.
Phase 6a notes
- **Owner actions pending:** (1) run `supabase/migrations/20261117000000_team_and_audit.sql` before deploying;
  (2) set `APP_URL` (root `.env` and the deployed backend) to the public frontend address, e.g.
  `https://ucs-503-p-202627-creator-os.vercel.app` — invitation emails link there; (3) for invitation emails to reach
  anyone but you, verify a sending domain in Resend and change the sender in `shared/email/resend_adapter.py`
  (today `onboarding@resend.dev` only delivers to the Resend account owner). Until then copy the link from Members.
- Permission defaults (5/6/8 of 11) are my reading of the spec's role descriptions; the owner can change them.
- Contracts (creator workspace) are owner-only: they come from the owner's own creator profile.
- Invited people sign in or sign up as a creator (email or Google); they also get their own primary workspace.

Phase 6b (done 2026-11-14)
1. ✅ Migration 007: `api_keys` (workspace, name, prefix, sha256 hash, scopes text[], created_by, created_at, last_used_at,
   revoked_at), `webhook_endpoints` (workspace, https url, events text[] (empty = all), secret, active),
   `webhook_deliveries` (endpoint, event, payload, attempts, next_attempt_at, status) — RLS on.
2. ✅ Key auth: `Authorization: Bearer cos_<prefix>_<secret>` resolves to a key (not a user) → a `WorkspaceContext` with
   scope-derived permissions; scopes content:read/write, publish:write, channels:read, analytics:read,
   webhooks:write, owner. Keys can never approve, issue keys, invite members or delete the workspace. Audit every key
   call under the key's name. Agent publish requests → `publish_requests.source='agent'`, `agent_name`.
3. ✅ Webhooks: events publish.pending_approval / approved / rejected, content.stage_changed (publish.succeeded/failed and
   batch.completed need platform posting — not applicable); HMAC-SHA256 signature header over the raw body;
   retries with backoff for ~15 h (a background loop in the API process; note the multi-instance caveat).
4. ✅ Settings tabs: API keys (create → secret shown once, revoke) and Webhooks (add, send test, delete).
Verify: scope matrix tests, signature test, retry schedule test, e2e for both tabs, live DB after migration 007.
Phase 6b notes
- **Owner action:** run `supabase/migrations/20261118000000_api_keys_and_webhooks.sql` BEFORE deploying this backend
  (every workspace request now checks for API keys).
- `publish.succeeded`, `publish.failed` and `batch.completed` from the spec are not emitted: there is no platform
  posting. "Approve" marks the item Published.
- The retry loop runs inside each API process (atomic claims). Move it to a worker if delivery volume grows (Phase 8).

### Phase 7 (done, 2026-11-14)
Read spec §4.9 Notifications, §4.11 Support, §4.12 Profile / Notifications / Appearance first. No Billing (free app),
no Connections (no platform integrations), light only (no Appearance theme toggle — owner decision).
1. ✅ Migration 008: `notifications` (workspace, user, category, title, body, link, read_at, archived_at),
   `notification_preferences` (user: dnd, quiet hours, per-category in-app/email), `support_tickets`
   (workspace, user, subject, category, priority, description, status) — RLS on.
2. ✅ Create notifications from existing events: publish requested/approved/rejected (to owner/requester), content
   assigned, invite accepted, due tomorrow (daily sweep in the background loop).
3. ✅ Bell popover in the top bar (unread count, filters, "View all"), Notifications page (list, read/archive,
   filters), Settings › Profile (name, phone, location, timezone, bio, website; email read-only), Settings ›
   Notifications (preferences), Support page (overview, my tickets, FAQ accordion, create-ticket dialog).
Verify: unit/API tests, e2e for bell + notifications + support, live DB after migration 008.
Phase 7 notes
- **Owner actions:** run `supabase/migrations/20261119000000_notifications_profile_support.sql` BEFORE deploying;
  optionally set `SUPPORT_EMAIL` (backend env) to receive new tickets by email.
- Categories are the 4 the app can actually produce; the spec's comments, announcements, security and billing
  categories have no source yet (and billing doesn't exist). Digest frequencies are not built (all instant).
- Settings is open to every member (Profile, Notifications); Workspace / AI knowledge / API keys / Webhooks tabs
  show only to roles that may use them.
- "Delete my account": owner decision (2026-11-14) — delete everything. Built and verified on the live DB.

### Phase 8 progress
- ✅ Speed (2026-11-14). Measured with `scripts/perf_check.py` against the live DB from this machine (one database
  round trip ≈ 190 ms here): reads 700 ms → ~190–210 ms (one round trip), card move 1.3 s → ~380 ms as users see it,
  script autosave → ~430 ms (2 trips). Frontend: cached page data (`shared/lib/query-cache.ts`) + remembered workspace
  list: sidebar navigation and browser refresh draw in ~50 ms even with 200 ms API latency.
- ✅ Concurrency bug found by the benchmark: supabase-py's HTTP/2 sessions are not thread-safe — parallel queries
  failed with `httpx.ReadError`. Database + auth sessions now pooled HTTP/1.1 (300 queries from 64 threads, 0 errors).
- **Owner action for the biggest remaining win:** host the backend in the same region as the Supabase project
  (Supabase → Project Settings → General → Region). Each round trip drops from ~190 ms to ~2–5 ms.

- ✅ Load test (`scripts/load_test.py`, live DB, backend on this machine): 100 concurrent users, realistic pace
  (action every 4–8 s, 15 s ramp-up): 5,566 requests, **0 errors**, 60 req/s; median reads ~230 ms, card move
  ~490 ms, autosave ~550 ms; p95 1.2 s reads / 2.6–3.8 s writes. Stress pace (an action every ~1 s, all users at
  once): 0 errors, but the database caps at ~80 queries/s (seen as ~27 req/s with long queues) — the Supabase
  compute tier, not the app. **Owner options:** same-region backend (biggest win) and/or a larger Supabase compute.
- ✅ Security review: Next.js 16.3.1 → 16.4.6 (critical RCE advisories), sharp/source-map-js fixed (`npm audit
  --omit=dev`: 0); pypdf 6.16 → 7.1 (parses uploaded contracts; 26 advisories), pyjwt, certifi, urllib3, multidict,
  pyasn1 upgraded (`pip-audit`: 0). Remaining: 8 moderate advisories in lint tooling only (never shipped). Secrets scan
  of tracked files and history: none. Security headers on every frontend page; `X-Powered-By` removed.
- ✅ Ops: `GET /health`; README deploy checklist (env vars, migrations in order, region, email domain).

### Phase 8 plan (kept for reference)
1. Load test: 100 concurrent users against a staging backend (locust or k6 script in `backend/scripts/`), covering
   login, workspace shell, content list/create/move, scripts auto-save, CRM, notifications poll. Targets: p95 < 500 ms
   (non-AI), 0 errors. Fix hot spots (per-request Supabase clients, N+1 lookups such as `UserDirectory.describe` per
   audit entry, `GET /workspaces` permission lookups, missing indexes).
2. Security review: dependency audit (`uv pip audit` / `npm audit`), auth/permission matrix re-check, rate limits on
   auth and AI, headers (CSP, HSTS) on the frontend, secrets scan; rotate any leaked keys.
3. Ops: structured logging, health endpoint, error page polish; README deploy steps (env vars incl. APP_URL,
   SUPPORT_EMAIL, GEMINI_MODEL_FALLBACK; migrations 001–008 in order).
4. Final docs pass (README, ARCHITECTURE, FEATURES, PROGRESS) and a full e2e run.
### Phase log
- **2026-11-14 — Phase 8 (hardening)**: 100-user load test (0 errors), cheaper workspace open + event emission,
  dependency upgrades for all known vulnerabilities in shipped code, security headers, `/health`, deploy docs.
  Checks: 225 backend tests, contracts kept, tsc/eslint/prettier, build, smoke 36/36, e2e 11/11 on Next 16.4.6.
- **2026-11-14 — Delete my account + speed**: `DELETE /me` erases the person and everything theirs (verified live: no
  rows left, login gone, old session 401, other workspaces intact); Settings › Profile danger zone. Backend: membership
  cache + single-query lookup, parallel queries, background webhooks, 64 DB threads, thread-safe HTTP/1.1 sessions
  (fixes parallel-query crash). Frontend: stale-while-revalidate page cache, shell drawn from the remembered workspace
  list. Phase 7 verified live. Checks: 225 backend tests, contracts kept, tsc/eslint/prettier, build, e2e 11/11.
- **2026-11-14 — Phase 7 (notifications, profile, support)**: migration 008; `features/account` (profile incl. name
  on the login, preferences with DND/quiet hours), `features/notifications` (events → inbox + email, hourly
  due-tomorrow sweep, bell + page with search/filters/archive), `features/support` (tickets, FAQ); Settings open to
  every member with permission-aware tabs; bell refreshes instantly after read/archive. Phase 6b verified live.
  Checks: 221 backend tests, contracts kept, mypy 113, tsc/eslint/prettier, build, smoke 36/36, e2e 11/11 (fresh
  backend and warm).
- **2026-11-14 — Phase 6b (API keys + webhooks)**: migration 007; `features/integrations` (scoped, hashed, audited
  keys acting as role `agent`; agent publish requests; signed webhooks with public-https check, first try after the
  response and ~15 h of retries via an atomic-claim loop); Settings › API keys and › Webhooks. Phase 6a verified live
  (invite → accept → permissions → audit → removal; token stored hashed). Checks: 203 backend tests, contracts kept,
  mypy 113, tsc/eslint/prettier, build, smoke 32/32, e2e 10/10 (twice).
- **2026-11-17 — Phase 6a (team, permissions, audit)**: migration 006; invites (hashed tokens, seats, email-matched
  accept), 11 permissions enforced on every workspace route (refusals audited), owner-only role management, audit log
  ("Opened the workspace" throttled to 30 min); Settings › Workspace (General, Members, Roles, Audit log), invite page,
  permission-aware sidebar + "no access" panel; email port moved to `shared/email`, never emails in demo mode. Checks:
  187 backend tests, contracts kept, mypy 113, tsc/eslint/prettier, build, smoke 30/30, e2e 9/9 (fresh backend, twice).
- **2026-11-16 — clause review for brands and creators; Phase 5 verified live**: shared `ClauseReview` component;
  brands now see flagged clauses (previously the clean contract only); creator workspace gets Contracts (list of
  contracts from their Creator OS deals) + review. Live: CRM CRUD, per-currency totals, deal link (cross-workspace
  400), stranger 403, delete keeps content unlinked, cleanup ok. Checks: tsc/eslint/prettier, build, smoke 28/28, e2e 8/8.
- **2026-11-16 — Phase 5 (Brand CRM)**: migration 005; `features/crm` (CRUD, KPIs per currency, pipeline overview,
  top brands, follow-ups due, read-only Creator OS brand deals); content `crm_deal_id` (same-workspace only); CRM page
  (KPIs, filter panel, sortable table, paging, CSV export, Pipeline & Insights, On Creator OS), 4-step Create/Edit
  Deal wizard with linked content item, Deal Association in the Add Content wizard, sidebar Monetize, ⌘K Manage
  Brands. Brand pages: creator-only branches removed; AppShell gates rendering. A parallel cleanup's staged deletions
  slipped into `25e7b78` and were restored in `0f20717`. Checks: 171 backend tests, contracts kept, mypy 113,
  tsc/eslint/prettier, build, smoke 26/26, e2e 7/7. Phase 4 verified live (incl. simultaneous approve/reject → one wins).
- **2026-11-15 — Phase 4 (Calendar + Approvals)**: migration 004; content `scheduled_at`/`published_at` with
  `apply_stage_rules`; `features/approvals` (request, approve → Published, reject with reason, one pending per item,
  atomic decisions); Calendar (week/month, day → wizard with due date, chips, feed with platform/range/search) and
  Approvals pages; editor gets "Scheduled for" and "Request approval". Checks: 161 backend tests, contracts kept,
  mypy 113, tsc/eslint/prettier, build, smoke 25/25, e2e 6/6.
- **2026-11-15 — Phase 3 verified live + Gemini resilience**: migration 003 on the live DB (scripts save, idea →
  Scripted, KPI, knowledge); live Gemini: hook, 2.1k-char outline, 6 suggestions, 24 h cache, dismiss, stranger 403.
  The configured `gemini-3.8-flash` was returning 503/504 under load → adapter now caps calls at 15 s and falls back
  to `GEMINI_MODEL_FALLBACK` (default `gemini-flash-lite-latest`, ~2 s). Commit `0fbae22`.
- **2026-11-14 — Phase 3 (Scripts + AI)**: migration 003; scripts with 1 s debounced auto-save (first script → Scripted;
  Scripted KPI counts scripts); `features/ai_assist` (AI knowledge, Generate title/description/hook/outline, 24 h
  suggestions with Create/Dismiss, 503 when AI is unavailable, 429 per-workspace limit); frontend Scripts page, AI
  Suggestions page, Settings › AI knowledge, Generate buttons in the wizard and the new item editor (click a card),
  sidebar Create/Workspace groups, ⌘K actions. Checks: 151 backend tests, import contracts kept, mypy 113 (no new),
  tsc/eslint/prettier clean, build, route smoke 23/23, e2e 5/5. Live: migration 002 + content API verified on the
  real DB (create/move/stats, stranger 403, bad assignee 400, cleanup ok); Gemini key found invalid (see notes).
- **2026-11-13 — Phase 2 frontend**: workspace shell (`features/workspaces`: sidebar with switcher/new workspace/user menu,
  collapsible, ⌘K palette, `PageHeader`), Home and Content Pipeline (`features/content`: KPIs, content by platform,
  recent content, onboarding banner, kanban with drag-and-drop + "Move to" menu, filters, 5-step wizard), `/dashboard`
  redirect, Google button + `/auth/callback`, custom 404, native `<dialog>` modal (`shared/components/ui/Dialog`).
  Removed old creator pages (`/creator`, `/creator/board`, `/creator/negotiate/[dealId]`), creator-only contract
  actions, `GrowthTracker`; brand `AppShell` now brand-only. API types regenerated. Checks: tsc, eslint (2 older
  warnings), prettier, build, route smoke 20/20, e2e 4/4 (new creator flow: wizard, KPIs, ⌘K, drag-and-drop,
  filters, id→slug, no-access state, sign-out, 404). Screens checked at 1280 px and 390 px.
- **2026-11-13 — dead creator-only backend removed**: negotiation + benchmarks features, growth snapshots,
  `PATCH /creators/me`, deal stats/weekly value, personal contract uploads, creator contract status, negotiation LLM
  prompts, `shared/money.py`. Kept `/creators/me/brands` and `/creators/me/link-brand`. 133 backend tests; mypy
  131 → 113 errors (older baseline, CI runs pytest only). Commit `0031e92`.
- **2026-11-13 — Google sign-in completion (Phase 2, item 3)**: `POST /auth/creator/oauth` (Bearer = Supabase access token from the Google redirect, body = refresh token) returns the usual `AuthSession`; first call creates the creator profile from the Google name, later calls reuse it; brand accounts are refused. Live check: 2 temporary users → 1 profile each, repeat call idempotent, primary workspace created, anonymous 401, cleanup ok. 171 backend tests.
- **2026-11-13 — content backend (Phase 2, items 1–2)**: migration 002 `content_items` written (`supabase/migrations/20261113010000_content_items.sql`, **owner must run it**); feature `features/content` (models, rules incl. 30-day KPI deltas, port, Supabase + demo repos, service, router `/workspaces/{workspace}/content` GET/POST/PATCH + `/stats`); `GET /workspaces/{workspace}/members` (names via `UserDirectory`). Assignee must be a member; items from another workspace → 404; non-members → 403. 169 backend tests; no new ruff/mypy errors (older baseline errors in seed/demo code remain — CI runs pytest only).
- **2026-11-13 — single .env**: root `.env` (backend + `NEXT_PUBLIC_*`); backend loads it by absolute path
  (`shared/config.py`), Next loads it in `next.config.ts`; CI sets dummy demo-mode env. Commit `11bbdea`.
- **2026-11-13 — Phase 1 verified on live DB**: migration 001 applied by owner (leftover `plan`/`trial_ends_at` columns
  from the first draft — owner asked to run the two `drop column` lines; harmless meanwhile). Live check with a temporary
  user: 10 concurrent first requests → 1 primary workspace; slug/id access; stranger refused; cap of 3; cleanup ok.
  Google + email providers enabled in Supabase. Root `.env`: two owner-added lines fixed (leading spaces, invalid key
  names → `GOOGLE_OAUTH_CLIENT_SECRET` / `GOOGLE_OAUTH_CLIENT_ID`; unused by the app).
- **2026-11-13 — free for everyone**: removed plan/trial from migration 001 (with `drop column if exists` in case the
  draft was applied), the Workspace model, service and tests; slot limit renamed to a fair-use cap. Billing dropped from the plan.
- **2026-11-13 — workspaces backend**: `features/workspaces` (models, rules, port, Supabase + demo repos, service, router `GET/POST /workspaces`, `GET /workspaces/{workspace}`), `get_current_user_id` (identity without a brand/creator profile, cached), `require_workspace_member` (slug or id; 404 unknown, 403 non-member), `DuplicateError` for race-safe primary-workspace creation. 157 backend tests. Commit `65a99b6`.
- **2026-11-13 — migration 001 written** (`supabase/migrations/20261113000000_creator_workspaces.sql`: `workspaces`,
  `workspace_members`, RLS on). **Owner must run it** before the real-database check of Phase 1.
- **2026-11-13 — security**: demo accounts only in offline demo mode outside production, demo password required, raw
  user-id tokens rejected; 10 public endpoints now require a session; one access rule (`deals.can_access_deal` via
  `load_accessible_deal` / `load_accessible_contract`) closes cross-brand IDORs on contracts, deliverables, payments,
  negotiation sessions, escalations. 146 backend tests incl. cross-tenant 403 tests; e2e 3/3. Commit `2f078ca`.

> This file was rewritten end-to-end to reflect the actual live application
> (`backend/` + `frontend/`, FastAPI + Supabase + Next.js). The prior version
> of this file documented a different, since-deleted NestJS/Prisma/Docker
> stack (`apps/api` + `apps/web`) that is no longer part of this project —
> those folders remain in the repo as historical leftovers only.

---

## Tech Stack

| Layer            | Technology                                    | Notes                                                                 |
| ----------------- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| Frontend          | Next.js 16 (App Router, Turbopack)            | TypeScript, no Tailwind — hand-written CSS custom-property design tokens |
| Backend           | FastAPI (Python 3.13)                         | Hexagonal / ports-and-adapters architecture                             |
| Database & Auth   | Supabase (Postgres + GoTrue Auth)             | Accessed via `supabase-py`, service-role client for backend writes      |
| AI                | Google Gemini (`gemini-*-flash`)              | Contract clause scanning, negotiation chat, script drafting — both AI paths now on Flash (switched off Pro for quota headroom) |
| Transactional email | Resend                                       | Invite/notification emails                                              |
| Backend package mgmt | `uv`                                        | Lockfile-based, `uv.lock` committed                                     |
| Frontend package mgmt | `npm`                                       | `package-lock.json` committed                                           |
| API typing bridge | `openapi-typescript`                          | Generates `frontend/lib/api-types.ts` from the FastAPI OpenAPI schema — the frontend never hand-writes API types |
| API client        | `openapi-fetch`                               | Typed fetch wrapper (`frontend/lib/api.ts`) built on the generated types |
| Backend tests     | `pytest` + `pytest-asyncio`                   | Unit tests against fakes, integration tests against the FastAPI app     |
| Frontend checks   | `tsc --noEmit`, `eslint`                      | No frontend test framework configured                                   |
| Target deploy     | Vercel (frontend) + Render (backend)          | Guide written; not yet live as of this entry                            |

---

## Architecture

### Backend — hexagonal (ports & adapters)

```
backend/
├── domain/                    # Pure business logic — zero I/O, fully unit-testable
│   ├── models/                  # Pydantic models: Deal, Contract, Payment, Deliverable,
│   │                             # NegotiationSession/Offer/Conversation, Message,
│   │                             # GrowthSnapshot, Creator, Brand, ActivityLog, ...
│   ├── logic/                   # Pure functions:
│   │                             #   negotiation.py — calculate_base_rate/range/forecast
│   │                             #   money.py — format_inr() (Indian digit grouping)
│   │                             #   growth.py — estimate_weekly_growth_rate()
│   │                             #   transitions.py — contract/deliverable status state machines
│   └── interfaces/              # Repository protocols (the "ports")
├── application/
│   └── services/                # Use-case orchestration: DealService, ContractService,
│                                 # PaymentService, DeliverableService, NegotiationService,
│                                 # CreatorService, AuthService, MessageService, ...
├── infrastructure/              # Adapters (the "ports" implemented)
│   ├── supabase/                  # SupabaseXRepo implementations + client.py
│   │                               # (lru_cache'd client by default; fresh=True for any
│   │                               #  call that mutates auth session state)
│   ├── llm/gemini_adapter.py      # GeminiAdapter — clause segmentation, negotiation chat,
│   │                               # script drafting (Google Search grounding on the chat path)
│   ├── email/resend_adapter.py
│   └── pdf/                       # Contract text extraction
├── interface/
│   ├── routers/                 # FastAPI routers — one per resource (auth, deals,
│   │                             # contracts, deliverables, payments, negotiation,
│   │                             # messages, creators, activity_log, analytics, benchmarks)
│   └── dependencies.py          # get_current_actor/get_current_brand — JWT → ActorContext,
│                                 # with a 30s in-memory cache to avoid re-resolving identity
│                                 # on every request in a page load
├── tests/
│   ├── unit/                    # Service/domain-logic tests against fakes
│   ├── integration/              # Full-app tests via FastAPI's TestClient
│   └── fakes/fake_repos.py       # In-memory repo doubles implementing the domain interfaces
├── seed_demo.py                 # Builds a full realistic demo dataset from scratch
├── reset_demo.py                # Wipes all demo/test data (preserves any real accounts)
└── main.py                      # FastAPI app, CORS (FRONTEND_URL env var), router registration
```

Every blocking Supabase call is wrapped in `asyncio.to_thread()` (see Milestone 6) — the
`supabase-py` client is synchronous, and without that wrapping every request serialized
behind the event loop instead of running concurrently.

### Frontend — Next.js App Router

```
frontend/
├── app/
│   ├── (auth)/                  # brand/creator login & signup — each login page lists
│   │                             # every demo account as a ready-to-click quick-login button
│   ├── (brand)/                 # Route group name is historical — pages here are SHARED
│   │   │                        # between both roles via `isBrand` branching, not brand-only:
│   │   ├── brand/                  # brand's deal list / dashboard
│   │   ├── contracts/               # shared: brand sees Creator/Contract/Reviewed/Accept;
│   │   │                            # creator sees their own full contract detail
│   │   ├── deliverables/            # shared: creator drives production status,
│   │   │                            # brand only approves/rejects/requests revision
│   │   ├── payments/                # shared: binary paid/not-paid, deliverable-linked invoices
│   │   ├── deals/[id]/              # brand's deal detail (contracts, deliverables, payments —
│   │   │                            # no negotiation UI, that lives on the creator's own page)
│   │   ├── creators/[id]/           # brand's view of one creator: embedded chat, contracts
│   │   ├── chat/                    # shared brand<->creator direct-message hub (polling)
│   │   ├── analytics/, activity/
│   └── (creator)/
│       ├── creator/                 # creator Dashboard: profile, linked brands, deals table,
│       │                            # growth tracker, contracts, niche benchmarks —
│       │                            # NO rate calculator or AI chat here anymore
│       ├── creator/board/            # Kanban deal-stage board
│       └── creator/negotiate/[dealId]/  # per-deal negotiation workspace: rate calculator,
│                                        # suggested range + why-this-rate breakdown,
│                                        # forecast chart, pre-send checklist, AI chat + history
├── components/
│   ├── AppShell.tsx, StatusPill.tsx, EmptyState.tsx, ...
│   └── creator/                     # ForecastChart, RateCalculatorForm, NegotiationChat,
│                                     # GrowthTracker, DealsTable — split out of the old
│                                     # monolithic /creator page into single-purpose components
└── lib/
    ├── api.ts                       # typed client (openapi-fetch + generated types)
    ├── api-types.ts                 # generated — never hand-edited
    └── auth.ts                      # localStorage session read/write
```

### Key design decisions

- **Hexagonal architecture**: `domain/` has no imports from `infrastructure/` or `interface/` —
  every domain function is testable with plain Python objects, no mocks of Supabase needed.
- **Shared-page pattern**: contracts/deliverables/payments/chat are each *one* route serving
  both roles, branching on `loadSession()?.role`, rather than duplicated brand/creator pages.
- **Money is always ₹, Indian digit grouping** (`₹5,46,000`, not `₹546,000`) via `format_inr()`.
- **Role-gated status transitions are enforced server-side**, not just hidden in the UI — e.g.
  a creator cannot approve their own deliverable, a brand cannot advance production status,
  even by calling the API directly.

---

## Timeline

### Source recovery

The original `backend/`/`frontend/` source was found deleted from disk mid-session and
restored from a GitHub backup (`Bhuvan7888/AI-Content-Manager`). This is also where a
committed `backend/.env` was first discovered — see Security remediation below.

### Change-request feature build-out

Implemented the creator-side and brand-side gaps from the original change-request audit,
with matching Supabase migrations:

- `deals.brand_id` made nullable (creators can log their own unlinked projects)
- `deals.value_inr`, `deals.brand_viewed_at`
- `contracts.creator_status`
- `payments.platform_fee_inr`, later `payments.deliverable_id`
- `brands.description`
- New tables: `growth_snapshots`, `negotiation_conversations`, `messages`
- Later: `deliverables.contract_id` (link a deliverable to the contract it was scoped under)

### Negotiation feature overhaul

- Negotiation scripts switched from hardcoded `$` to real `₹` formatting via `format_inr()`.
- **Fixed a real rate-calculator bug**: `calculate_base_rate()` multiplied the full weekly
  view count directly by the niche CPM instead of dividing by 1,000 first — CPM means
  *cost per thousand views*. Every calculated rate was inflated ~1000x (a realistic
  ₹9,720 base rate was showing as upwards of ₹7–26 lakh). Fixed the formula, updated the
  unit test, and recomputed every seeded demo negotiation to match.
- Added the AI negotiation chat: Gemini-backed, persistent conversation history, brand
  auto-identification via Google Search grounding, multi-turn context, graceful 503 on
  quota exhaustion instead of a crash.
- Split the single, increasingly cluttered `/creator` page into a general **Dashboard**
  (`/creator`) and a dedicated per-deal **Negotiation workspace**
  (`/creator/negotiate/[dealId]`) with its own componentized rate calculator, forecast
  chart, checklist, and chat.
- Rebuilt the forecast chart from a bare unlabeled polyline into a real interactive band
  chart: proper nice-number axis scaling (was wasting up to two-thirds of the chart height
  on a fixed 0-based scale), real calendar-date x-axis, pointer/touch crosshair + tooltip
  with tap-to-pin, and a dashed reference band showing today's suggested range.
- The negotiate page now shows the creator's current follower count, engagement rate, and
  every rate-calculator input (views/week, CPM, tier multiplier, engagement adjustment)
  right next to the suggested range, so the number is explainable, not just asserted.

### Messaging

- Added direct brand↔creator messaging (distinct from the AI negotiation chat), with a
  shared `/chat` hub page, replacing the old brand-only "Negotiate" nav item.
- Brand's creator-detail page gained an embedded chat thread and a contracts list with
  upload timestamps.

### Contracts / Deliverables / Payments restructuring

- **Contracts**: brand's view simplified to Creator / Contract / Reviewed / Accept; the
  accept flow moves the deal to `in_production` and surfaces a clean error instead of
  corrupting deal state when a contract is stuck in `pending_review`.
- **Deliverables**: production-status control (advance to in-progress/editing/submitted)
  moved from the brand to the creator — enforced in the API, not just the UI, so a brand
  can't set it via a raw request either; the brand keeps only approve / reject / request
  revision. Deliverables can now optionally reference the contract they were scoped under.
- **Payments**: simplified from a three-way pending/paid/overdue selector to a binary
  paid / not-paid state; invoices can attach a specific deliverable.
- Contract-risk and negotiation-outcome analytics moved to creator-only (removed from the
  brand's analytics view, since negotiation is off-platform from the brand's side now).

### Backend concurrency fix

Diagnosed and fixed a systemic issue: every Supabase call across ~14 files (67+ call
sites) was declared inside `async def` but was actually synchronous — each one froze
FastAPI's single-threaded event loop for the full round-trip, so concurrent requests
queued instead of overlapping. A single page load firing 3+ API calls could take 5–10
seconds. Wrapped every blocking call in `asyncio.to_thread()`; verified with a
concurrent-burst test that requests genuinely overlap afterward.

### Fresh demo data

Wiped all demo/test accounts (preserving the one real personal account found mixed in
with the test data) and rebuilt from scratch:

- **3 real-brand demo accounts**: Mamaearth, boAt, Nykaa
- **5 creator accounts** across beauty/fitness/fashion/tech/travel niches, one linked to
  two brands to demonstrate the multi-brand feature
- **13 deals** spanning every status (lead → negotiating → contracted → in_production →
  completed / cancelled)
- **6 contracts** (3 scanned through the real Gemini clause-scan pipeline, 3 simple)
- **6 deliverables** across every production/review stage
- **6 payments/invoices**, mixed paid and unpaid (including one overdue)
- **9 negotiation sessions** with realistic forecasts, seeded AI chat history, and
  growth-snapshot history per creator
- Login pages updated to list every demo account as a ready-to-click quick-login button

Found and fixed two real bugs in the seed script along the way: a Supabase client helper
that claimed to return a fresh client per call but didn't, silently poisoning every
signup after the first; and two service calls still passing an argument an earlier
API change had removed.

### Security remediation

- Confirmed `backend/.env` (Supabase service role key, Gemini API key, Resend key) was
  committed to git history, reachable from three remotes across two GitHub accounts.
- Scrubbed the file from history on the two repos the user owns, using `git filter-repo`,
  with a full pre-rewrite backup bundle and independent post-push verification via fresh
  clones. A third remote (owned by a different account) was deliberately left untouched.
- **Rotating the actual key values is still the user's own action item** — it requires
  dashboard access to Supabase / Google AI Studio / Resend that this session doesn't have.

### Deployment prep

Wrote a step-by-step Vercel (frontend) + Render (backend) deployment guide tailored to
this exact project — `main.py` already reads an optional `FRONTEND_URL` env var for CORS,
so no code change is needed there; Render needs its start command overridden to bind
`$PORT` instead of the hardcoded `8000` in `main.py`'s `main()`. Not yet deployed.

---

## Current status

- Backend: 72 tests passing (1 skipped), typecheck/lint clean.
- Frontend: `tsc --noEmit` clean, lint clean.
- Demo data: seeded and verified end-to-end via direct API calls for both a brand and a
  creator account (deals, contracts, payments, forecast, growth history, AI chat, messages).
- Outstanding: rotate the leaked API keys (user action), then deploy per the Vercel/Render guide.
