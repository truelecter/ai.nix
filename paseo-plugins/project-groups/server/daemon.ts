// Daemon requests the plugin SDK has no call for. The plugin process connects to its own daemon
// the way Paseo's CLI does: through the owner socket named by `ownerEndpoint` in
// `<home>/paseo.pid`, which grants owner access without a token. One connection serves every
// request and is opened again when it drops (a daemon restart changes nothing here).

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { createHostClient } from "@getpaseo/client/node";

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return value;
}

export function resolvePaseoHome(env: NodeJS.ProcessEnv): string {
  const home = env.PASEO_HOME?.trim();
  return home ? expandHome(home) : path.join(homedir(), ".paseo");
}

/** The daemon's owner endpoint from its pid file. */
export function parseOwnerEndpoint(pidFile: string): string {
  const value: unknown = JSON.parse(pidFile);
  const endpoint =
    value && typeof value === "object" && "ownerEndpoint" in value
      ? value.ownerEndpoint
      : undefined;
  if (typeof endpoint !== "string" || endpoint.trim() === "")
    throw new Error("The daemon's pid file has no owner endpoint");
  return endpoint.trim();
}

async function readPidFile(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    throw new Error(`Can't read the daemon's pid file (${file})`, { cause: error });
  }
}

export interface DaemonConnection {
  use<T>(work: (client: DaemonClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createDaemonConnection(env: NodeJS.ProcessEnv = process.env): DaemonConnection {
  let pending: Promise<DaemonClient> | null = null;

  async function open(): Promise<DaemonClient> {
    const home = resolvePaseoHome(env);
    const endpoint = parseOwnerEndpoint(await readPidFile(path.join(home, "paseo.pid")));
    const client = createHostClient(endpoint, {
      clientId: `plugin-project-groups-${randomUUID()}`,
      clientType: "cli",
      connectTimeoutMs: 10_000,
      reconnect: { enabled: false },
    });
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
  }

  async function connected(): Promise<DaemonClient> {
    const current = pending ? await pending.catch(() => null) : null;
    if (current?.getConnectionState().status === "connected") return current;
    void current?.close().catch(() => undefined);
    const next = open();
    pending = next;
    next.catch(() => {
      if (pending === next) pending = null;
    });
    return next;
  }

  return {
    async use(work) {
      return work(await connected());
    },
    async close() {
      const current = pending;
      pending = null;
      await (await current?.catch(() => null))?.close().catch(() => undefined);
    },
  };
}
