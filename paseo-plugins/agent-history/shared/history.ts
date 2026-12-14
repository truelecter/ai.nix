import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// The plugin SDK has no call for the agent history, so the plugin's server asks its own daemon
// (server/daemon.ts), as Paseo's History page did.

export const HistoryFilterSchema = z.enum(["all", "active", "archived"]);
export type HistoryFilter = z.infer<typeof HistoryFilterSchema>;

const HistoryAgentSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  provider: z.string(),
  projectName: z.string(),
  workspaceName: z.string().nullable(),
  branch: z.string().nullable(),
  updatedAt: z.string(),
  archivedAt: z.string().nullable(),
});
export type HistoryAgent = z.infer<typeof HistoryAgentSchema>;

/**
 * One page of the host's agents, latest activity first. `search` matches agent titles, workspace
 * and project names, and branches.
 */
export const agentHistory = defineRpc({
  name: "agents.history",
  input: z.object({
    filter: HistoryFilterSchema,
    search: z.string().optional(),
    cursor: z.string().min(1).optional(),
  }),
  output: z.object({ agents: z.array(HistoryAgentSchema), nextCursor: z.string().nullable() }),
});
