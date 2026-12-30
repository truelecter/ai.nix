import { setTimeout as sleep } from "node:timers/promises";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import {
  ANSWERED_CONTEXT,
  AskGate,
  RESUME_CONTEXT,
  SAY_DESCRIPTION,
  SAY_RESULT,
  textBefore,
  type MessageLike,
} from "./shared/gate.ts";

// OMP runs `tool_call` hooks before the assistant message's `message_end`, and
// the event carries no message. `message_update` events do carry the partial
// message, but OMP delivers them to extensions through a queue, so the update
// holding the call can land a moment after `tool_call` fires. Wait for it
// briefly; if it never shows up, judge the call as if no reply text preceded it.
const WAIT_MS = 1000;
const POLL_MS = 10;

export default function say(pi: ExtensionAPI): void {
  let latest: MessageLike | undefined;
  let lastTurn: MessageLike | undefined;
  const gate = new AskGate();

  pi.registerTool({
    name: "say",
    label: "Say",
    description: SAY_DESCRIPTION,
    parameters: pi.zod.object({}),
    // Declared from the first request: adding a tool mid-session invalidates earlier thinking blocks.
    loadMode: "essential",
    approval: "read",
    async execute() {
      gate.sayCalled();
      return { content: [{ type: "text", text: SAY_RESULT }] };
    },
  });

  // Without `ask` (subagents, print mode) nobody reads a `say` message.
  pi.on("session_start", async () => {
    const active = pi.getActiveTools();
    if (!active.includes("ask") && active.includes("say")) {
      await pi.setActiveTools(active.filter((name) => name !== "say"));
    }
  });

  pi.on("agent_start", () => gate.runStarted());

  // `block` rather than `continue`: OMP caps `continue` at 8 per run, and a run
  // can hold more messages than that.
  pi.on("session_stop", (event) => {
    if (gate.messageWritten(event.last_assistant_message))
      return { decision: "block", reason: RESUME_CONTEXT };
  });

  pi.on("agent_end", (event) => {
    const reply = event.messages.findLast((m) => m.role === "assistant");
    if (!event.willContinue) {
      gate.runEnded(reply);
      return;
    }
    // OMP skips `session_stop` while a background job or child agent can still
    // resume the run, so the model would sit idle until that job ends.
    if (gate.messageWritten(reply) && event.awaitingAsyncWork) {
      pi.sendMessage(
        {
          customType: "say-resume",
          content: RESUME_CONTEXT,
          display: false,
          attribution: "agent",
        },
        { triggerTurn: true },
      );
    }
  });

  // A job result or a user message can start the next turn before the run
  // stops, so neither handler above sees the message.
  pi.on("turn_end", (event) => {
    lastTurn = event.message;
  });
  pi.on("turn_start", () => gate.responseStarted(lastTurn));

  pi.on("message_update", (event) => {
    if (event.message.role === "assistant") latest = event.message;
  });

  async function textBeforeCall(toolCallId: string): Promise<number> {
    const deadline = Date.now() + WAIT_MS;
    let chars = latest && textBefore(latest, toolCallId);
    while (chars === undefined && Date.now() < deadline) {
      await sleep(POLL_MS);
      chars = latest && textBefore(latest, toolCallId);
    }
    return chars ?? 0;
  }

  pi.on("tool_call", async (event) => {
    let reason: string | undefined;
    if (event.toolName === "ask")
      reason = gate.check(await textBeforeCall(event.toolCallId));
    else if (event.toolName !== "say" && gate.messageDue)
      reason = gate.checkOther(await textBeforeCall(event.toolCallId));
    if (reason) return { block: true, reason };
  });

  pi.on("tool_result", (event) => {
    if (event.toolName !== "ask" || event.isError) return;
    gate.askAnswered();
    return { additionalContext: ANSWERED_CONTEXT };
  });
}
