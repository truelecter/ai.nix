# agent-history

Paseo plugin. It adds a **History** screen with every agent of the host, active and archived, in place of the History page Paseo removed in 0.21.

- A **History** row in the sidebar header opens it, with any sidebar view.
- Agents are listed latest activity first under **Today**, **Yesterday**, **This week**, **This month**, and **Older**.
- **All**, **Active**, and **Archived** select which agents show.
- Search matches agent titles, workspace and project names, and branches.
- A press opens the agent; for an archived workspace that is Paseo's archived workspace screen with its **Unarchive** button.

## Why

Paseo 0.21 replaced its History page with the sidebar's **Archived** section (workspaces) and each workspace's **Archived agents**. Neither lists agents across workspaces or searches them. The daemon still answers the History page's request, so the plugin asks for it.

## Using it

Each row shows the workspace (or the project when the workspace has no name) and the agent's title, an **Archived** mark, the project, the branch, and the last activity (`now`, `5m`, `2h`, `3d`, then the date). More rows load as you scroll. With several hosts running the plugin, Paseo's host picker on the screen selects whose agents it lists.

## How it works

The plugin SDK has no call for the agent history, so the client asks the plugin's server through an RPC (`agents.history` in `shared/history.ts`). The server (`server/daemon.ts`) keeps one connection to its own daemon, opened as Paseo's CLI does through the owner socket named by `ownerEndpoint` in `<PASEO_HOME>/paseo.pid` (Paseo 0.22 and later), which needs no token, and sends `fetch_agent_history_request` as Paseo's History page did, sorted by last update, 100 agents a page. **Active** sets `includeArchived: false` and **Archived** sets `archivedOnly: true`, which needs Paseo 0.21. That bundles `@getpaseo/client` into the server entry.

`client/time.ts` (date headings and the compact time label) is pure functions with tests.

## Develop

Installed through `programs.paseo.plugins.agent-history` (this flake's `homeModules.paseo` Home Manager module). To work on it without a switch, run `paseo-plugin-dev link agent-history` from your checkout: Paseo then loads this folder, `paseo plugin reload agent-history` picks up each edit, and `paseo plugin logs agent-history` shows its output. `paseo-plugin-dev restore agent-history` goes back to the installed build. See `AGENTS.md` at the repository root.

```sh
nix shell --inputs-from "$(git rev-parse --show-toplevel)" latest#bun \
  -c sh -c 'bun install --frozen-lockfile && bun run typecheck && bun run test'
rm -rf node_modules
nix build .#paseo-plugin-agent-history -L
```

The end-to-end spec (`_e2e/specs/agent-history.spec.ts`) covers the list, the filters, search, and opening an agent of an archived workspace.
