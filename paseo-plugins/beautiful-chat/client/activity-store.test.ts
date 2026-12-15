import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activityView, createActivityStore, transformToolCall, type ToolEntry } from "./activity-store";

const tool = (callId: string, status = "completed"): ToolEntry => ({
  callId,
  name: "bash",
  kind: "shell",
  icon: "Terminal",
  label: "Shell Command",
  preview: `echo ${callId}`,
  status,
  countBucket: "commands",
  detailText: "",
});

const sync = () => createActivityStore({ schedule: (flush) => flush() });

describe("tool activity", () => {
  it("keeps one timeline row for 13 calls, including later status updates", () => {
    const store = sync();
    const calls = Array.from({ length: 13 }, (_, index) => tool(`call-${index}`));
    const anchor = store.recordTool(calls[0]!, true)!;
    const run = store.getRun(anchor.runId);
    assert.deepEqual(activityView(anchor, run), { kind: "row", entry: calls[0] });
    for (const call of calls.slice(1)) assert.equal(store.recordTool(call, true), null);
    store.noteBoundary();
    const failed = { ...calls[7]!, status: "failed", detailText: "permission denied" };
    assert.equal(store.recordTool(failed, true), null);
    calls[7] = failed;
    assert.deepEqual(activityView(anchor, run), { kind: "summary", tools: calls });
  });

  it("restores individual rows and folds them again when history is projected again", () => {
    const store = sync();
    const calls = [tool("a"), tool("b"), tool("c")];
    for (const combine of [true, false, true]) {
      store.noteBoundary();
      const payloads = calls.map((call) => store.recordTool(call, combine));
      const views = payloads.flatMap((payload) =>
        payload ? [activityView(payload, store.getRun(payload.runId))] : []);
      assert.deepEqual(views, combine
        ? [{ kind: "summary", tools: calls }]
        : calls.map((entry) => ({ kind: "row", entry })));
    }
  });

  it("keeps an OMP Ask result between folded calls without reserving a member row", () => {
    const store = sync();
    const call = { type: "tool_call", name: "bash", status: "completed", error: null, detail: { type: "shell", command: "pwd" } } as const;
    assert.equal(transformToolCall({ ...call, callId: "shell-1" }, store, true)?.items[0]?.kind, "omp-activity");
    const ask = { ...call, name: "ask", callId: "ask-1" };
    assert.equal(transformToolCall({ ...ask, status: "running", detail: { type: "unknown", input: {}, output: null } }, store, true), undefined);
    const answer = transformToolCall({ ...ask, detail: { type: "plain_text", label: "Which host?", text: "Local" } }, store, true);
    assert.deepEqual(answer?.items[0], { type: "plugin", kind: "omp-ask", version: 1, data: { question: "Which host?", answer: "Local" } });
    assert.deepEqual(transformToolCall({ ...call, callId: "shell-2" }, store, true)?.items, []);
  });

  it("keeps calls after reasoning separate until the next message", () => {
    const store = sync();
    const first = store.recordTool(tool("a"), true)!;
    store.noteThinking();
    for (const call of [tool("b"), tool("c")]) {
      const payload = store.recordTool(call, true)!;
      assert.deepEqual(activityView(payload, store.getRun(payload.runId)), { kind: "row", entry: call });
      assert.notEqual(first.runId, payload.runId);
    }
    store.noteBoundary();
    const next = store.recordTool(tool("d"), true)!;
    assert.equal(store.recordTool(tool("e"), true), null);
    assert.deepEqual(activityView(next, store.getRun(next.runId)), { kind: "summary", tools: [tool("d"), tool("e")] });
    assert.deepEqual(activityView(first, store.getRun(first.runId)), { kind: "row", entry: tool("a") });
  });

  it("notifies subscribers once per scheduled flush", () => {
    const pending: Array<() => void> = [];
    const store = createActivityStore({ schedule: (flush) => pending.push(flush) });
    let calls = 0;
    store.subscribe(() => { calls += 1; });
    store.recordTool(tool("a"), true);
    store.recordTool(tool("b"), true);
    assert.equal(calls, 0);
    assert.equal(pending.length, 1);
    pending[0]!();
    assert.equal(calls, 1);
  });

  it("drops the oldest runs and their call indexes together", () => {
    const store = createActivityStore({ runLimit: 2, schedule: (flush) => flush() });
    const first = store.recordTool(tool("a"), true)!;
    for (const id of ["b", "c"]) {
      store.noteBoundary();
      store.recordTool(tool(id), true);
    }
    assert.equal(store.getRun(first.runId), undefined);
    store.noteBoundary();
    const replay = store.recordTool(tool("a"), true)!;
    assert.notEqual(replay.runId, first.runId);
    assert.deepEqual(activityView(replay, store.getRun(replay.runId)), { kind: "row", entry: tool("a") });
  });
});
