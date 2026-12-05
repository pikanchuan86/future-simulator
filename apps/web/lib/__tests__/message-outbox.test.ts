import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { supabase } from "../supabase";
import { saveMessage } from "../db";
import { deleteConversationWithPending, deliverMessage, pendingMessages, queueMessage, type PendingMessage } from "../message-outbox";

function storage() {
  const data = new Map<string, string>();
  return { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); }, clear: () => data.clear() };
}
function entry(owner: string, id = "message"): PendingMessage {
  return { owner, conversationId: "conversation", message: { id, role: "assistant", content: "Completed answer",
    intent: "normal", created_at: "2026-10-30T09:00:00.000Z" } };
}

test("insert errors are explicit, metadata errors report separately", async () => {
  let failInsert = true;
  let updates = 0;
  const stub = mock.method(supabase, "from", () => ({
    insert: async () => ({ error: failInsert ? { message: "RLS denied" } : null }),
    update: () => ({ eq: async () => { updates++; return { error: { message: "offline" } }; } }),
  }));
  try {
    await assert.rejects(saveMessage("owner", "conversation", { role: "user", content: "question" }), /could not be saved/);
    assert.equal(updates, 0);
    failInsert = false;
    assert.equal(await saveMessage("owner", "conversation", { role: "user", content: "question" }), false);
    assert.equal(updates, 1);
  } finally { stub.mock.restore(); }
});

test("failed saves survive reload storage, stay owner scoped, retry with stable identity and ordering", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = storage();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
  const rows = new Map<string, Record<string, unknown>>();
  let offline = true;
  let metadataOffline = false;
  const stub = mock.method(supabase, "from", () => ({
    upsert: async (row: Record<string, unknown>, options: { ignoreDuplicates: boolean }) => {
      assert.equal(options.ignoreDuplicates, true);
      if (offline) return { error: { message: "network" } };
      if (!rows.has(String(row.id))) rows.set(String(row.id), row);
      return { error: null };
    },
    update: () => ({ eq: async () => ({ error: metadataOffline ? { message: "metadata failed" } : null }) }),
  }));
  try {
    const a = entry("outbox-owner-a");
    const b = entry("outbox-owner-b");
    assert.equal(queueMessage(a), true);
    assert.equal(queueMessage(b), true);
    assert.equal(await deliverMessage(a), false);
    assert.deepEqual(pendingMessages(a.owner), [a]);
    assert.deepEqual(pendingMessages(b.owner), [b]);
    const reloaded = { ...a, message: { ...a.message, id: "from-storage" } };
    store.setItem(`jl_message_outbox_v1:${a.owner}:from-storage`, JSON.stringify(reloaded));
    assert.equal(pendingMessages(a.owner).length, 2);
    offline = false;
    metadataOffline = true;
    assert.equal(await deliverMessage(a), false);
    assert.equal(rows.size, 1);
    metadataOffline = false;
    assert.equal(await deliverMessage(a), true);
    assert.equal(rows.size, 1, "metadata retry never inserts a second message");
    assert.equal(rows.get("message")?.created_at, a.message.created_at);
    assert.equal(rows.get("message")?.content, "<!-- jianlian-intent:normal -->\nCompleted answer");
    assert.deepEqual(pendingMessages(a.owner), [reloaded]);
    assert.deepEqual(pendingMessages(b.owner), [b]);
    await deliverMessage(reloaded);
    await deliverMessage(b);
  } finally {
    stub.mock.restore();
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("deleting waits for an active delivery and rejects a stale retry batch", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage() });
  const pending = { ...entry("outbox-delete-owner"), title: "A new conversation" };
  const rows = new Set<string>();
  let release!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const began = new Promise<void>(resolve => { started = resolve; });
  const stub = mock.method(supabase, "from", (table: string) => ({
    upsert: async () => { if (table === "conversations") { started(); await waiting; } rows.add(table); return { error: null }; },
    update: () => ({ eq: async () => ({ error: null }) }),
    delete: () => ({ eq: async () => { rows.clear(); return { error: null }; } }),
  }));
  try {
    queueMessage(pending);
    const delivery = deliverMessage(pending);
    await began;
    const deletion = deleteConversationWithPending(pending.owner, pending.conversationId);
    release();
    await delivery;
    assert.equal(await deletion, true);
    assert.equal(await deliverMessage(pending), false);
    assert.equal(rows.size, 0);
    assert.equal(pendingMessages(pending.owner).length, 0);
  } finally {
    stub.mock.restore();
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("answers completed during a failed deletion retain a retryable copy", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage() });
  const pending = entry("outbox-delete-failure-owner");
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let writes = 0;
  let offline = true;
  const stub = mock.method(supabase, "from", () => ({
    upsert: async () => { writes++; return { error: offline ? { message: "offline" } : null }; },
    update: () => ({ eq: async () => ({ error: null }) }),
    delete: () => ({ eq: async () => { await waiting; return { error: { message: "offline" } }; } }),
  }));
  try {
    const deletion = deleteConversationWithPending(pending.owner, pending.conversationId);
    assert.equal(queueMessage(pending), true);
    const delivery = deliverMessage(pending);
    release();
    assert.equal(await deletion, false);
    assert.equal(await delivery, false);
    assert.deepEqual(pendingMessages(pending.owner), [pending]);
    offline = false;
    assert.equal(await deliverMessage(pending), true);
    assert.equal(writes, 2);
    assert.equal(pendingMessages(pending.owner).length, 0);
  } finally {
    stub.mock.restore();
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("storage quota failure is reported while preserving a retryable in-memory copy", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("quota"); } });
  try {
    const pending = entry("outbox-quota-owner");
    assert.equal(queueMessage(pending), false);
    assert.deepEqual(pendingMessages(pending.owner), [pending]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
