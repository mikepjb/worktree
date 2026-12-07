const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

test("Pages artifact contains every service worker app-shell dependency", () => {
  const root = path.resolve(__dirname, "..");
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/pages.yml"), "utf8");
  const preparation = workflow.match(/name: Prepare static site\s+run: \|\n([\s\S]*?)(?=\n      - name:)/);
  expect(preparation).not.toBeNull();
  const script = preparation[1].split("\n").map((line) => line.replace(/^          /, "")).join("\n");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "worktree-deployment-"));
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.isFile() || ["icons", "vendor"].includes(entry.name)) {
        fs.symlinkSync(path.join(root, entry.name), path.join(directory, entry.name));
      }
    }
    execFileSync("sh", ["-ec", script], { cwd: directory });
    const worker = fs.readFileSync(path.join(directory, "_site/sw.js"), "utf8");
    const shell = worker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    expect(shell).not.toBeNull();
    for (const match of shell[1].matchAll(/"\.\/([^\"]*)"/g)) {
      expect(fs.existsSync(path.join(directory, "_site", match[1])), `Missing deployed app-shell asset: ${match[1]}`).toBe(true);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
