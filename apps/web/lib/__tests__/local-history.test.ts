import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCAL_CHATS_KEY, readLocalChats, updateLocalChats, upsertLocalChat } from "../local-chats";

test("stopping or deleting from an older tab preserves chats saved by another tab", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map<string, string>();
  let full = false;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (full) throw new Error("quota"); data.set(key, value); },
  } });
  try {
    const messages = [{ role: "user" as const, content: "A" }];
    const tabA = updateLocalChats(latest => upsertLocalChat(latest, "local-a", messages));
    updateLocalChats(latest => upsertLocalChat(latest, "local-b", [{ role: "user", content: "B" }]));
    assert.equal(tabA.length, 1, "the first tab deliberately still has a stale view");
    const stopped = updateLocalChats(latest => upsertLocalChat(latest, "local-a", [
      ...messages, { role: "assistant", content: "partial", error: "stopped" },
    ]));
    assert.deepEqual(new Set(stopped.map(c => c.id)), new Set(["local-a", "local-b"]));
    updateLocalChats(latest => latest.filter(c => c.id !== "local-a"));
    assert.deepEqual(readLocalChats().map(c => c.id), ["local-b"]);
    full = true;
    assert.throws(() => updateLocalChats(latest => upsertLocalChat(latest, "local-c", [
      { role: "user", content: "C" }, { role: "assistant", content: "Complete answer kept in memory" },
    ])), /quota/);
    assert.equal(readLocalChats().find(c => c.id === "local-c")?.messages.length, 2);
    full = false;
    updateLocalChats(latest => latest);
    assert.ok(data.get(LOCAL_CHATS_KEY)?.includes("Complete answer kept in memory"));
    assert.ok(data.get(LOCAL_CHATS_KEY)?.includes('"B"'));
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
