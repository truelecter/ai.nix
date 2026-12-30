import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AskGate,
  MAX_BLOCKS_IN_A_ROW,
  MIN_TEXT_CHARS,
  NOT_SHOWN_REASON,
  NO_EXPLANATION_REASON,
  finalReplyChars,
  textBefore,
} from "./gate.ts";

const explanation = "x".repeat(MIN_TEXT_CHARS);
const call = (id: string) => ({
  type: "toolCall",
  id,
  name: "ask",
  arguments: {},
});
const reply = (text: string, stopReason = "stop") => ({
  role: "assistant",
  stopReason,
  content: [{ type: "text", text }],
});

test("reply text counts only before the call, trimmed, and thinking never counts", () => {
  const padded = `\n\n${"y".repeat(MIN_TEXT_CHARS - 1)}   \n`;
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: explanation },
      { type: "text", text: padded },
      call("a"),
      { type: "text", text: explanation },
    ],
  };
  assert.equal(textBefore(message, "a"), MIN_TEXT_CHARS - 1);
  assert.equal(textBefore(message, "b"), undefined, "call not in this message");
});

test("only a complete reply without tool calls counts as a final reply", () => {
  assert.equal(finalReplyChars(reply(" abc \n")), 3);
  assert.equal(finalReplyChars(reply(explanation, "error")), 0);
  assert.equal(finalReplyChars(reply(explanation, "aborted")), 0);
  assert.equal(
    finalReplyChars({
      stopReason: "stop",
      content: [{ type: "text", text: explanation }, call("a")],
    }),
    0,
  );
  assert.equal(
    finalReplyChars({
      stopReason: "stop",
      content: [{ type: "thinking", thinking: explanation }],
    }),
    0,
  );
  assert.equal(finalReplyChars(undefined), 0);
});

test("an announced message resumes once and covers one ask", () => {
  const gate = new AskGate();
  gate.sayCalled();
  assert.equal(gate.messageWritten(reply("Short but announced.")), true);
  assert.equal(
    gate.messageWritten(reply("Short but announced.")),
    false,
    "session_stop and agent_end both report the same reply",
  );
  assert.equal(gate.check(0), undefined);
  gate.askAnswered();
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
});

test("a failed attempt at the message keeps waiting for the retry", () => {
  const gate = new AskGate();
  gate.sayCalled();
  assert.equal(gate.messageWritten(reply("Half an ex", "error")), false);
  assert.equal(gate.messageWritten(reply(explanation)), true);
});

test("a reply that was not announced never resumes the model", () => {
  const gate = new AskGate();
  assert.equal(gate.messageWritten(reply(explanation)), false);
});

test("a blocked ask counts as the announcement", () => {
  const gate = new AskGate();
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
  assert.equal(gate.messageWritten(reply(explanation)), true);
  assert.equal(gate.check(0), undefined);
});

test("ask in the same response as say is blocked", () => {
  const gate = new AskGate();
  gate.sayCalled();
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
});

test("enough reply text before the call lets it through and drops the announcement", () => {
  const gate = new AskGate();
  gate.sayCalled();
  assert.equal(gate.check(MIN_TEXT_CHARS), undefined);
  assert.equal(gate.messageWritten(reply("Done.")), false);
  gate.askAnswered();
  assert.equal(gate.check(MIN_TEXT_CHARS - 1), NO_EXPLANATION_REASON);
});

test("a cancelled form keeps the explanation for the re-ask", () => {
  const gate = new AskGate();
  gate.sayCalled();
  gate.messageWritten(reply(explanation));
  assert.equal(gate.check(0), undefined);
  // no askAnswered(): the ask failed or was cancelled
  assert.equal(gate.check(0), undefined);
});

test("a long final reply covers the first ask of the next run only", () => {
  const gate = new AskGate();
  gate.runEnded(reply(explanation));
  gate.runStarted();
  assert.equal(gate.check(0), undefined);
  gate.askAnswered();
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
});

test("an announcement or message no ask used ends with the run", () => {
  const gate = new AskGate();
  gate.sayCalled();
  gate.runEnded(reply("", "aborted"));
  assert.equal(gate.messageWritten(reply(explanation)), false);
  gate.sayCalled();
  gate.messageWritten(reply(explanation));
  gate.runEnded(reply("Done."));
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
});

test("after the cap one bare ask goes through, then enforcement resumes", () => {
  const gate = new AskGate();
  for (let i = 0; i < MAX_BLOCKS_IN_A_ROW; i++)
    assert.ok(gate.check(0), `block ${i + 1}`);
  assert.equal(gate.check(0), undefined);
  assert.ok(gate.check(0));
});

test("a passing ask and a new run both reset the block count", () => {
  const gate = new AskGate();
  for (let i = 0; i < MAX_BLOCKS_IN_A_ROW - 1; i++) gate.check(0);
  gate.check(MIN_TEXT_CHARS);
  for (let i = 0; i < MAX_BLOCKS_IN_A_ROW; i++)
    assert.ok(gate.check(0), `after pass, block ${i + 1}`);
  gate.runStarted();
  assert.ok(
    gate.check(0),
    "new run blocks again instead of passing on the cap",
  );
});

test("other calls are blocked from the response after say until the message is written", () => {
  const gate = new AskGate();
  gate.responseStarted(undefined);
  gate.sayCalled();
  assert.equal(gate.messageDue, false, "calls next to `say` itself pass");
  gate.responseStarted({ stopReason: "toolUse", content: [call("say")] });
  assert.equal(gate.messageDue, true);
  assert.equal(gate.checkOther(0), NOT_SHOWN_REASON);
  assert.equal(gate.checkOther(0), NOT_SHOWN_REASON, "parallel calls too");
  gate.responseStarted({ stopReason: "toolUse", content: [call("bash")] });
  assert.equal(gate.messageWritten(reply("Press the button now.")), true);
  assert.equal(gate.messageDue, false);
});

test("reply text before another call counts as the message", () => {
  const gate = new AskGate();
  gate.sayCalled();
  gate.responseStarted(undefined);
  assert.equal(gate.checkOther(5), undefined);
  assert.equal(gate.messageDue, false);
  assert.equal(gate.messageWritten(reply("Done.")), false);
});

test("a message written before a job result restarts the loop is not resumed again", () => {
  const gate = new AskGate();
  gate.sayCalled();
  gate.responseStarted(reply("Answer to your question."));
  assert.equal(gate.messageDue, false);
  assert.equal(gate.messageWritten(reply("Final report.")), false);
});

test("the gate gives up on a message after the cap", () => {
  const gate = new AskGate();
  gate.sayCalled();
  for (let i = 0; i < MAX_BLOCKS_IN_A_ROW; i++) {
    gate.responseStarted(undefined);
    assert.equal(gate.checkOther(0), NOT_SHOWN_REASON, `response ${i + 1}`);
  }
  gate.responseStarted(undefined);
  assert.equal(gate.checkOther(0), undefined);
  assert.equal(gate.messageWritten(reply("Final report.")), false);
});

test("a new say drops the explanation an earlier one left", () => {
  const gate = new AskGate();
  gate.sayCalled();
  gate.messageWritten(reply("Heads-up."));
  gate.sayCalled();
  assert.equal(gate.check(0), NO_EXPLANATION_REASON);
});
