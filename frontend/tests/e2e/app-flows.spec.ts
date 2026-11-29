import { test, expect, type Page } from "@playwright/test";

/**
 * End-to-end flows for both roles, run against a real backend in demo mode (in-memory data).
 *
 *   cd backend && SUPABASE_URL=http://dummy.invalid SUPABASE_SERVICE_ROLE_KEY=dummy \
 *     SUPABASE_ANON_KEY=dummy uv run uvicorn main:app --port 8000
 *   cd frontend && npm run build && npx next start -p 3100
 *   E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test
 *
 * Every test fails on an uncaught page error, a console error, or an API error response
 * (>= 400) that the test did not explicitly expect.
 */
const WEB = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const API = process.env.E2E_API_URL ?? "http://127.0.0.1:8000";
const RUN = Date.now().toString(36);

test.describe.configure({ mode: "serial" });

function watchForProblems(page: Page, allowedErrors: RegExp[] = []) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("console", (m) => {
    // The browser also logs every failed request; those are judged by status below.
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      problems.push(`console error: ${m.text()}`);
  });
  page.on("response", (r) => {
    if (!r.url().startsWith(API)) return;
    const what = `${r.status()} ${r.request().method()} ${r.url().slice(API.length)}`;
    if (r.status() >= 400 && !allowedErrors.some((re) => re.test(what)))
      problems.push(`API error: ${what}`);
  });
  return problems;
}

async function loginWithDemo(page: Page, role: "brand" | "creator", demoLabel: string) {
  await page.goto(`${WEB}/${role}/login`);
  await page.getByRole("button", { name: demoLabel }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // creators land in their primary workspace, addressed by its short slug
  await page.waitForURL(role === "brand" ? `${WEB}/brand` : /\/dashboard\/ws-[0-9a-f]{8}$/);
}

async function expectSettled(page: Page) {
  // Pages render "Loading…" until their data arrives; it must go away, and no load error may show.
  await expect(page.getByText("Loading…")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(/Couldn't load/)).toHaveCount(0);
}

async function visit(page: Page, path: string) {
  await page.goto(WEB + path);
  await expectSettled(page);
}

test("landing page links to both roles", async ({ page }) => {
  const problems = watchForProblems(page);
  await visit(page, "/");
  await expect(page.locator('a[href="/brand/login"]').first()).toBeVisible({ visible: false });
  await expect(page.locator('a[href="/creator/signup"]').first()).toBeAttached();
  expect(problems).toEqual([]);
});

test("brand: every page loads and every main action works", async ({ page }) => {
  test.setTimeout(180_000); // the contract upload waits for the AI clause scan
  // the e2e backend has no AI key: the brand AI buttons must answer 503 and say so politely
  const problems = watchForProblems(page, [/^503 POST \/brand-ai\//]);
  await loginWithDemo(page, "brand", "1. Mamaearth");
  await expectSettled(page);
  // Home (formerly Analytics) shows KPIs and the pipeline
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Active deals" })).toBeVisible();
  // Revenue by month: 6-month totals by status, plus a table of the same numbers for screen readers
  await expect(page.getByText("Invoiced · 6 months")).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Invoices by month and payment status" }),
  ).toBeAttached();
  await expect(
    page.getByRole("table", { name: "Invoices by month and payment status" }).getByRole("row"),
  ).toHaveCount(7);

  // Deals: create a deal — it opens on its deal page (the hub)
  await visit(page, "/deals");
  await page.getByRole("button", { name: "New deal" }).click();
  await page.locator('select[name="creator_id"]').selectOption({ index: 1 });
  await page.locator('input[name="campaign_name"]').fill(`E2E Campaign ${RUN}`);
  await page.locator('input[name="contact_email"]').fill("e2e@example.com");
  await page.locator('input[name="value_inr"]').fill("50000");
  await page.getByRole("button", { name: "Create deal" }).click();
  await page.waitForURL(/\/deals\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: `E2E Campaign ${RUN}` })).toBeVisible();

  // Deal page → Brief (first tab): AI drafting reports the outage; a written brief saves and goes to chat
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /temporarily unavailable/ }),
  ).toBeVisible();
  await page.getByLabel("Campaign brief").fill(`Brief for ${RUN}: two reels and a story.`);
  await page.getByRole("button", { name: "Save brief" }).click();
  await expect(page.getByText("Brief saved.")).toBeVisible();
  await page.getByRole("button", { name: /^Send to / }).click();
  await expect(page.getByText(/Saved and sent to .* in Chat\./)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Campaign brief")).toHaveValue(
    `Brief for ${RUN}: two reels and a story.`,
  );

  // Deal page → Contract: upload the sample PDF, accept it
  await page.getByRole("button", { name: "Contract", exact: true }).click();
  const pdf = await (await page.request.get(`${API}/contracts/sample-contract-pdf`)).body();
  await page
    .locator('input[name="file"]')
    .setInputFiles({ name: "contract.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  // the upload runs the AI clause scan before it answers
  await expect(page.getByRole("link", { name: "Review clauses" })).toHaveCount(1, {
    timeout: 60_000,
  });
  await page.getByRole("combobox", { name: "Contract status" }).selectOption("signed");
  await expect(page.getByRole("combobox", { name: "Deal stage" })).toHaveValue("in_production");
  await expect(page.getByText(/^Couldn't/)).toHaveCount(0);

  // Deal page → Deliverables: add one, approve it
  await page.getByRole("button", { name: /^Deliverables/ }).click();
  await page.locator('input[name="title"]').fill(`E2E Deliverable ${RUN}`);
  await page.locator('input[name="description"]').fill("Reel + 2 stories");
  await page.getByRole("button", { name: "Add deliverable" }).click();
  await expect(page.getByText(`E2E Deliverable ${RUN}`)).toBeVisible();
  await page
    .getByRole("combobox", { name: `Status of E2E Deliverable ${RUN}` })
    .selectOption("approved");

  // Deal page → Payments: raise an invoice, mark it paid
  await page.getByRole("button", { name: /^Payments/ }).click();
  await page.locator('input[name="amount_inr"]').fill("12345");
  await page.locator('input[name="due_date"]').fill("2026-12-31");
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(page.getByText(/12,345/).first()).toBeVisible();
  await page
    .getByRole("combobox", { name: /^Status of INV-/ })
    .first()
    .selectOption("paid");
  await expect(page.getByText(/^Couldn't/)).toHaveCount(0);

  // Clause review (red-flag scan) for the uploaded contract
  await page.getByRole("button", { name: "Contract", exact: true }).click();
  await page.getByRole("link", { name: "Review clauses" }).click();
  await page.waitForURL(/\/clauses$/);
  await expectSettled(page);
  // every clause is listed, red and green (the sample has perpetual rights + unlimited revisions)
  await expect(page.getByText(/Clauses \(\d+\): 2 red · \d+ green/)).toBeVisible();
  await expect(page.getByText("GREEN FLAG").first()).toBeVisible();
  await page.getByRole("button", { name: /Clean Contract View/ }).click();
  await expect(page.getByText(/USAGE RIGHTS/).first()).toBeVisible();
  await page.getByRole("button", { name: /Clause Review/ }).click();

  // The section pages list what the deal page created, linking back to the deal
  for (const path of ["/contracts", "/deliverables", "/payments"]) {
    await visit(page, path);
    await expect(page.getByRole("link", { name: `E2E Campaign ${RUN}` }).first()).toBeVisible();
  }

  // Creators: AI matching reports the outage politely; invite code + onboard a creator
  await visit(page, "/creators");
  await page.getByLabel("Campaign idea").fill("Winter skincare launch with reels for 18-25s");
  await page.getByRole("button", { name: "Find matches" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /temporarily unavailable/ }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invite code" })).toBeVisible();
  await page.getByRole("button", { name: "Onboard creator" }).click();
  await page.locator('input[name="display_name"]').fill(`E2E Creator ${RUN}`);
  await page.locator('input[name="instagram_handle"]').fill(`@e2e_${RUN}`);
  await page.locator('input[name="niche"]').fill("beauty");
  await page.locator('select[name="follower_tier"]').selectOption("micro");
  await page.locator("dialog").getByRole("button", { name: "Onboard creator" }).click();
  await expect(page.getByRole("link", { name: `E2E Creator ${RUN}` })).toBeVisible();
  await page.getByRole("link", { name: `E2E Creator ${RUN}` }).click();
  await expect(page.getByRole("heading", { name: `E2E Creator ${RUN}` })).toBeVisible();

  // Chat: send a message
  await visit(page, "/chat");
  await page.getByRole("button", { name: "Ananya Sharma" }).click();
  await page.getByPlaceholder("Message Ananya Sharma…").fill(`Hello from E2E ${RUN}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`Hello from E2E ${RUN}`)).toBeVisible();
  // the brief sent from the deal page arrived in the same thread
  await expect(page.getByText(new RegExp(`Brief for ${RUN}`))).toBeVisible();
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(page.getByText(/temporarily unavailable/)).toBeVisible();

  // Settings: brand profile, AI knowledge and account
  await visit(page, "/settings");
  await page.getByLabel("Industry").fill(`Beauty ${RUN}`);
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Brand profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Industry")).toHaveValue(`Beauty ${RUN}`);
  await page.getByRole("link", { name: "AI knowledge" }).click();
  await expect(page.getByLabel("Brand voice")).toBeEditable();
  await page.getByLabel("Brand voice").fill(`Warm and expert ${RUN}`);
  await page.getByRole("button", { name: "Save AI knowledge" }).click();
  await expect(page.getByText(/now use this/)).toBeVisible();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invite code" })).toBeVisible();

  // Activity log: add a manual note; its text is shown in the list (also after a reload)
  await visit(page, "/activity");
  await page.getByPlaceholder(/Call with the creator/).fill(`E2E note ${RUN}`);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText(`E2E note ${RUN}`)).toBeVisible();
  await visit(page, "/activity");
  await expect(page.getByText(`E2E note ${RUN}`)).toBeVisible();

  // ⌘K finds the new deal; the old Analytics URL lands on Home
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("textbox", { name: "Search" }).fill(`E2E Campaign ${RUN}`);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/deals\//);
  await page.goto(`${WEB}/analytics`);
  await page.waitForURL(`${WEB}/brand`);

  // Sign out from the account menu
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(`${WEB}/brand/login`);

  expect(problems).toEqual([]);
});

test("creator ↔ brand: connect with the brand's invite code, then chat both ways", async ({
  page,
}) => {
  const problems = watchForProblems(page);
  const boat = await (
    await page.request.post(`${API}/auth/brand/login`, {
      data: { email: "demo.brand2@creatoros.dev", password: "DemoPass123!" },
    })
  ).json();

  // the creator enters boAt's invite code in Settings → Brands
  await loginWithDemo(page, "creator", "1. Ananya Sharma (Mamaearth, Nykaa)");
  const base = new URL(page.url()).pathname;
  await visit(page, `${base}/settings/brands`);
  await page.getByLabel("Invite code").fill(boat.brand_id);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText(/Connected to boAt/)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "boAt" })).toBeVisible();
  // …keeps today's platform analytics current (no Instagram API yet)…
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Platform analytics" })
    .click();
  await page.getByLabel("Instagram followers").fill("71000");
  await page.getByLabel("Instagram engagement rate").fill("5.4");
  await page.getByLabel("YouTube followers").fill("9000");
  await page.getByRole("button", { name: "Update analytics for today" }).click();
  await expect(page.getByText(/Updated for .*brands and AI creator matching/)).toBeVisible();
  // …which shows on Home
  await visit(page, base);
  await expect(page.getByRole("heading", { name: "Audience" })).toBeVisible();
  await expect(page.getByText("80,000")).toBeVisible();

  // …and messages boAt from the workspace
  await page.getByRole("link", { name: "Messages" }).click();
  await expectSettled(page);
  await page.getByRole("button", { name: "boAt" }).click();
  await page.getByPlaceholder("Message boAt…").fill(`Hi boAt ${RUN}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`Hi boAt ${RUN}`)).toBeVisible();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(`${WEB}/creator/login`);

  // boAt now has Ananya as a creator, sees the message and replies
  await loginWithDemo(page, "brand", "2. boAt");
  // the roster shows where Ananya's numbers came from and how fresh they are
  await visit(page, "/creators");
  const row = page.getByRole("row").filter({ hasText: "Ananya Sharma" });
  await expect(row).toContainText("80,000"); // follower total across platforms
  await expect(row).toContainText("Self-reported · today");
  await row.getByRole("link", { name: "Ananya Sharma" }).click();
  const analytics = page.getByRole("list", { name: "Platform analytics" });
  await expect(analytics).toContainText("Instagram");
  await expect(analytics).toContainText("71,000");
  await visit(page, "/chat");
  await page.getByRole("button", { name: /Ananya Sharma/ }).click();
  await expect(page.getByText(`Hi boAt ${RUN}`)).toBeVisible();
  await page.getByPlaceholder("Message Ananya Sharma…").fill(`Hello Ananya ${RUN}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`Hello Ananya ${RUN}`)).toBeVisible();

  expect(problems).toEqual([]);
});

test("creator: workspace home, add-content wizard, pipeline board and navigation", async ({
  page,
}) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "1. Ananya Sharma (Mamaearth, Nykaa)");
  const base = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expectSettled(page);
  const totalCard = page.getByRole("region", { name: "Total Content" });
  const totalBefore = Number(await totalCard.locator("strong").innerText());

  // Add content through the 5-step wizard (Next is blocked until required fields are filled)
  const title = `Morning routine ${RUN}`;
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const wizard = page.getByRole("dialog", { name: "Add New Content Idea" });
  await wizard.getByRole("button", { name: /Reel/ }).click();
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.getByRole("button", { name: "Next" })).toBeDisabled();
  await wizard.getByPlaceholder("Enter content title...").fill(title);
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.getByRole("button", { name: "Next" })).toBeDisabled();
  await wizard.getByPlaceholder("e.g., Education, Entertainment...").fill("Lifestyle");
  await wizard.getByPlaceholder("Engaging opening line...").fill("I tried 5am for 30 days");
  await wizard.getByRole("button", { name: "Instagram" }).click();
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.locator('input[type="date"]').fill("2026-12-01");
  await wizard.getByLabel("Assign To").selectOption({ index: 1 });
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.getByText("Review Content Details")).toBeVisible();
  await expect(wizard.getByText("Instagram")).toBeVisible();
  await wizard.getByRole("button", { name: "Save Content" }).click();
  await expect(wizard).toBeHidden();

  // Home reflects it: recent list and the Total Content KPI
  await expect(page.getByText(title)).toBeVisible();
  await expect(totalCard.locator("strong")).toHaveText(String(totalBefore + 1));

  // ⌘K palette finds the item; its quick action opens the wizard on the pipeline
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Search" });
  await palette.getByRole("textbox", { name: "Search" }).fill(RUN);
  await expect(palette.getByRole("option", { name: new RegExp(title) })).toBeVisible();
  await palette.getByRole("textbox", { name: "Search" }).fill("");
  await palette.getByRole("button", { name: /Create New Content/ }).click();
  await page.waitForURL(`${WEB}${base}/kanban`);
  await expect(page.getByRole("dialog", { name: "Add New Content Idea" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Pipeline: drag the card from Idea to Scripted, then use the keyboard-friendly "Move to" menu
  const card = page.locator("article", { hasText: title });
  const column = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(column("Idea").locator("article", { hasText: title })).toBeVisible();
  await card.dragTo(column("Scripted").locator("header")); // the header is always on screen
  await expect(column("Scripted").locator("article", { hasText: title })).toBeVisible();
  await card.getByRole("combobox").selectOption("published");
  await expect(column("Published").locator("article", { hasText: title })).toBeVisible();
  await page.reload();
  await expect(column("Published").locator("article", { hasText: title })).toBeVisible(); // saved

  // Filters: search narrows the board
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("textbox", { name: "Search content" }).fill(`no-such-title-${RUN}`);
  await expect(page.locator("article", { hasText: title })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(card).toBeVisible();

  // Sidebar navigation, id → slug normalisation, a workspace we can't open
  await page.getByRole("link", { name: "Home" }).first().click();
  await page.waitForURL(`${WEB}${base}`);
  const workspaceId = await page.evaluate(async (api) => {
    const token = JSON.parse(localStorage.getItem("creatoros_session") ?? "{}").access_token;
    const r = await fetch(`${api}/workspaces`, { headers: { Authorization: `Bearer ${token}` } });
    return (await r.json())[0].id as string;
  }, API);
  await page.goto(`${WEB}/dashboard/${workspaceId}`);
  await page.waitForURL(`${WEB}${base}`);
  await page.goto(`${WEB}/dashboard/ws-00000000`);
  await expect(page.getByText(/doesn't exist or you don't have access/)).toBeVisible();

  // The brand app is not for creators
  await page.goto(`${WEB}/chat`);
  await page.waitForURL(/\/dashboard\/ws-/);

  // Sign out from the user menu
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(`${WEB}/creator/login`);

  expect(problems).toEqual([]);
});

test("creator: item editor, scripts with auto-save, AI pages and AI knowledge", async ({
  page,
}) => {
  // The e2e backend has no Gemini key: AI calls answer 503 and the UI must say so and stay usable.
  const problems = watchForProblems(page, [
    /^503 POST \/workspaces\/[^/]+\/ai\/(generate|suggestions\/refresh)$/,
  ]);
  await loginWithDemo(page, "creator", "2. Rohan Mehta (Mamaearth)");
  const base = new URL(page.url()).pathname;
  const title = `Script me ${RUN}`;

  // Wizard: an AI button reports the outage inline; the idea still saves
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const wizard = page.getByRole("dialog", { name: "Add New Content Idea" });
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("button", { name: "Generate Title" }).click();
  await expect(
    wizard.getByRole("alert").filter({ hasText: /temporarily unavailable/ }),
  ).toBeVisible();
  await wizard.getByPlaceholder("Enter content title...").fill(title);
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByPlaceholder("e.g., Education, Entertainment...").fill("Edu");
  await wizard.getByPlaceholder("Engaging opening line...").fill("Hook line");
  for (let i = 0; i < 2; i++) await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("button", { name: "Save Content" }).click();
  await expect(wizard).toBeHidden();

  // Board: open the card, edit it, jump to its script
  await page.getByRole("link", { name: "Content", exact: true }).click();
  await page.getByRole("button", { name: title }).click();
  const editor = page.getByRole("dialog", { name: "Edit content" });
  await editor.getByLabel("Content Pillar").fill("Education");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toBeHidden();
  await expect(page.locator("article", { hasText: title })).toContainText("Education");
  await page.getByRole("button", { name: title }).click();
  await page.getByRole("link", { name: "Open script" }).click();
  await page.waitForURL(`${WEB}${base}/scripts`);

  // Scripts: auto-save, survives a reload, moves the idea to Scripted
  const script = page.getByRole("textbox", { name: "Script" });
  await script.fill(`Intro for ${RUN}`);
  await expect(page.getByRole("status")).toHaveText(/Saved/);
  await page.getByRole("button", { name: "Generate outline" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /temporarily unavailable/ }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await expect(script).toHaveValue(`Intro for ${RUN}`);
  await expect(page.getByRole("button", { name: new RegExp(title) })).toContainText("Scripted");

  // AI Assistant: empty state, generating reports the outage
  await page.getByRole("link", { name: "AI Assistant", exact: true }).click();
  await expect(page.getByText(/No suggestions yet|All suggestions dismissed/)).toBeVisible();
  await page.getByRole("button", { name: "Generate New Suggestions" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /temporarily unavailable/ }),
  ).toBeVisible();

  // Settings › AI knowledge persists
  await page.getByRole("link", { name: "Configure Knowledge" }).click();
  await page.waitForURL(`${WEB}${base}/settings/ai-knowledge`);
  await page.getByLabel("Brand").fill(`Budget travel ${RUN}`);
  await page.getByRole("button", { name: "Save knowledge" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Brand")).toHaveValue(`Budget travel ${RUN}`);

  expect(problems).toEqual([]);
});

test("sign-in shows a skeleton while the request is in flight", async ({ page }) => {
  const problems = watchForProblems(page);
  // Hold the login response for a moment so the in-flight state can be seen
  await page.route(`${API}/auth/creator/login`, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(`${WEB}/creator/login`);
  await page.getByRole("button", { name: "3. Zara Khan (Nykaa)" }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Signing you in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeHidden();
  await page.waitForURL(/\/dashboard\/ws-[0-9a-f]{8}$/);
  expect(problems).toEqual([]);
});

test("creator: calendar scheduling and approvals", async ({ page }) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "3. Zara Khan (Nykaa)");
  const base = new URL(page.url()).pathname;
  const title = `Calendar ${RUN}`;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const todayLabel = now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Calendar: month view, click today's cell → wizard with today's due date
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await page.waitForURL(`${WEB}${base}/schedule`);
  await page.getByRole("button", { name: "Month" }).click();
  await page.getByRole("button", { name: `Add content for ${todayLabel}` }).click();
  const wizard = page.getByRole("dialog", { name: "Add New Content Idea" });
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByPlaceholder("Enter content title...").fill(title);
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByPlaceholder("e.g., Education, Entertainment...").fill("Beauty");
  await wizard.getByPlaceholder("Engaging opening line...").fill("Hook");
  await wizard.getByRole("button", { name: "YouTube" }).click();
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.locator('input[type="date"]')).toHaveValue(todayIso);
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("button", { name: "Save Content" }).click();
  await expect(wizard).toBeHidden();
  const dueChip = page.getByRole("button", { name: `Due · ${title}` });
  await expect(dueChip).toBeVisible();
  // Items with only a due date are listed under the calendar too
  const feed = page.getByRole("region", { name: "Feed" });
  await expect(feed.locator("li", { hasText: title })).toContainText("Due");

  // Period navigation reads "Next month"; "This month" appears once you leave it
  const monthTitle = now.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  await expect(page.getByRole("button", { name: "This month" })).toHaveCount(0);
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByText(monthTitle, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "This month" }).click();
  await expect(page.getByText(monthTitle, { exact: true })).toBeVisible();

  // A typo year (2006 for 2026) cannot be saved
  await dueChip.click();
  const editor = page.getByRole("dialog", { name: "Edit content" });
  await editor.getByLabel("Due Date").fill("2006-12-05");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText(/Check the dates/)).toBeVisible();
  await editor.getByLabel("Due Date").fill(todayIso);

  // Schedule it from the chip's editor; it shows in the feed as Scheduled
  await editor.getByLabel("Scheduled for").fill(`${todayIso}T18:30`);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toBeHidden();
  await expect(feed.locator("li", { hasText: title })).toContainText("Scheduled");

  // "Schedule Post" needs a go-live time and lands on the calendar as Scheduled
  const postTitle = `Post ${RUN}`;
  await page.getByRole("button", { name: "Schedule Post" }).click();
  const scheduler = page.getByRole("dialog", { name: "Schedule Post" });
  await scheduler.getByRole("button", { name: "Next" }).click();
  await scheduler.getByPlaceholder("Enter content title...").fill(postTitle);
  await scheduler.getByRole("button", { name: "Next" }).click();
  await scheduler.getByPlaceholder("e.g., Education, Entertainment...").fill("Beauty");
  await scheduler.getByPlaceholder("Engaging opening line...").fill("Hook");
  await scheduler.getByRole("button", { name: "Next" }).click();
  await expect(scheduler.getByRole("button", { name: "Next" })).toBeDisabled();
  await scheduler.getByLabel("Go Live").fill(`${todayIso}T20:00`);
  await scheduler.getByRole("button", { name: "Next" }).click();
  await scheduler.getByRole("button", { name: "Save Content" }).click();
  await expect(scheduler).toBeHidden();
  await expect(page.getByRole("button", { name: postTitle, exact: true })).toBeVisible();
  await expect(feed.locator("li", { hasText: postTitle })).toContainText("Scheduled");

  // Request approval, reject with a reason, request again, approve → Published
  await dueChip.click();
  await editor.getByRole("button", { name: "Request approval" }).click();
  await expect(editor.getByText(/Sent for approval/)).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Approvals", exact: true }).click();
  await page.getByRole("button", { name: `Reject ${title}` }).click();
  const rejectDialog = page.getByRole("dialog", { name: "Reject publish" });
  await expect(rejectDialog.getByRole("button", { name: "Reject" })).toBeDisabled();
  await rejectDialog.locator("textarea").fill("Fix the thumbnail");
  await rejectDialog.getByRole("button", { name: "Reject" }).click();
  const decisions = page.getByRole("region", { name: "Recent decisions" });
  await expect(decisions.locator("li", { hasText: title })).toContainText("Fix the thumbnail");
  await expect(page.getByText("Nothing waiting")).toBeVisible();

  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await page.getByRole("button", { name: `Due · ${title}` }).click();
  await editor.getByRole("button", { name: "Request approval" }).click();
  await expect(editor.getByText(/Sent for approval/)).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Approvals", exact: true }).click();
  await page.getByRole("button", { name: `Approve ${title}` }).click();
  await expect(decisions.locator("li", { hasText: title }).first()).toContainText("Approved");

  await page.getByRole("link", { name: "Content", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Published", exact: true })
      .locator("article", { hasText: title }),
  ).toBeVisible();

  expect(problems).toEqual([]);
});

test("creator: brand CRM deals, linked content and deal association", async ({ page }) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "1. Ananya Sharma (Mamaearth, Nykaa)");
  const company = `Lakme ${RUN}`;

  await page.getByRole("link", { name: "Brand CRM", exact: true }).click();
  // brand deals made on Creator OS show as read-only rows, counted in the KPIs
  await expect(page.getByRole("row").filter({ hasText: "via Creator OS" }).first()).toBeVisible();
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "via Creator OS" })
      .first()
      .getByText("Managed by the brand"),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Total Deals" })).not.toContainText(
    /^\s*Total Deals\s*0\s*$/,
  );

  // New Deal wizard (4 steps) with a linked content item
  await page.getByRole("button", { name: "New Deal" }).click();
  const wizard = page.getByRole("dialog", { name: "Create New Deal" });
  await wizard.getByPlaceholder("Enter company name").fill(company);
  await wizard.getByPlaceholder("e.g., Jane Doe").fill("Priya");
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByLabel("Deal Size").fill("25000");
  await wizard.getByLabel("Status").selectOption("negotiating");
  await wizard.getByLabel("Priority").selectOption("high");
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByPlaceholder("Add a tag").fill("reel");
  await wizard.getByRole("button", { name: "Add", exact: true }).click();
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByLabel("Create a content item for this deal").check();
  await wizard.getByPlaceholder("Engaging opening line...").fill("You won't believe this shade");
  await wizard.getByRole("button", { name: "Finish & Save Deal" }).click();
  await expect(wizard).toBeHidden();
  const row = page.locator("tbody tr", { hasText: company });
  await expect(row).toContainText("Negotiating");
  await expect(row).toContainText("25,000");

  // Filters and sorting
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("group", { name: "Status" }).getByRole("button", { name: "Paid" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Clear All" }).click();
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Sort by Value" }).click();

  // Edit → Paid
  await page.getByRole("button", { name: `Edit ${company}` }).click();
  const edit = page.getByRole("dialog", { name: "Edit Deal" });
  await edit.getByRole("button", { name: "Next" }).click();
  await edit.getByLabel("Status").selectOption("paid");
  for (let i = 0; i < 2; i++) await edit.getByRole("button", { name: "Next" }).click();
  await edit.getByRole("button", { name: "Save Deal" }).click();
  await expect(row).toContainText("Paid");

  // The linked content item is on the board; new content can be associated with the deal
  await page.getByRole("link", { name: "Content", exact: true }).click();
  await expect(
    page.locator("article", { hasText: `${company} — sponsored content` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add Content" }).click();
  const add = page.getByRole("dialog", { name: "Add New Content Idea" });
  await add.getByRole("button", { name: "Next" }).click();
  await add.getByPlaceholder("Enter content title...").fill(`Deal follow-up ${RUN}`);
  await add.getByRole("button", { name: "Next" }).click();
  await add.getByPlaceholder("e.g., Education, Entertainment...").fill("Beauty");
  await add.getByPlaceholder("Engaging opening line...").fill("Hook");
  await add.getByRole("button", { name: "Next" }).click();
  await add.getByPlaceholder("Search for a deal (company - contact)...").fill(RUN);
  await add.getByLabel("Deal", { exact: true }).selectOption({ label: `${company} - Priya` });
  await add.getByRole("button", { name: "Next" }).click();
  await expect(add.locator("dd", { hasText: company })).toBeVisible();
  await add.getByRole("button", { name: "Save Content" }).click();
  await expect(add).toBeHidden();

  // Delete the deal (linked content stays)
  await page.getByRole("link", { name: "Brand CRM", exact: true }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Delete ${company}` }).click();
  await expect(row).toHaveCount(0);

  expect(problems).toEqual([]);
});

test("creator: contracts with the red-flag clause review in the workspace", async ({ page }) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "1. Ananya Sharma (Mamaearth, Nykaa)");
  const base = new URL(page.url()).pathname;
  await page.getByRole("link", { name: "Contracts", exact: true }).click();
  await page.waitForURL(`${WEB}${base}/contracts`);
  await expectSettled(page);
  await page.getByRole("link", { name: "Review & answer" }).first().click();
  await page.waitForURL(new RegExp(`${base}/contracts/[0-9a-f-]{36}$`));
  await expectSettled(page);
  await page.getByRole("button", { name: /Clean Contract View/ }).click();
  await page.getByRole("button", { name: /Clause Review/ }).click();
  await expect(page.getByRole("link", { name: "Contracts", exact: true })).toHaveAttribute(
    "class",
    /on/,
  );
  await page.getByRole("link", { name: /Back to contracts/ }).click();
  await page.waitForURL(`${WEB}${base}/contracts`);
  expect(problems).toEqual([]);
});

test("contract: brand uploads from Contracts, creator asks for changes then accepts", async ({
  browser,
}) => {
  test.setTimeout(120_000); // the upload waits for the clause scan
  const brandPage = await (await browser.newContext()).newPage();
  const brandProblems = watchForProblems(brandPage);
  await loginWithDemo(brandPage, "brand", "1. Mamaearth");
  await brandPage.goto(`${WEB}/contracts`);
  await expectSettled(brandPage);
  const upload = brandPage.getByRole("region", { name: "Upload a contract" });
  await upload
    .getByRole("combobox")
    .selectOption({ label: "Protein-Infused Face Wash · Rohan Mehta" });
  const pdf = await (await brandPage.request.get(`${API}/contracts/sample-contract-pdf`)).body();
  // a macOS-style name with an en dash used to fail in storage
  await upload.locator('input[name="file"]').setInputFiles({
    name: `Agreement \u2013 ${RUN}.pdf`,
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await upload.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(upload.getByText(/Uploaded and scanned/)).toBeVisible({ timeout: 60_000 });

  const creatorPage = await (await browser.newContext()).newPage();
  const creatorProblems = watchForProblems(creatorPage);
  await loginWithDemo(creatorPage, "creator", "2. Rohan Mehta (Mamaearth)");
  const base = new URL(creatorPage.url()).pathname;
  await creatorPage.goto(`${WEB}${base}/contracts`);
  await expectSettled(creatorPage);
  await creatorPage
    .locator("li", { hasText: "Red flags: your answer needed" })
    .first()
    .getByRole("link", { name: "Review & answer" })
    .click();
  const answer = creatorPage.getByRole("region", { name: "Your answer" });
  await expect(answer.getByRole("button", { name: "Accept anyway" })).toBeVisible();
  await answer.getByRole("button", { name: "Request changes" }).click();
  await expect(answer.getByRole("button", { name: "Send to brand" })).toBeDisabled();
  await answer
    .getByLabel("What should change?")
    .fill("Remove perpetual usage rights; two revision rounds.");
  await answer.getByRole("button", { name: "Send to brand" }).click();
  await expect(answer.getByText(/The brand got your note in Chat/)).toBeVisible();
  await expect(answer.getByText(/You asked for changes/)).toBeVisible();
  await answer.getByRole("button", { name: "Accept contract" }).click();
  await expect(answer.getByText(/Contract accepted/)).toBeVisible();

  await brandPage.reload();
  await expectSettled(brandPage);
  // the "Creator response" column (4th) of the new contract reads Accepted
  const row = brandPage
    .locator("tr", { hasText: "Protein-Infused Face Wash" })
    .filter({ has: brandPage.locator("td:nth-child(4)", { hasText: /^Accepted$/ }) });
  await expect(row.first()).toBeVisible();
  expect(brandProblems).toEqual([]);
  expect(creatorProblems).toEqual([]);
});

test("contract: an image that can't be read says so and offers a rescan", async ({ page }) => {
  // demo mode has no Gemini key, so OCR is off: the image is stored but not scanned
  const problems = watchForProblems(page, [/422 POST \/contracts\/[0-9a-f-]+\/rescan/]);
  await loginWithDemo(page, "brand", "1. Mamaearth");
  await page.goto(`${WEB}/contracts`);
  await expectSettled(page);
  const upload = page.getByRole("region", { name: "Upload a contract" });
  await upload
    .getByRole("combobox")
    .selectOption({ label: "Protein-Infused Face Wash · Rohan Mehta" });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await upload
    .locator('input[name="file"]')
    .setInputFiles({ name: `Photo ${RUN}.png`, mimeType: "image/png", buffer: png });
  await upload.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(upload.getByText(/Uploaded and scanned/)).toBeVisible({ timeout: 60_000 });
  // newest contract for the deal: the one without clauses
  const row = page
    .locator("tr", { hasText: "Protein-Infused Face Wash" })
    .filter({ hasText: "Draft" })
    .first();
  await row.getByRole("link", { name: "Review clauses →" }).click();
  await page.waitForURL(/\/clauses$/);
  await expect(page.getByText("Not scanned yet")).toBeVisible();
  await page.getByRole("button", { name: "Scan again" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /isn't available to scan/ }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test("payments: the creator confirms an invoice was paid, then reports it wasn't", async ({
  page,
}) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "2. Rohan Mehta (Mamaearth)");
  await page.getByRole("link", { name: "Payments", exact: true }).click();
  await expectSettled(page);
  const invoice = page
    .getByRole("list", { name: "Invoices" })
    .locator("li", { hasText: "Protein-Infused Face Wash" })
    .first();
  await expect(invoice).toBeVisible();
  if (await invoice.getByRole("button", { name: "Mark as received" }).count()) {
    await invoice.getByRole("button", { name: "Mark as received" }).click();
    await expect(page.getByRole("status").filter({ hasText: /as paid/ })).toBeVisible();
  }
  await expect(invoice.getByText("Paid", { exact: true })).toBeVisible();

  await invoice.getByRole("button", { name: /Not received/ }).click();
  await invoice.getByLabel(/Tell the brand/).fill("Checked my account this morning.");
  await invoice.getByRole("button", { name: "I haven't received it" }).click();
  await expect(page.getByRole("status").filter({ hasText: /hasn't arrived/ })).toBeVisible();
  await expect(invoice.getByText(/^(Pending|Overdue)$/)).toBeVisible();
  await expect(invoice.getByRole("button", { name: "Mark as received" })).toBeVisible();

  // the brand got the note in Messages
  await page.getByRole("link", { name: "Messages" }).click();
  await expectSettled(page);
  await page.getByRole("button", { name: "Mamaearth" }).click();
  await expect(page.getByText(/haven't received the money yet/).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("deliverables: brand asks for a revision, creator delivers again, brand approves", async ({
  browser,
}) => {
  const title = "Instagram Reel — Face Wash Launch";
  const creator = await (await browser.newContext()).newPage();
  const creatorProblems = watchForProblems(creator);
  await loginWithDemo(creator, "creator", "2. Rohan Mehta (Mamaearth)");
  // the brand deal shows up in the creator's Brand CRM as a read-only row
  await creator.getByRole("link", { name: "Brand CRM", exact: true }).click();
  await expect(
    creator
      .getByRole("row")
      .filter({ hasText: "Protein-Infused Face Wash" })
      .filter({ hasText: "via Creator OS" }),
  ).toBeVisible();
  await creator.getByRole("link", { name: "Deliverables", exact: true }).click();
  await expectSettled(creator);
  const item = creator
    .getByRole("list", { name: "Deliverables" })
    .locator("li", { hasText: title });
  await expect(item.getByText("Waiting for the brand to approve")).toBeVisible();

  const brand = await (await browser.newContext()).newPage();
  const brandProblems = watchForProblems(brand);
  await loginWithDemo(brand, "brand", "1. Mamaearth");
  await brand.goto(`${WEB}/deliverables`);
  await expectSettled(brand);
  await brand.getByRole("button", { name: `Request a revision of ${title}` }).click();
  const row = brand.getByRole("row").filter({ hasText: title });
  await expect(row.getByText("Revision requested")).toBeVisible();

  await creator.reload();
  await expectSettled(creator);
  await item.getByRole("button", { name: "Deliver again" }).click();
  await expect(creator.getByRole("status").filter({ hasText: /marked delivered/ })).toBeVisible();

  await brand.reload();
  await expectSettled(brand);
  await brand.getByRole("button", { name: `Approve ${title}` }).click();
  await expect(row.getByText("Approved", { exact: true })).toBeVisible();

  await creator.reload();
  await expect(item.getByText("Approved by the brand")).toBeVisible();
  expect(creatorProblems).toEqual([]);
  expect(brandProblems).toEqual([]);
});

test("team: invite a script writer, permissions shape their workspace, owner sees the audit log", async ({
  browser,
}) => {
  const ownerPage = await (await browser.newContext()).newPage();
  const ownerProblems = watchForProblems(ownerPage);
  await loginWithDemo(ownerPage, "creator", "2. Rohan Mehta (Mamaearth)");
  const base = new URL(ownerPage.url()).pathname;

  // Owner invites the script writer (demo mode never emails: the link is shown to copy)
  await ownerPage.getByRole("link", { name: "Settings", exact: true }).click();
  await ownerPage.waitForURL(`${WEB}${base}/settings/profile`);
  await ownerPage.getByRole("link", { name: "Workspace", exact: true }).click();
  await ownerPage.waitForURL(`${WEB}${base}/settings/workspace`);
  await ownerPage.getByRole("tab", { name: "Members" }).click();
  await ownerPage.getByPlaceholder("colleague@company.com").fill("demo.creator5@creatoros.dev");
  await ownerPage.getByRole("combobox").first().selectOption("script_writer");
  await ownerPage.getByRole("button", { name: "Send invite" }).click();
  const link = await ownerPage.locator("code", { hasText: "/invite/" }).innerText();

  // The invitee signs in, opens the link and joins
  const writerPage = await (await browser.newContext()).newPage();
  const writerProblems = watchForProblems(writerPage);
  await writerPage.goto(link);
  await writerPage.getByRole("link", { name: "Sign in" }).click();
  await writerPage.getByRole("button", { name: "5. Ishita Rao (boAt)" }).click();
  await writerPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await writerPage.waitForURL(/\/invite\//); // the pending invite brings them back
  await expect(writerPage.getByRole("heading", { name: /Join / })).toBeVisible();
  await writerPage.getByRole("button", { name: "Accept invitation" }).click();
  await writerPage.waitForURL(`${WEB}${base}`);

  // The sidebar only shows what a script writer may open; the API refuses the rest
  const sidebar = writerPage.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("link", { name: "Scripts" })).toBeVisible();
  for (const hidden of ["Brand CRM", "AI Assistant", "Contracts"])
    await expect(sidebar.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  await writerPage.goto(`${WEB}${base}/crm`);
  await expect(writerPage.getByText("You don't have access to this page")).toBeVisible();

  // Owner: seats and audit log reflect it; then removes the member
  await ownerPage.getByRole("tab", { name: "Roles" }).click();
  await expect(ownerPage.getByText("1 of 2 used").first()).toBeVisible();
  await ownerPage.getByRole("tab", { name: "Audit log" }).click();
  await expect(ownerPage.getByRole("cell", { name: /Joined the workspace/ }).first()).toBeVisible();
  await ownerPage.getByRole("tab", { name: "Members" }).click();
  ownerPage.once("dialog", (d) => d.accept());
  await ownerPage.getByRole("button", { name: /Remove Ishita/ }).click();
  await expect(ownerPage.getByText(/was removed/)).toBeVisible();

  expect(ownerProblems).toEqual([]);
  expect(writerProblems).toEqual([]);
});

test("integrations: an API key lets an agent prepare a publish; webhooks can be added", async ({
  page,
  request,
}) => {
  // the agent's own calls are made with the API key below; the 401 after revoking is expected
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "4. Kabir Anand (boAt)");
  const base = new URL(page.url()).pathname;
  const slug = base.split("/")[2];

  // Owner creates a key (shown once)
  await page.goto(`${WEB}${base}/settings/api-keys`);
  await page.getByRole("button", { name: "New key" }).click();
  const dialog = page.getByRole("dialog", { name: "New API key" });
  await dialog.getByPlaceholder("Hermes agent").fill(`Agent ${RUN}`);
  await dialog.getByRole("checkbox", { name: /content:write/ }).check();
  await dialog.getByRole("checkbox", { name: /publish:write/ }).check();
  await dialog.getByRole("button", { name: "Create key" }).click();
  const key = (await dialog.locator("code", { hasText: "cos_" }).innerText()).trim();
  await dialog.getByRole("button", { name: "I've saved it" }).click();
  await expect(page.getByRole("list", { name: "API keys" })).toContainText(`Agent ${RUN}`);

  // The agent uses it against the API
  const auth = { Authorization: `Bearer ${key}` };
  const item = await request.post(`${API}/workspaces/${slug}/content`, {
    headers: auth,
    data: { title: `Agent idea ${RUN}`, pillar: "Tech", hook: "Hook" },
  });
  expect(item.status()).toBe(201);
  const asked = await request.post(`${API}/workspaces/${slug}/approvals`, {
    headers: auth,
    data: { content_item_id: (await item.json()).id },
  });
  expect((await asked.json()).source).toBe("agent");
  expect(
    (await request.get(`${API}/workspaces/${slug}/api-keys`, { headers: auth })).status(),
  ).toBe(403);

  // A person decides it in Approvals
  await page.getByRole("link", { name: "Approvals", exact: true }).click();
  await expect(page.getByRole("list", { name: "Waiting for approval" })).toContainText(
    `requested by Agent ${RUN}`,
  );

  // Revoke ends access immediately
  await page.goto(`${WEB}${base}/settings/api-keys`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Revoke" }).first().click();
  await expect(page.getByText("Revoked").first()).toBeVisible();
  expect((await request.get(`${API}/workspaces/${slug}/content`, { headers: auth })).status()).toBe(
    401,
  );

  // Webhooks: add an endpoint (secret shown once), then delete it
  await page.getByRole("link", { name: "Webhooks" }).click();
  await page.getByRole("button", { name: "Add endpoint" }).click();
  const hook = page.getByRole("dialog", { name: "Add a webhook endpoint" });
  await hook.getByPlaceholder(/your-n8n/).fill("https://example.com/creator-os-hook");
  await hook.getByRole("checkbox", { name: /publish\.rejected/ }).check();
  await hook.getByRole("button", { name: "Add endpoint" }).click();
  await expect(hook.locator("code", { hasText: "whsec_" })).toBeVisible();
  await hook.getByRole("button", { name: "Done" }).click();
  const endpoints = page.getByRole("list", { name: "Webhook endpoints" });
  await expect(endpoints).toContainText("https://example.com/creator-os-hook");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete https://example.com/creator-os-hook" }).click();
  await expect(endpoints).toHaveCount(0);

  expect(problems).toEqual([]);
});

test("notifications, profile, preferences and support", async ({ page, request }) => {
  const problems = watchForProblems(page);
  await loginWithDemo(page, "creator", "3. Zara Khan (Nykaa)");
  const base = new URL(page.url()).pathname;
  const slug = base.split("/")[2];
  const ownerToken = await page.evaluate(
    () => JSON.parse(localStorage.getItem("creatoros_session") ?? "{}").access_token,
  );

  // Someone joins → the owner's bell shows it
  const owner = { Authorization: `Bearer ${ownerToken}` };
  const invite = await request.post(`${API}/workspaces/${slug}/invites`, {
    headers: owner,
    data: { email: "demo.creator1@creatoros.dev", role: "brand_manager" },
  });
  const token = (await invite.json()).accept_path.split("/").pop();
  const member = await request.post(`${API}/auth/creator/login`, {
    data: { email: "demo.creator1@creatoros.dev", password: "DemoPass123!" },
  });
  const memberAuth = { Authorization: `Bearer ${(await member.json()).access_token}` };
  expect(
    (await request.post(`${API}/invites/${token}/accept`, { headers: memberAuth })).status(),
  ).toBe(200);

  await page.reload();
  const bell = page.getByRole("button", { name: /Notifications, \d+ unread/ });
  await expect(bell).toBeVisible();
  await bell.click();
  const popover = page.getByRole("dialog", { name: "Notifications" });
  await expect(popover).toContainText("joined");
  await popover.getByRole("link", { name: /View All Notifications/ }).click();
  await page.waitForURL(`${WEB}${base}/notifications`);
  await expect(page.getByRole("list", { name: "Notifications" })).toContainText("joined");
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible(); // no unread badge

  // Profile (everyone can open Settings › Profile)
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.waitForURL(`${WEB}${base}/settings/profile`);
  await page.getByPlaceholder("City, Country").fill(`Mumbai ${RUN}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder("City, Country")).toHaveValue(`Mumbai ${RUN}`);

  // Notification preferences
  await page.goto(`${WEB}${base}/settings/notifications`);
  // flip it from whatever an earlier run left, so Save always has a change to save
  const dnd = page.getByRole("switch", { name: /Do Not Disturb/ });
  await dnd.setChecked(!(await dnd.isChecked()));
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();

  // Support: create and close a ticket
  await page.getByRole("link", { name: "Support", exact: true }).click();
  await page.getByRole("button", { name: "New Ticket" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Create Support Ticket" });
  await expect(dialog.getByRole("button", { name: "Create Ticket" })).toBeDisabled();
  await dialog.getByPlaceholder("Brief description of your issue").fill(`Help ${RUN}`);
  await dialog.getByPlaceholder(/detailed information/).fill("The calendar shows the wrong week.");
  await dialog.getByRole("button", { name: "Create Ticket" }).click();
  const row = page.getByRole("list", { name: "Tickets" }).locator("li", { hasText: `Help ${RUN}` });
  await expect(row).toContainText("open");
  await row.getByRole("button", { name: "Close" }).click();
  await expect(row).toContainText("closed");
  await page.getByRole("tab", { name: "Knowledge Base" }).click();
  await page.getByRole("textbox", { name: "Search knowledge base" }).fill("free");
  await expect(page.getByText("Is there a paid plan?")).toBeVisible();

  // tidy up the membership
  const members = await (
    await request.get(`${API}/workspaces/${slug}/members`, { headers: owner })
  ).json();
  const memberId = members.find((m: { role: string }) => m.role === "brand_manager").user_id;
  await request.delete(`${API}/workspaces/${slug}/members/${memberId}`, { headers: owner });

  expect(problems).toEqual([]);
});

test("sign-in callback works even when an old session is stored in the browser", async ({
  page,
  request,
}) => {
  // regression: the stored (expired) token used to replace the fresh one → "Invalid or expired session"
  const problems = watchForProblems(page);
  const fresh = await (
    await request.post(`${API}/auth/creator/login`, {
      data: { email: "demo.creator2@creatoros.dev", password: "DemoPass123!" },
    })
  ).json();
  await page.goto(`${WEB}/creator/login`);
  await page.evaluate(() =>
    localStorage.setItem(
      "creatoros_session",
      JSON.stringify({
        access_token: "expired.old.token",
        refresh_token: "x",
        user_id: "0",
        role: "creator",
      }),
    ),
  );
  await page.goto(
    `${WEB}/auth/callback#access_token=${fresh.access_token}&refresh_token=${fresh.refresh_token}`,
  );
  await page.waitForURL(/\/dashboard\/ws-[0-9a-f]{8}$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("unknown URLs show the 404 page", async ({ page }) => {
  await page.goto(`${WEB}/no-such-page-${RUN}`);
  await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to dashboard" })).toBeVisible();
});
