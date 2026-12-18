# Finance workspace

Open the repository root in Codex. Project instructions live in [AGENTS.md](../AGENTS.md).
The [skill directory](../.agents/skills) is checked in so a clone works offline.
Select a skill with `$` in a new session. Examples include
`$principle-explain-the-number`, `$tdd`, `$typescript-best-practices` and `$verification-before-completion`.

## Sources

| Package | Pinned source | Included |
| --- | --- | --- |
| pstack | [cursor/plugins](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills) | All 60 skill folders |
| Superpowers | [obra/superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills) | systematic-debugging, verification-before-completion |
| React | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-best-practices) | react-best-practices |
| Interface Design | [Dammyjay93/interface-design](https://github.com/Dammyjay93/interface-design/tree/2f9be3206855bcb2d1d0af262c8bae25cba6658d/.claude/skills/interface-design) | interface-design |
| Impeccable | [pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/e27f603ee6259fd7a7bc1429b9006a1bb3f16bca/.agents/skills/impeccable) | impeccable, including the upstream launcher |
| Vercel | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/web-design-guidelines) | web-design-guidelines with the [pinned rules](https://github.com/vercel-labs/web-interface-guidelines/tree/434b7f91364665f2f733b310ec54809bf8f37937) |

See [licenses](licenses). Each local `agents/openai.yaml` sets explicit invocation.
For updates, compare the pinned folders with the next revision, review any new
scripts or external calls, keep the invocation policy and update this table.
Do not add these folders to the app build or run their helpers on startup.

Some pstack playbooks require Cursor roles, Bun, Lean or authenticated forge tools.
This checkout installs skill files only. It does not configure those services.
Review the scope of any workflow that modifies settings, uploads code, spawns
agents or publishes changes before using it. Never send ledger data to a service.

## Design workflow

Use [product goals](../PRODUCT.md) and [design decisions](../DESIGN.md) for UI changes.
Start with pstack’s `$principle-experience-first` and `$interface-design`.
Use `$impeccable` for critique and polish, then `$web-design-guidelines` for accessibility and interaction checks.
All three are installed for this repository. Their invocation metadata is adapted to opt in.

Impeccable includes optional helpers which can fetch a checksum-pinned native
engine when invoked. Keep them out of the application and use a separate
source-only workspace for tool runs. Use a disposable demo database for UI
checks. Do not point browser or capture tools at a personal ledger.
