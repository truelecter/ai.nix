# say (OMP extension)

Adds a `say` tool that lets the model show the user a full chat message while it still has work to do, and makes every [Oh My Pi](https://github.com/can1357/oh-my-pi) (`omp`) `ask` form come after an explanation the user can actually read.

On Claude Opus 5.5 (and Fable 5.x), reply text written after a tool result and before another tool call does not come back as a `text` block. The API returns it as a "progress update" `thinking` block holding a short summary written by another model, and hands the model its full original text on the next request. A message written mid-run, such as an explanation right before an `ask` call, therefore never reaches the user, while the model believes it did, so reminders and retries change nothing. Anthropic documents this in the Opus 5.5 migration guide ("Text between tool calls"), and AWS's Bedrock docs call it connector text summarization with no opt-out.

Text that ends a turn is always shown in full. So the model ends its turn with the message, and this extension resumes it at once to call `ask` or go on with its work. The message is a normal reply, so every host shows it as one, live and in history.

## What it does

- Registers `say` (no parameters) as an essential tool, so it is in the tool list from the first request. The model calls it, writes the message as its reply, and stops. Besides explanations before a form, it is meant for something the user must do right now, an answer to a message they sent mid-run, and urgent warnings.
- Blocks every other tool call from the next response on until the message is written: the model tends to write the message and make its next call in one response, which hides the text. A call that follows visible reply text passes (models other than Opus 5.5 and Fable 5.x), and after 3 such responses in a row the gate gives up.
- Resumes the model with a hidden message once that reply is complete (`session_stop` event, `decision: "block"`). The host sees one continuous run, so Paseo doesn't report the agent as finished in between. `decision: "block"` is used because OMP caps `continue: true` at 8 per run.
- Resumes it from `agent_end` with a hidden message that starts a turn when a background job or child agent is still running: OMP skips `session_stop` then, and the model would sit idle until the job ends.
- Checks every `ask` call (`tool_call` event). It goes through when any of these holds, and is blocked otherwise, with instructions to write the explanation and stop, after which the model is resumed the same way:
  - the last `say` message was written, and no `ask` form was answered since;
  - the same response has at least 200 characters of reply text (`text` blocks, not thinking) before the call;
  - the previous agent run ended with a final reply of at least 200 characters.
- Adds a hidden reminder to every answered form to call `say` before explaining another question. That is where the model tends to forget the call, and an explanation without it ends the run with no form.
- A failed form keeps the explanation for the re-ask; an answered one uses it up.
- After 3 blocked `ask` calls in a row within one agent run, the next one goes through anyway, so an agent that never complies doesn't loop.
- Sessions without an `ask` tool (subagents, print mode) get no `say` tool either.
- OMP runs `tool_call` hooks before `message_end` and delivers `message_update` to extensions through a queue, so the update holding the call can arrive slightly after the hook. When reply text decides, the hook waits up to 1 s for it; if it never arrives, the call is judged as if no reply text preceded it.

Each message costs one extra model call, because the model stops and is resumed.

## Install

Packaged as `pkgs.omp-extensions.say` (flake output `omp-extension-say`). Enable it through the Home Manager module; OMP loads it on the next session start:

```nix
programs.oh-my-pi.extensions = [pkgs.omp-extensions.say];
```

## Smoke test

`ask` needs a UI, so it is missing in `--print` and plain `--mode rpc`. Use `--mode rpc-ui`, load the extension with `-e`, and answer `extension_ui_request` `form` frames with `{"type":"extension_ui_response","id":...,"data":{"<name>":"<value>"}}`. Send a `prompt` that makes the model call a tool first (for example read a file), then explain options and ask. Expected with Opus 5.5: a `say` call, an assistant message with the explanation as `text` and `stopReason: "stop"`, an `agent_end` with `isTerminal: false`, then an `ask` call and its `form` request. Repeat with open todo items, with a background job running, with a message that needs no form (the model must go on working after it), with a message sent through the `steer` command mid-run, and with a prompt that tells the model to call `ask` right away ("Blocked: the user has no explanation...").

## Layout

- `index.ts`: the extension: registers `say`, tracks the streamed message, wires the gate to `tool_call`, `tool_result`, `turn_start`/`turn_end`, `session_stop`, and `agent_start`/`agent_end`.
- `shared/gate.ts`: pure logic (reply text before a call, final reply text, tool and block texts, the `AskGate` state), tested.
- `types/omp.d.ts`: minimal types for the parts of OMP's extension API used here. OMP provides `@oh-my-pi/pi-coding-agent` at runtime, so it is not installed.

## Develop

`nix build .#omp-extension-say` runs the tests. Type checks, from this folder:

```sh
bun install
bun run typecheck
bun run test
```
