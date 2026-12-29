# Apple on-device text helper

GlintApple uses the default on-device system language model on Apple silicon with macOS 26 or newer. Build with the matching Xcode 26 or newer toolchain and macOS SDK. The helper checks actual model availability. Older systems, Intel builds, and builds without the framework return an unavailable status. The executable can run on a lower macOS deployment target because it weak-links the model framework.

Build and check from the project root.

```sh
out="$(mktemp -d)"
src=tools/hybrid/mac/local/GlintApple.swift
xcrun swiftc -swift-version 5 -O -parse-as-library -target arm64-apple-macosx13.3 "$src" -o "$out/glint-apple"
python3 tools/hybrid/mac/local/check.py "$out/glint-apple"
xcrun swiftc -swift-version 5 -O -parse-as-library -target arm64-apple-macosx13.3 -D GLINT_NO_MODEL "$src" -o "$out/stub"
python3 tools/hybrid/mac/local/check.py "$out/stub" --stub
```

The Python checks need no packages or model generation. Use an x86_64 target to build the Intel fallback. Packaging code should sign the helper as nested code before signing the app.

## Pipe contract

Write one UTF-8 JSON object and LF to stdin. Read one JSON object and LF from stdout before sending another. Keep the process alive to avoid repeated launches. Closing stdin ends the process after complete records finish. It discards any unterminated final record.

```json
{"id":"probe","check":true}
{"id":42,"system":"Answer briefly.","text":"What is a menu?"}
```

Responses echo the ID and include exactly one of `available` (boolean), `text` (string) or `error` (short code). IDs are integers from 0 to 9007199254740991 or 1–64 ASCII characters matching `[A-Za-z0-9._:-]+`. Invalid IDs, malformed JSON and overlong lines return a null ID. Require the exact expected ID.

| Limit | Maximum |
| --- | ---: |
| Request or response excluding LF | 16,384 UTF-8 bytes |
| System instructions | 3,072 UTF-8 bytes |
| Input text or response text | 8,192 UTF-8 bytes each |
| Generated response | 192 tokens |

Both strings are required. Input text must contain non-whitespace characters. Neither string may contain NUL. System instructions may be empty. Byte limits do not guarantee that the model's token context will fit. Errors are `invalid_request`, `request_too_large`, `unavailable`, `generation_failed`, `cancelled`, `empty_response` and `response_too_large`.

## Control and privacy

Each request starts a fresh model session with greedy sampling and no tools. The helper reads only its stdin, writes no prompt logs and has no remote fallback. Send only the minimum permitted plain text. Keep trusted instructions separate from untrusted app content. Model responses are untrusted proposals. Validate actions and check the current screen state and user approval in the caller.

Use a bounded reader, a deadline and an independent stop path. On cancellation, timeout, invalid framing or a stale ID, discard the reply, terminate the process and wait for it to exit. Restart only for a new authorized request. Keep inference off the motion and input threads.

## JavaScript bridge

The trusted host can use `require('./providers/apple').createApple()` or `require('./providers').createProvider({kind:'apple'})` from the project root. Keep one instance for the offline UI. In the packaged Mac host, the adapter resolves the regular file `glint-apple` beside `process.execPath`. The app must package and sign this sibling. The adapter rejects a symbolic link. Configuration cannot replace the helper, set a shell, supply arguments, inject environment variables or select a remote endpoint.

```js
const { createApple } = require('./providers/apple');
const local = createApple({ timeoutMs: 12000 });
async function suggest(text, signal) {
  if (!await local.available({ signal })) return null;
  const answer = await local.ask({
    system: 'Suggest one next step. Ask for clarification if there is any ambiguity.',
    text, signal, timeoutMs: 8000,
  });
  return answer.text;
}
```

Only send text specifically approved for this local request. Separate trusted instructions from a goal or visible labels supplied as data. Display returned text as an untrusted suggestion. Require independent target validation and confirmation for consequential actions. Never interpret a plain-text answer as authorization. In particular, when identical targets lack distinguishing evidence, ask the user which one they mean.

- `available({signal, timeoutMs})` asks the helper for the actual model status. A missing helper, unsupported platform or unavailable model yields false. A check does not perform inference.
- `ask({system, text, signal, timeoutMs, onDelta})` sends one fresh request. The system string defaults to empty. The result contains `text`, `ms`, `model: 'apple-on-device'`, `toolCalls: []`, `usage: null` and `finish: 'stop'`. The optional callback receives the full answer once. Generation is greedy with the fixed Swift response cap. Caller sampling options do not change it.
- `complete({messages, signal, timeoutMs, onDelta})` accepts up to 16 messages with string or plain text parts. System messages must precede all user and assistant turns. The last turn must be a user. An explicit multi-turn transcript is serialized in the user field. The helper retains no chat state. Requests containing tools or image parts are rejected.
- One active request and up to two waiting requests share one worker. The default 12-second deadline includes queue time. The maximum is 30 seconds. The helper closes after 30 seconds idle. A queued abort removes only that request. An active abort terminates the child. No prompt is replayed.
- Pass an `AbortSignal` for a single request. On takeover, call `await local.cancel()` to invalidate all requests and stop the process. On shutdown call `await local.close()` to stop it permanently. Both yield true after confirmed shutdown or false if confirmation is still pending after 1.5 seconds. The next worker cannot start before the old one closes.
- A `ProviderError` exposes a bounded code such as `busy`, `aborted`, `timeout`, `closed`, `protocol`, `unavailable`, `unsupported` or one of the Swift validation and generation codes. Errors exclude prompt, answer, stderr and filesystem details. Keep local-only tasks on this provider and handle failure in the host without an automatic cloud fallback.

## Verification

Run the offline fixture suite from the project root.

```sh
node --test test/app-apple.test.js
```

This suite uses fake process responses, including an isolated host beneath the project's actual JavaScript compatibility shim. It does not open the model or any UI.

For a real local run, use a private copy of a working Node installation with a copy of the signed Mac helper beside its executable. Keep the installation's usual dynamic library layout. Do not change the installed app or system Node. This opt-in runner uses only fixed fictional tasks.

```sh
"$private_bin/node" test/app-apple-choices.js --synthetic
```

The runner measures one availability check, a separate warm-up and 24 first answers. It reports exact trimmed letter matches, errors and nearest-rank elapsed percentiles. The JSON includes those fictional prompts and replies for audit. This exercise measures text-only control selection. It does not exercise live input, vision, voice or end-to-end app automation.
