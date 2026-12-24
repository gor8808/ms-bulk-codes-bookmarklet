# MoySklad Bulk Codes

Tools for a marking-code (Честный знак) workflow between Wildberries and MoySklad.
User guide (Russian): [install-and-use.md](install-and-use.md). Agent context: [CLAUDE.md](CLAUDE.md).

| Tool | Where | What it does |
|---|---|---|
| Local web app | `local-web-app/`, http://localhost:5177 | three tabs, below |
| Chrome extension | `extension/` | types codes one by one into «Ввод в оборот» |
| Bookmarklet | `bookmarklet.js` | older single-page version of the extension |
| WB userscript | `wb-extension/` | fits seller price to a WB promo |

Local web app tabs:

- **Создать заказы** — XLSX of barcodes + quantities → emission orders through the MoySklad API.
- **Печать кодов** — emission-order links → one ZIP of label PDFs, printed through the user's MoySklad browser session.
- **Импорт в отгрузку** — shipment link + WB result XLSX (column «КИЗ») → every code added to the shipment as manual entry would.

## Install and run

```bash
npm run install:local-app
```

Installs dependencies and Playwright Chromium, and adds a LaunchAgent (macOS) or Task Scheduler entry (Windows) so the app starts at login. Start by hand:

```bash
npm run start:local-app
```

`PORT=5188 npm run start:local-app` runs a second copy, for example from a worktree. Each copy reads its own `local-web-app/.env/settings.json`.

To restart an installed copy, stop the process on port 5177 first:

```bash
lsof -nP -iTCP:5177 -sTCP:LISTEN
```

```powershell
Get-NetTCPConnection -LocalPort 5177 -State Listen | Select-Object OwningProcess
```

## Releases and updates

Publishing a GitHub release is the rollout. Each app checks the latest release every 30 minutes; the footer shows `current -> latest`, and «Перезапустить и обновить» installs it (`local-web-app/server/updater.js`, runner `update-runner.js`). The update is a `git checkout` of the tag, plus `npm install` only when `package-lock.json` changed.

Release steps: squash-merge the PR, then tag `v0.1.N` on the merge commit with Russian release notes. See [CLAUDE.md](CLAUDE.md#releases) for the rules that keep old installs updating.

## Tests

```bash
npm run test:local-app
```

```bash
npm run test:extension
```
