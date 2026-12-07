# Worktree

<p align="center">
  <img src="./icons/tree-rooted-wide.svg" alt="Worktree tree icon" width="192">
</p>

Worktree makes Quarter Master schedules and Markdown notes available on mobile,
including offline. The public PWA reads files from your GitHub repository; your
notes and schedule can stay private.

## Schedule and tasks

Keep Quarter Master's `schedule.json` at the repository root. Worktree reads its
`actions`, `blocks`, and `tasks` arrays instead of the old Taskwarrior `tasks.json`.

- **Schedule** is the default screen, with a date picker and two layouts:
  **Quarter rows** (four quarters per hour, like the TUI) and **Hour cards**
  (a 2×2 arrangement of quarters per hour). Your layout preference is saved.
- Both layouts show 04:00–22:00 UTC, matching the current TUI. Daily blocks can
  cross midnight; dated actions override blocks. The current UTC hour is marked.
- **Tasks** lists unscheduled tasks from the same file.
- Search includes actions, blocks, tasks and Markdown notes.
- **Inbox** is local-only capture, not part of the schedule.

Refresh downloads a complete snapshot before replacing the previous one. After a
successful refresh, the schedule and notes remain available offline. Existing
Taskwarrior caches require a refresh to populate the new schedule view.

This is a read-only viewer: it does not edit or push repository files. Commit and
push your laptop changes, then use **Sync / Settings → Refresh now** on the phone.

## Development

```sh
make dev
make test-setup # install pinned test tools and Chromium once
make test
```

Use `make test-headed` to watch the browser tests.

## Deploy to GitHub Pages

The deployment workflow tests and publishes the static app on pushes to `main`.
Enable **Settings → Pages → Build and deployment → Source → GitHub Actions**.

In the deployed app, open **Sync / Settings** and enter the repository owner,
name, branch, and (for private repositories) a fine-grained GitHub token with
**Contents: read-only** access to that repository. The token is stored only in
this browser's IndexedDB. Do not put it in source, workflows or URLs.

The public Pages site contains no token. Installed-mobile testing remains a
separate check from the automated Chromium browser suite.
