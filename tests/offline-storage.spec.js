const { test, expect } = require("@playwright/test");

const schedule = {
  blocks: [
    { name: "Work", when: { start: "0900", end: "1000" } },
    { name: "Sleep", when: { start: "2100", end: "0500" } },
  ],
  actions: [
    { name: "Review PR", when: {
      start: { date: "2026-06-03", time: "0915" },
      end: { date: "2026-06-03", time: "0945" },
    } },
    { name: "Overnight", when: {
      start: { date: "2026-06-02", time: "2300" },
      end: { date: "2026-06-03", time: "0415" },
    } },
  ],
  tasks: [{ name: "Buy milk" }, { name: "<script>literal task</script>" }],
};

async function openApp(page, route = "schedule") {
  await page.goto(`/#/${route}`);
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
}

async function seed(page) {
  await page.evaluate(async (schedule) => {
    await window.worktreeStorage.replaceSnapshot("example/notes@main", {
      schedule, tasks: schedule.tasks,
      files: [{ path: "guides/search.md", content: "# Notes\n\nSearchable phrase." }],
    });
  }, schedule);
  await page.reload();
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
}

async function waitForServiceWorker(page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

test("routes show empty schedule, tasks, notes and inbox", async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  await expect(page.getByText("No cached schedule yet.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Tasks", exact: false }).click();
  await expect(page.getByText("No cached tasks yet.", { exact: false })).toBeVisible();
  await page.goto("/#/files");
  await expect(page.getByRole("heading", { name: "Notes", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Inbox", exact: false }).click();
  await expect(page.getByText("Your local inbox is empty.")).toBeVisible();
});

test("schedule has four quarters, action precedence, overnight blocks and persistent card layout", async ({ page }) => {
  await openApp(page); await seed(page);
  await page.getByLabel("Schedule date").fill("2026-06-03");
  const hour = page.getByRole("region", { name: "09:00", exact: true });
  await expect(page.locator(".schedule-hour")).toHaveCount(18);
  await expect(hour.locator(".schedule-quarter-name")).toHaveText(["Work", "Review PR", "Review PR", "Work"]);
  await expect(hour.locator(".schedule-quarters")).toHaveCSS("grid-template-columns", /^(\S+ ){3}\S+$/);
  await expect(page.getByRole("region", { name: "04:00", exact: true }).locator(".schedule-quarter-name")).toHaveText(["Overnight", "Sleep", "Sleep", "Sleep"]);
  await expect(page.getByRole("region", { name: "21:00", exact: true }).locator(".schedule-quarter-name")).toHaveText(["Sleep", "Sleep", "Sleep", "Sleep"]);
  await page.getByRole("button", { name: "Hour cards" }).click();
  await expect(hour.locator(".schedule-quarters")).toHaveCSS("grid-template-columns", /^\S+ \S+$/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Hour cards" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Schedule date").fill("2026-06-04");
  await expect(hour.locator(".schedule-quarter-name")).toHaveText(["Work", "Work", "Work", "Work"]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("unscheduled tasks, search, notes and appearance work", async ({ page }) => {
  await openApp(page, "tasks"); await seed(page);
  await expect(page.locator('[data-count="tasks"]')).toHaveText("2");
  await expect(page.locator(".task-description")).toHaveText(schedule.tasks.map((task) => task.name));
  await expect(page.locator("#app script")).toHaveCount(0);
  await page.locator("#desktop-search input").fill("Review PR");
  await expect(page.getByRole("link", { name: "Review PR", exact: true })).toHaveAttribute("href", "#/schedule");
  await page.locator("#desktop-search input").fill("Buy milk");
  await expect(page.getByRole("link", { name: "Buy milk", exact: true })).toBeVisible();
  await page.locator("#desktop-search input").fill("Searchable phrase");
  await expect(page.getByRole("link", { name: "guides/search.md" })).toBeVisible();
  await page.goto("/#/refresh");
  await page.locator('select[name="mode"]').selectOption("dark");
  await page.locator('select[name="darkPalette"]').selectOption("sepia");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "sepia");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#search-toggle").click();
  await expect(page.locator("#mobile-search")).toBeVisible();
  await page.locator("#menu-toggle").click();
  await expect(page.locator("#mobile-search")).toBeHidden();
});

test("token creation opens GitHub separately without submitting settings", async ({ page, context }) => {
  await openApp(page, "refresh");
  const input = page.getByLabel("Read-only token (optional for public repos)");
  await input.fill("keep-this-token");
  const link = page.getByRole("link", { name: "Create token on GitHub" });
  await expect(link).toHaveAttribute("href", "https://github.com/settings/personal-access-tokens/new");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await context.route("https://github.com/settings/personal-access-tokens/new", (route) => route.fulfill({ body: "GitHub token creation" }));
  const popup_ready = page.waitForEvent("popup");
  await link.click();
  const popup = await popup_ready;
  await popup.waitForLoadState();
  expect(popup.url()).toBe("https://github.com/settings/personal-access-tokens/new");
  await expect(input).toHaveValue("keep-this-token");
  await expect(page.getByRole("status")).toBeEmpty();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(link).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("GitHub sync fetches schedule instead of Taskwarrior and reuses cached blobs", async ({ page }) => {
  await openApp(page);
  const blobs = [];
  await page.route("https://api.github.com/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/git/trees/")) return route.fulfill({ json: { sha: "tree", tree: [
      { type: "blob", path: "schedule.json", sha: "schedule-sha" },
      { type: "blob", path: "tasks.json", sha: "old-tasks" },
      { type: "blob", path: "note.md", sha: "note-sha" },
    ] } });
    blobs.push(path);
    const content = path.endsWith("schedule-sha") ? JSON.stringify(schedule) : "# Note";
    await route.fulfill({ json: { encoding: "base64", content: Buffer.from(content).toString("base64") } });
  });
  const result = await page.evaluate(async () => {
    const settings = { owner: "example", repository: "notes", branch: "main" };
    const first = await window.worktreeGitHub.sync(settings);
    await window.worktreeStorage.replaceSnapshot(first.id, first);
    const second = await window.worktreeGitHub.sync(settings, first);
    return second;
  });
  expect(blobs).toHaveLength(2);
  expect(blobs.some((path) => path.endsWith("old-tasks"))).toBe(false);
  expect(result.schedule).toEqual(schedule);
  expect(result.files.map((file) => file.path)).toEqual(["note.md"]);
  expect(result.scheduleFile.sha).toBe("schedule-sha");
});

test("failed refresh keeps the previous schedule and shows an error", async ({ page }) => {
  await openApp(page); await seed(page);
  await page.evaluate(() => window.worktreeStorage.saveSettings({ owner: "example", repository: "notes", branch: "main" }));
  await page.route("https://api.github.com/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/branches/")) return route.fulfill({ json: {} });
    if (path.includes("/git/trees/")) return route.fulfill({ json: { sha: "invalid", tree: [
      { type: "blob", path: "schedule.json", sha: "bad" },
    ] } });
    await route.fulfill({ json: { encoding: "base64", content: Buffer.from('{"tasks":{}}').toString("base64") } });
  });
  await page.goto("/#/refresh");
  await page.getByRole("button", { name: "Refresh now" }).click();
  await expect(page.getByRole("status")).toHaveText("Invalid schedule tasks.");
  expect(await page.evaluate(async () => (await window.worktreeStorage.getLatestSnapshot()).schedule)).toEqual(schedule);
});

test("invalid schedules fail without replacing cached data; Zig byte-array times are supported", async ({ page }) => {
  await openApp(page); await seed(page);
  const result = await page.evaluate(async (input) => {
    const errors = [];
    for (const value of ["[]", '{"tasks":{}}', '{"tasks":[{"name":""}]}', JSON.stringify({ actions: [{ name: "Bad", when: {
      start: { date: "2026-02-30", time: "0900" }, end: { date: "2026-03-01", time: "1000" },
    } }] })]) {
      try { window.worktreeSchedule.parse(value); } catch { errors.push(true); }
    }
    input.blocks[0].when.start = [48, 57, 48, 48];
    const parsed = window.worktreeSchedule.parse(JSON.stringify(input));
    return { errors, cell: window.worktreeSchedule.cells(parsed, "2026-06-03")[20],
      snapshot: await window.worktreeStorage.getLatestSnapshot() };
  }, schedule);
  expect(result.errors).toHaveLength(4);
  expect(result.cell.name).toBe("Work");
  expect(result.snapshot.schedule).toEqual(schedule);
});

test("settings and inbox persist and failed storage replacement preserves snapshot", async ({ page }) => {
  await openApp(page, "inbox"); await seed(page);
  const result = await page.evaluate(async () => {
    await window.worktreeStorage.saveSettings({ owner: "example", repository: "notes", branch: "main", token: "test" });
    await window.worktreeStorage.addInboxItem("Keep offline");
    let failed = false;
    try { await window.worktreeStorage.replaceSnapshot("example/notes@main", { uncloneable: () => {} }); }
    catch { failed = true; }
    return { failed, settings: await window.worktreeStorage.getSettings(), snapshot: await window.worktreeStorage.getLatestSnapshot() };
  });
  expect(result.failed).toBe(true);
  expect(result.settings.token).toBe("test");
  expect(result.snapshot.schedule).toEqual(schedule);
  await page.reload();
  await expect(page.getByText("Keep offline")).toBeVisible();
  await page.getByRole("button", { name: "Remove inbox item" }).click();
  await expect(page.getByText("Your local inbox is empty.")).toBeVisible();
});

test("Markdown keeps raw HTML disabled", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.worktreeStorage.replaceSnapshot("example/notes@main", {
    files: [{ path: "example.md", content: '# Safe heading\n\n<script id="unsafe">bad()</script>' }],
  }));
  await page.goto("/#/notes/example.md");
  await expect(page.getByRole("heading", { name: "Safe heading" })).toBeVisible();
  await expect(page.locator("#unsafe")).toHaveCount(0);
});

test("app shell, schedule, tasks and notes remain available offline", async ({ context, page }) => {
  await openApp(page); await seed(page); await waitForServiceWorker(page);
  const paths = await page.evaluate(async () => {
    const cache = await caches.open("worktree-shell-v10");
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(paths).toEqual(expect.arrayContaining(["/schedule.js", "/github-sync.js", "/storage.js", "/index.html", "/app.js"]));
  await context.setOffline(true); await page.reload();
  await page.getByLabel("Schedule date").fill("2026-06-03");
  await expect(page.getByRole("region", { name: "09:00", exact: true })).toContainText("Review PR");
  await page.goto("/#/tasks");
  await expect(page.getByText("Buy milk", { exact: true })).toBeVisible();
  await page.goto("/#/notes/guides/search.md");
  await expect(page.getByRole("heading", { name: "Notes", exact: true })).toBeVisible();
});
