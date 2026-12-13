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

See [licenses](licenses). Each local `agents/openai.yaml` sets explicit invocation.
For updates, compare the pinned folders with the next revision, review any new
scripts or external calls, keep the invocation policy and update this table.
Do not add these folders to the app build or run their helpers on startup.

Some pstack playbooks require Cursor roles, Bun, Lean or authenticated forge tools.
This checkout installs skill files only. It does not configure those services.
Review the scope of any workflow that modifies settings, uploads code, spawns
agents or publishes changes before using it. Never send ledger data to a service.
