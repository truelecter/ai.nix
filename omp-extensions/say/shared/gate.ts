// On Claude Opus 5.5 (and Fable 5.x), reply text the model writes after a tool
// result and before its next tool call does not come back as a `text` block:
// the API returns it as a "progress update" `thinking` block holding a short
// summary, and gives the model its original text back on the next request. So
// an explanation written right before an `ask` call never reaches the user,
// while the model believes it did. Anthropic documents this in the Opus 5.5
// migration guide ("Text between tool calls").
//
// Text that ends a turn is always shown in full. So the model announces a
// message with `say`, writes it as its reply, and stops; the extension then
// resumes it to call `ask` or go on with its work.

/** Minimum reply text before an `ask` call, or in an unannounced final reply. */
export const MIN_TEXT_CHARS = 200;

/** Blocked `ask` calls, or responses that skip a `say` message, in a row before the gate gives up. */
export const MAX_BLOCKS_IN_A_ROW = 3;

export const SAY_DESCRIPTION = [
  "Call this first whenever the user must read a full message while you still have something to do after it, such as opening an `ask` form.",
  "It takes no text: after the call, write the message in Markdown as your normal reply and end your turn with no tool call. The user reads it in full, and you are resumed at once to go on.",
  "Without this call, a reply with no tool call ends your run: no form opens and no work continues. Text you write between tool calls may reach the user only as a short summary inside a collapsed thinking block.",
  "Always call it before explaining a question you will ask with `ask` (each question and option, with a concrete example and the trade-off); when resumed, call `ask` with short labels.",
  "Also call it before telling the user to do something right now, answering a message they sent while you work, or giving an urgent warning. Not for routine status updates or your final reply.",
].join(" ");

export const SAY_RESULT =
  "Your next response must be only the message, with no tool call in it: text next to a tool call is not shown. End your turn there; you will be resumed at once.";

export const NOT_SHOWN_REASON = [
  "Blocked: you called `say`, but the user hasn't seen your message yet. Text in the same response as a tool call isn't shown, even if your context shows it in full.",
  "Write the message again as your whole response and end your turn with no tool call. You will be resumed at once to make this call.",
].join(" ");

export const RESUME_CONTEXT = [
  "The user can read your message now. Don't repeat it.",
  "If it explained a question they haven't answered in the chat, call `ask` with short labels. Otherwise go on with your work.",
].join(" ");

// OMP stores this as a developer message, which Paseo's history shows in the
// chat unless it is a `<system-reminder>`.
export const ANSWERED_CONTEXT =
  "<system-reminder>If you have another question for the user, call `say` before you explain it. An explanation without that call ends your run and no form opens.</system-reminder>";

export const NO_EXPLANATION_REASON = [
  "Blocked: the user has no explanation for this question form yet.",
  "Text you write before a tool call can reach the user only as a short summary inside a collapsed thinking block, so it doesn't count, even if your context shows it in full.",
  "Write the full explanation now as your normal reply (each question and each option in Markdown, with a concrete example and the trade-off) and end your turn with no tool call.",
  "You will be resumed at once to call `ask` with the same short labels. Keep using the `ask` form; don't switch to a plain-text question.",
].join(" ");

interface Block {
  type?: unknown;
  text?: unknown;
  id?: unknown;
}

export interface MessageLike {
  role?: unknown;
  content?: unknown;
  stopReason?: unknown;
}

/**
 * Trimmed characters of reply text that precede the tool call, or undefined
 * when the call is not part of this message.
 */
export function textBefore(
  message: MessageLike,
  toolCallId: string,
): number | undefined {
  if (!Array.isArray(message.content)) return undefined;
  let chars = 0;
  for (const block of message.content as Block[]) {
    if (block.type === "toolCall" && block.id === toolCallId) return chars;
    if (block.type === "text" && typeof block.text === "string")
      chars += block.text.trim().length;
  }
  return undefined;
}

/** Trimmed characters of a complete reply without tool calls; 0 for any other message. */
export function finalReplyChars(message: MessageLike | undefined): number {
  if (message?.stopReason !== "stop" || !Array.isArray(message.content))
    return 0;
  let chars = 0;
  for (const block of message.content as Block[]) {
    if (block.type === "toolCall") return 0;
    if (block.type === "text" && typeof block.text === "string")
      chars += block.text.trim().length;
  }
  return chars;
}

/** Per-session state that decides whether a tool call must wait for a message to the user. */
export class AskGate {
  /** The next final reply is a message to the user, after which the model is resumed. */
  #announced = false;
  /** `say` was called in an earlier response, so this response must be the message. */
  #due = false;
  #said = false;
  #explained = false;
  #blocked = 0;
  #skipped = 0;

  /** A new agent run starts (a user prompt or a continuation). */
  runStarted(): void {
    this.#blocked = 0;
  }

  /** The model called `say`: its next reply is a message for the user. */
  sayCalled(): void {
    this.#announced = true;
    this.#said = true;
    this.#explained = false;
  }

  /** A new response starts after the response `previous`. */
  responseStarted(previous: MessageLike | undefined): void {
    this.messageWritten(previous);
    if (this.#due) this.#skipped++;
    this.#due = this.#said;
  }

  /** Whether a tool call other than `say` and `ask` needs `checkOther`. */
  get messageDue(): boolean {
    return this.#due;
  }

  /**
   * The model stopped with `reply`. True once per announced message, when the
   * reply holds it; the model should then be resumed.
   */
  messageWritten(reply: MessageLike | undefined): boolean {
    if (!this.#announced || finalReplyChars(reply) === 0) return false;
    this.#settle();
    this.#explained = true;
    return true;
  }

  /** The run ended with `reply`; a long final reply covers the next `ask`. */
  runEnded(reply: MessageLike | undefined): void {
    this.#settle();
    this.#explained = finalReplyChars(reply) >= MIN_TEXT_CHARS;
  }

  /** An `ask` form was answered; the next form needs its own explanation. */
  askAnswered(): void {
    this.#explained = false;
  }

  /**
   * Block reason for an `ask` call, or undefined to let it through.
   * `textChars` is the reply text before the call in its message.
   */
  check(textChars: number): string | undefined {
    if (
      this.#explained ||
      textChars >= MIN_TEXT_CHARS ||
      this.#blocked >= MAX_BLOCKS_IN_A_ROW
    ) {
      this.#settle();
      this.#blocked = 0;
      return undefined;
    }
    this.#announced = true;
    this.#blocked++;
    return NO_EXPLANATION_REASON;
  }

  /**
   * Block reason for any other call made while a message is due. Models whose
   * text before a tool call is shown in full pass with that text.
   */
  checkOther(textChars: number): string | undefined {
    if (!this.#due) return undefined;
    if (textChars > 0 || this.#skipped >= MAX_BLOCKS_IN_A_ROW) {
      this.#settle();
      this.#explained = textChars > 0;
      return undefined;
    }
    return NOT_SHOWN_REASON;
  }

  /** Stop waiting for a message. */
  #settle(): void {
    this.#announced = false;
    this.#said = false;
    this.#due = false;
    this.#skipped = 0;
  }
}
