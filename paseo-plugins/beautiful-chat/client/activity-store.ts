import type { PluginTimelineTransformResult } from "@getpaseo/plugin";
import type { ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import { describeTool, type CountBucket, type ToolKind } from "./tool-kind";

export interface ToolEntry {
  callId: string;
  name: string;
  kind: ToolKind;
  icon: string;
  label: string;
  preview: string;
  status: string;
  countBucket: CountBucket;
  detailText: string;
  detailLanguage?: string;
}

export interface Run {
  id: number;
  tools: ToolEntry[];
  /** True when reasoning came before the run's first call: tools draw solo. */
  hasThinking: boolean;
  /** Bumped on every change, so a subscriber can tell the run moved. */
  version: number;
}

export type ActivityPayload =
  | { mode: "group"; runId: number }
  | { mode: "solo"; runId: number; callId: string };

export type ActivityView =
  | { kind: "none" }
  | { kind: "row"; entry: ToolEntry }
  | { kind: "summary"; tools: ToolEntry[] };

export function activityView(payload: ActivityPayload, run: Run | undefined): ActivityView {
  if (!run) return { kind: "none" };
  if (payload.mode === "group" && run.tools.length > 1) {
    return { kind: "summary", tools: run.tools };
  }
  const entry = payload.mode === "group"
    ? run.tools[0]
    : run.tools.find((tool) => tool.callId === payload.callId);
  return entry ? { kind: "row", entry } : { kind: "none" };
}

export interface ActivityStore {
  noteBoundary(): void;
  noteThinking(): void;
  recordTool(entry: ToolEntry, combine: boolean): ActivityPayload | null;
  getRun(id: number): Run | undefined;
  subscribe(listener: () => void): () => void;
}

/** History reloads replay every item; this bounds what the replays keep. */
const DEFAULT_RUN_LIMIT = 200;

export function createActivityStore(
  options: { runLimit?: number; schedule?: (flush: () => void) => void } = {},
): ActivityStore {
  const runLimit = options.runLimit ?? DEFAULT_RUN_LIMIT;
  // Transforms run while the host renders, so listeners fire on a later tick
  // instead of updating other components mid-render.
  const schedule = options.schedule ?? queueMicrotask;
  const runs = new Map<number, Run>();
  const positionByCall = new Map<string, { run: Run; index: number }>();
  const listeners = new Set<() => void>();
  let nextId = 1;
  let currentId: number | null = null;
  let turnHasThinking = false;
  let flushPending = false;

  function publish(): void {
    if (flushPending) return;
    flushPending = true;
    schedule(() => {
      flushPending = false;
      for (const listener of listeners) listener();
    });
  }

  function evict(): void {
    while (runs.size > runLimit) {
      const oldest = runs.keys().next().value;
      if (oldest === undefined) return;
      for (const tool of runs.get(oldest)?.tools ?? [])
        positionByCall.delete(tool.callId);
      runs.delete(oldest);
      if (currentId === oldest) currentId = null;
    }
  }

  function openRun(): Run {
    const current = currentId === null ? undefined : runs.get(currentId);
    if (current) return current;
    const run: Run = {
      id: nextId++,
      tools: [],
      hasThinking: turnHasThinking,
      version: 0,
    };
    runs.set(run.id, run);
    currentId = run.id;
    evict();
    return run;
  }

  return {
    noteBoundary() {
      currentId = null;
      turnHasThinking = false;
    },

    noteThinking() {
      turnHasThinking = true;
      const current = currentId === null ? undefined : runs.get(currentId);
      if (current && !current.hasThinking) currentId = null;
    },

    recordTool(entry, combine) {
      // Status updates and history replays keep the original run and position.
      const known = positionByCall.get(entry.callId);
      const run = known?.run ?? openRun();
      const index = known?.index ?? run.tools.length;
      if (!known) positionByCall.set(entry.callId, { run, index });
      run.tools[index] = entry;
      run.version += 1;
      publish();
      if (!combine || run.hasThinking) {
        return { mode: "solo", runId: run.id, callId: entry.callId };
      }
      return index === 0 ? { mode: "group", runId: run.id } : null;
    },

    getRun(id) {
      return runs.get(id);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function transformToolCall(item: ToolCallTimelineItem, store: ActivityStore, combine: boolean): PluginTimelineTransformResult | undefined {
  const name = item.name.toLowerCase();
  if (name === "ask" || name === "ask_user") {
    if (item.detail.type !== "plain_text") return undefined;
    return { items: [{
      type: "plugin", kind: "omp-ask", version: 1,
      data: { question: item.detail.label ?? "", answer: item.detail.text ?? "" },
    }] };
  }
  const data = store.recordTool({ callId: item.callId, name: item.name, status: item.status, ...describeTool(item) }, combine);
  return { items: data ? [{ type: "plugin", kind: "omp-activity", version: 1, data }] : [] };
}

export const activityStore = createActivityStore();
