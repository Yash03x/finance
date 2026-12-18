# Finance

This is a local React, TypeScript, Express and SQLite app. Keep the server on
loopback and the ledger local. Read [.codex/README.md](.codex/README.md) for
the pinned, opt-in development skills. Prefer the relevant pstack workflow when
requested. Treat vendored skill sources as third-party code.

## Development

- Use `npm ci` on a fresh checkout. Run `npm run typecheck`, `npm test` and
  `npm run build` before shipping. Verify affected routes in the browser.
- Keep calculations in `shared/`, SQLite queries in `server/store/` and UI in
  `src/`. Use the typed client in `src/api/client.ts`.
- Test with synthetic fixtures and temporary databases. Read a real ledger
  in read-only mode for verification. Never run demo resets on user data.
- Keep database files, statements, extracted documents, screenshots, local
  exports and credentials out of Git. Inspect the staged paths before a push.

## Ledger rules

- Keep EUR and INR separate. Use the existing book filters. Exclude deleted rows.
- Count expenses once. Refunds reduce spending. Transfers and card settlements
  move balances. Keep pending holds separate from posted balances.
- Preserve user-confirmed labels. Flag uncertain matches. Before an authorized
  import, back up the ledger, test on a copy, then verify balances and duplicates.
- Distinguish forecast estimates, available credit and repayment limits. Never
  train on partial months or report a scenario as a real ledger entry.

## Release hygiene

- For a configured private checkout, commit the reviewed source locally and use
  `npm run push:public` for authorized publication. Keep the private repository
  disconnected. Never bypass its push lock or push local history. See
  [the privacy gate](docs/privacy.md) for checks and dry runs.
- Run `npm run check`. Review staged file names, content and Git author metadata.
- Keep personal settings in the ignored profiles described in [local settings](docs/settings.md).
  Use fictional names and figures in code, fixtures, comments and documentation.
- Keep historical imports and report scripts private. Use `npm run check:local`
  for a static check without executing them.
