# Publishing from a checkout with private history

Use this workflow when the local and public repositories have **separate
commit histories** and a shared, reviewed source snapshot. It needs Git,
Python 3.9+, Gitleaks 8.30.1, the app dependencies and, for GitHub, an
authenticated GitHub CLI. It does not run on a schedule or upload ledger data.

## Normal release

1. Review the intended source changes. Stage them and run `npm run privacy:check`
   for an optional offline check of the Git index. Commit locally on `main`.
2. Run `npm run push:public`. Optionally pass a generic public description
   with `npm run push:public -- --message "Improve trip reporting"`.
   Keep private information out of that description.
3. Look for confirmation of the anonymous readback. A repeat release with
   the same tree checks the published version without adding a commit.

For a rehearsal, use `npm run push:public -- --dry-run`. This contacts GitHub,
checks the proposed release and asks Git to simulate the push. It leaves the
remote unchanged. No ordinary push from this private checkout is needed.

## Protections

- A repository-local pre-push hook rejects direct pushes. The release command
  starts from a fresh anonymous mirror, accepts only the expected public
  `main`, and copies the exact committed file objects. It never pushes the
  private branch or reuses its author details or commit messages.
- The offline check inspects Git objects, including force-added files. It
  checks allowed source paths and types, private file fingerprints, contact
  and account identifiers, selected local settings and ledger matches. SQLite
  is opened read-only. Deleted entries also count for privacy. Bundled tools
  and licenses must match their reviewed versions.
- The release checks all reachable public commits and the candidate, including
  file versions later deleted. It checks authors, messages, private ancestry,
  and runs Gitleaks on history and extracted contents. The existing public
  root retains its original attribution. New commits use a neutral author.
- The release runs `npm run check:local` and `npm run check` before sending an
  update. A temporary hook permits only the checked commit and its expected
  parent on public `main`. A fresh anonymous mirror verifies the published
  commit, tree and history. If the readback is interrupted, rerun the command
  with the same local snapshot.
- GitHub metadata checks report other publication surfaces for review. They
  do not inspect the text of issues or comments, downloads or external copies.

A blocked check stops publication. Diagnostic messages omit matched values.
For a reported blob ID, use `git ls-files --stage` or `git rev-list --objects
--all` locally to identify the file. Remove sensitive content, commit the
correction locally and retry. If GitHub has changed, compare and reconcile
the public work before updating the approved checkpoint. Never force-push
the private branch.

## One-time setup

Keep the private checkout disconnected from the public remote. Compare the
reviewed public tip's tree with a local commit. The installer records that
checkpoint, the destination, the scanner checksum and required comparison
sources inside the local Git directory. Supply the actual values for your
checkout and a checksum-verified Gitleaks executable stored outside the
tracked source.

```sh
npm run privacy:install -- --url "$PUBLIC_URL" --base "$REVIEWED_PUBLIC_SHA" --scanner "$GITLEAKS_PATH"
npm run privacy:check
npm run test:privacy
```

Setup refuses to replace an unrelated hook. The lock and settings belong to
this checkout. Other clones, GitHub web edits, and commands bypassing hooks
do not inherit it. Review unusual changes manually. Pattern matching cannot
prove that every identifying detail is absent. Never put real information
in examples, fixtures or public documentation.
