import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { supabase } from "../supabase";
import { loadMessages, saveMessage, syncLocalChat } from "../db";
import { upsertLocalChat } from "../local-chats";

test("explicit local import is idempotent, owner scoped, and excludes incomplete replies", async () => {
  const calls: { table: string; rows: Record<string, unknown> | Record<string, unknown>[] }[] = [];
  const stub = mock.method(supabase, "from", (table: string) => ({
    upsert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
      calls.push({ table, rows });
      return { error: null };
    },
  }));
  try {
    const chat = upsertLocalChat([], "local-example", [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "incomplete", error: "stopped" },
      { role: "user", content: "Retry" },
      { role: "assistant", content: "Completed" },
    ])[0];
    assert.equal(await syncLocalChat("owner-a", chat), true);
    assert.equal(await syncLocalChat("owner-a", chat), true);
    assert.equal(await syncLocalChat("owner-b", chat), true);
    assert.deepEqual(calls[0], calls[2]);
    assert.deepEqual(calls[1], calls[3]);
    assert.notEqual((calls[0].rows as Record<string, unknown>).id, (calls[4].rows as Record<string, unknown>).id);
    const rows = calls[1].rows as Record<string, unknown>[];
    assert.equal(rows.length, 3);
    assert.ok(rows.every(row => row.user_id === "owner-a" && row.content !== "incomplete"));
    assert.equal(chat.messages.length, 4);
  } finally { stub.mock.restore(); }
});

test("failed local import reports failure without discarding its local copy", async () => {
  const stub = mock.method(supabase, "from", () => ({ upsert: async () => ({ error: { message: "offline" } }) }));
  try {
    const chat = upsertLocalChat([], "local-example", [{ role: "user", content: "Hello" }])[0];
    assert.equal(await syncLocalChat("owner-a", chat), false);
    assert.equal(chat.messages[0].content, "Hello");
  } finally { stub.mock.restore(); }
});

test("cloud writes and reads retain intent without a database migration", async () => {
  let stored: Record<string, unknown> = {};
  const stub = mock.method(supabase, "from", () => ({
    insert: async (row: Record<string, unknown>) => { stored = row; return { error: null }; },
    update: () => ({ eq: async () => ({ error: null }) }),
    select: () => ({ eq: () => ({ order: async () => ({ data: [stored], error: null }) }) }),
  }));
  try {
    await saveMessage("owner", "conversation", { role: "assistant", content: "Rewritten answer", intent: "normal" });
    assert.equal(stored.content, "<!-- jianlian-intent:normal -->\nRewritten answer");
    assert.equal(stored.intent, undefined);
    const messages = await loadMessages("conversation");
    assert.equal(messages[0].content, "Rewritten answer");
    assert.equal(messages[0].intent, "normal");
    const chat = upsertLocalChat([], "local-test", [{ role: "user", content: "Forecast" }, { role: "assistant", content: "A forecast", intent: "future" }])[0];
    const upserts: Record<string, unknown>[][] = [];
    stub.mock.restore();
    const upload = mock.method(supabase, "from", () => ({ upsert: async (rows: Record<string, unknown>[]) => { upserts.push(rows); return { error: null }; } }));
    try {
      assert.equal(await syncLocalChat("owner", chat), true);
      assert.equal(upserts[1][1].content, "<!-- jianlian-intent:future -->\nA forecast");
    } finally { upload.mock.restore(); }
  } finally { stub.mock.restore(); }
});
