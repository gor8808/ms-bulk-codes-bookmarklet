# CLAUDE.md

Tools for one marketplace seller (WB seller with a MoySklad account) to move marking codes (КИЗ, Честный знак) between Wildberries files and MoySklad. What each tool does: [README.md](README.md).

## Users and language

- Users are non-technical Russian-speaking employees, mostly on **Windows** (often with Kaspersky). The maintainer works on macOS — a passing run on the Mac proves nothing about Windows (npm `.cmd`, paths, antivirus).
- Every user-visible string (UI, errors, release notes, `install-and-use.md`) is Russian. Code, comments, commits and PRs are English.
- They can't repair an install. Anything that needs a terminal on their PC is a support visit, so the app must fix itself through releases (see Releases).

## MoySklad facts proven by experiment (2026-10/12)

- **JSON API only at `api.moysklad.ru/api/remap/1.2`**, with the saved token or login. `online.moysklad.ru/api/remap/1.2` returns 410, and the browser session cookie does not authenticate the API. Print uses the UI's GWT-RPC with the browser session instead (`ms-print-rpc-client.js`).
- **The UI is GWT and ignores synthetic events.** Setting an input's value and dispatching Enter from page JS does nothing; only trusted input works (CDP `Input.insertText`, which is why `extension/` uses `chrome.debugger`).
- **КИЗ form:** MoySklad stores and accepts `01` + GTIN(14) + `21` + serial — the part before the first GS (`\x1d`). The full code with the crypto tail (`91…`, `92…`) is rejected by the API with 412 «неверный формат кода маркировки». Typing the full code in the UI stores the same short form.
- **Product for a КИЗ = the GTIN inside the code.** The WB result file's «Баркод»/«GTIN» columns differ from it for sets (11 of 107 rows in the sample), and manual entry follows the code.
- **Rows added through the API get no price and «без НДС».** Manual entry uses the counterparty's price type (`agent.priceType`, e.g. «ООО "РВБ"» → «Цена оптовая»), otherwise the account default (`/context/companysettings/pricetype/default`, «Цена продажи»), and the product's `effectiveVat`. `shipment-kiz-service.js` reproduces this; keep it in step with what the UI does.
- **The main «Импорт → Импортировать» of a document cannot attach КИЗ** (no such field). The per-row «M» → «Импортировать» takes one code per line, does not check the GTIN, and works per product only.
- **The UI build changes every few days** (r1742 → r1758 → r1773 within two months). Never hardcode build numbers, permutations or type signatures; discover them from the live session (`resolveTypeSignatures`).
- **«Тестовая печать КМ»** in the print dialog prints without using up codes. Use it for print experiments; the app itself always prints for real.

## Releases

- Flow: squash-merge the PR → `gh release create v0.1.N --target <merge sha>` with Russian notes. The repo owner account is `gor8808`; the machine's active `gh` account may be a work account without access, so pass `GH_TOKEN=$(gh auth token --user gor8808)` for one command instead of switching.
- **Installed apps update with their own, old runner.** A runner bug can only be fixed for users who update past it, so keep `update-runner.js` minimal and put install/restart logic in code that ships with the target release.
- **`package-lock.json` is frozen at the v0.1.8 blob `783e518`.** Runners before v0.1.12 spawn `npm.cmd` without a shell, which Node rejects on Windows (`spawn EINVAL`); they only run npm when the lockfile hash changed. Changing the lockfile (or the Playwright version) before every Windows install is on ≥ v0.1.12 breaks their updates again. The dev-only undici/source-map-js audit bump from #8 waits for that.
- Apps on ≤ v0.1.12 hide the install button forever after one failed update (`.last-update` keeps the error). `POST /api/update/install` still works for them.
- Test with `PORT=5188 npm run start:local-app` from a worktree; it needs its own `local-web-app/.env/settings.json` (git-ignored).

## Secrets

- Claude never authenticates with the user's saved MoySklad login or token. Write a script that reads the app's settings without printing them, and let the user run it.
- Playwright errors carry a `Call log:` with every request header, cookies included. `normalizeError` in `print-export-service.js` cuts it; any new error path that can carry a Playwright error must go through it, and reports go through `createRedactor`.
- This repo is public: screenshots and fixtures use demo data, never real organisations, counterparties, accounts or codes.

## Lessons

- **Confirm the output with the people who do the job before building.** The v0.1.11 CSV import produced products and quantities but no КИЗ, which was the whole point; it shipped and the team rejected it. For any MoySklad automation, add one item by hand in the UI and compare every field (code, price, VAT, row merging) with what the tool produces.
- **Prove a hypothesis against the live system before coding a fix.** On the print failures, three plausible causes (changed PDF link, stale template values, blocked non-browser clients) were each disproved in minutes by replaying MoySklad's own request.
- **A test that only passes on macOS is not a Windows test.** Spawning, paths and antivirus behave differently; a Windows CI job is the only automatic proof.
