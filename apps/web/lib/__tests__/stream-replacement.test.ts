import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { runHermes, type StreamEvent } from "../hermes";

test("BFF forwards empty and nonempty replacements without appending failed drafts", async () => {
  const prior = process.env.HERMES_URL;
  process.env.HERMES_URL = "http://fixture.invalid";
  const events: StreamEvent[] = [];
  let marked = false;
  const stub = mock.method(globalThis, "fetch", async () => new Response([
    { type: "text", text: "FAILED" }, { type: "text_replace", text: "" },
    { type: "text", text: "SUCCESS" }, { type: "done", text: "" },
  ].map(e => JSON.stringify(e)).join("\n")));
  try {
    await runHermes({ intent: "normal", messages: [{ role: "user", content: "hello" }] }, e => events.push(e), {
      markEmit: () => { marked = true; }, emitted: () => marked,
    });
    assert.deepEqual(events.map(e => [e.type, e.text]), [
      ["text", "FAILED"], ["text_replace", ""], ["text", "SUCCESS"], ["done", ""],
    ]);
    const final = events.reduce((s, e) => e.type === "text_replace" ? e.text : e.type === "text" ? s + e.text : s, "");
    assert.equal(final, "SUCCESS");
  } finally {
    stub.mock.restore();
    if (prior === undefined) delete process.env.HERMES_URL;
    else process.env.HERMES_URL = prior;
  }
});
