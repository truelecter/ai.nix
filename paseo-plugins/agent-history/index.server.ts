import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createDaemonConnection } from "./server/daemon.ts";
import { agentHistory, type HistoryFilter } from "./shared/history.ts";

const PAGE_SIZE = 100;

// Without a filter the daemon's history includes archived agents.
const FILTERS: Record<HistoryFilter, { includeArchived?: boolean; archivedOnly?: boolean } | undefined> = {
  all: undefined,
  active: { includeArchived: false },
  archived: { archivedOnly: true },
};

export default function contribute(server: PluginServerContext) {
  const daemon = createDaemonConnection();
  server.handle(agentHistory, ({ filter, search, cursor }) =>
    daemon.use(async (client) => {
      const page = await client.fetchAgentHistory({
        ...(FILTERS[filter] ? { filter: FILTERS[filter] } : {}),
        ...(search ? { search } : {}),
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) },
      });
      return {
        agents: page.entries.map(({ agent, project }) => ({
          id: agent.id,
          title: agent.title,
          provider: agent.provider,
          projectName: project.projectName,
          workspaceName: project.workspaceName ?? null,
          branch: project.checkout.isGit ? project.checkout.currentBranch : null,
          updatedAt: agent.updatedAt,
          archivedAt: agent.archivedAt ?? null,
        })),
        nextCursor: page.pageInfo.hasMore ? page.pageInfo.nextCursor : null,
      };
    }),
  );
  return () => daemon.close();
}
