import { deleteConversation, ensureConversation, saveMessage, type MsgRow } from "./db";

export type PendingMessage = {
  owner: string;
  conversationId: string;
  title?: string;
  message: MsgRow & { id: string; created_at: string };
};
const PREFIX = "jl_message_outbox_v1:";
const memory = new Map<string, PendingMessage>();
const keyOf = (entry: PendingMessage) => `${PREFIX}${entry.owner}:${entry.message.id}`;
const deletions = new Set<string>();
const deleted = new Set<string>();
const operations = new Map<string, Promise<unknown>>();
const conversationKey = (owner: string, id: string) => `${owner}:${id}`;

function serial<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const next = (operations.get(key) || Promise.resolve()).catch(() => {}).then(operation);
  operations.set(key, next);
  void next.finally(() => { if (operations.get(key) === next) operations.delete(key); }).catch(() => {});
  return next;
}

/** One storage key per message avoids one tab overwriting another tab's queue. */
export function queueMessage(entry: PendingMessage): boolean {
  const key = keyOf(entry);
  if (deleted.has(conversationKey(entry.owner, entry.conversationId))) return false;
  try {
    localStorage.setItem(key, JSON.stringify(entry));
    memory.delete(key);
    return true;
  } catch { memory.set(key, entry); return false; }
}

export function pendingMessages(owner: string): PendingMessage[] {
  const entries = new Map([...memory].filter(([, entry]) => entry.owner === owner));
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(`${PREFIX}${owner}:`)) continue;
      try {
        const entry = JSON.parse(localStorage.getItem(key) || "null") as PendingMessage;
        if (entry?.owner === owner && typeof entry.conversationId === "string" &&
            typeof entry.message?.id === "string" && typeof entry.message.content === "string" &&
            ["user", "assistant"].includes(entry.message.role) &&
            typeof entry.message.created_at === "string" && keyOf(entry) === key) entries.set(key, entry);
      } catch { /* A malformed entry must not hide other recoverable messages. */ }
    }
  } catch { /* Keep the current page's in-memory copy if storage is unavailable. */ }
  return [...entries.values()].sort((a, b) => a.message.created_at.localeCompare(b.message.created_at));
}

export function discardPendingConversation(owner: string, conversationId: string) {
  for (const entry of pendingMessages(owner).filter(e => e.conversationId === conversationId)) {
    localStorage.removeItem(keyOf(entry));
    memory.delete(keyOf(entry));
  }
}

export async function deliverMessage(entry: PendingMessage): Promise<boolean> {
  const key = conversationKey(entry.owner, entry.conversationId);
  return serial(key, async () => {
    if (deletions.has(key) || !pendingMessages(entry.owner).some(e => keyOf(e) === keyOf(entry))) return false;
    try {
      if (entry.title !== undefined) await ensureConversation(entry.owner, entry.conversationId, entry.title);
      if (!await saveMessage(entry.owner, entry.conversationId, entry.message)) return false;
      // Retain the entry if cleanup fails; its stable id makes another delivery safe.
      localStorage.removeItem(keyOf(entry));
      memory.delete(keyOf(entry));
      return true;
    } catch { return false; }
  });
}

/** Delete after any in-flight delivery, and reject stale queued retries. */
export async function deleteConversationWithPending(owner: string, id: string): Promise<boolean> {
  const key = conversationKey(owner, id);
  deletions.add(key);
  return serial(key, async () => {
    try {
      if (!await deleteConversation(id)) { deletions.delete(key); return false; }
      deleted.add(key);
      discardPendingConversation(owner, id);
      return true;
    } catch {
      if (!deleted.has(key)) deletions.delete(key);
      return false;
    }
  });
}
