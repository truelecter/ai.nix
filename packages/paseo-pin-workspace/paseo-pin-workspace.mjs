// paseo-pin-workspace <workspace-id> [--unpin]
//
// Pins a workspace to the top of the local Paseo daemon's sidebar, or unpins it, and prints
// {"workspaceId":"...","pinnedAt":"<iso>"|null}. Paseo's CLI and MCP tools have no pin command; the
// daemon takes it over its WebSocket (`workspace.pin.set.request`), which the internal client of
// `@getpaseo/client` sends. That client is pinned with the plugins' end-to-end suite.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { WebSocket } from "ws";

const usage = "usage: paseo-pin-workspace <workspace-id> [--unpin]";

function fail(message) {
  process.stderr.write(`paseo-pin-workspace: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  let pinned = true;
  const ids = [];
  for (const arg of argv) {
    if (arg === "--unpin") pinned = false;
    else if (arg === "-h" || arg === "--help") {
      process.stdout.write(`${usage}\n`);
      process.exit(0);
    } else if (arg.startsWith("-")) fail(`unknown option ${arg}\n${usage}`);
    else ids.push(arg);
  }
  if (ids.length !== 1) fail(usage);
  return { workspaceId: ids[0], pinned };
}

function readText(file, what) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    fail(`can't read ${what} ${file}: ${error.code ?? error.message}`);
  }
}

// The daemon's owner socket, from the pid file it writes at start. A connection on it gets owner
// access without a token.
function ownerSocket(home) {
  const pidFile = path.join(home, "paseo.pid");
  let endpoint;
  try {
    endpoint = JSON.parse(
      readText(pidFile, "the daemon pid file (is the Paseo daemon running?)"),
    ).ownerEndpoint;
  } catch {
    fail(`${pidFile} is not valid JSON`);
  }
  if (typeof endpoint !== "string" || endpoint === "") fail(`${pidFile} has no "ownerEndpoint"`);
  return endpoint;
}

const silent = { debug() {}, info() {}, warn() {}, error() {} };

const { workspaceId, pinned } = parseArgs(process.argv.slice(2));
const home = process.env.PASEO_HOME || path.join(os.homedir(), ".paseo");
const socketPath = ownerSocket(home);

const client = new DaemonClient({
  url: "ws://localhost/ws",
  clientId: `paseo-pin-workspace-${randomUUID()}`,
  clientType: "cli",
  webSocketFactory: (wsUrl, options) =>
    new WebSocket(wsUrl, {
      headers: options?.headers,
      createConnection: () => net.connect(socketPath),
    }),
  logger: silent,
  connectTimeoutMs: 5000,
  reconnect: { enabled: false },
});

let result;
let failure;
try {
  await client.connect();
} catch (error) {
  failure = `can't connect to the Paseo daemon at ${socketPath}: ${error.message}`;
}
if (!failure) {
  try {
    result = await client.setWorkspacePinned(workspaceId, pinned);
  } catch (error) {
    failure = `the daemon rejected ${pinned ? "pinning" : "unpinning"} ${workspaceId}: ${error.message}`;
  }
}
await client.close().catch(() => {});
if (failure) fail(failure);
process.stdout.write(`${JSON.stringify({ workspaceId, pinnedAt: result.pinnedAt ?? null })}\n`);
process.exit(0);
