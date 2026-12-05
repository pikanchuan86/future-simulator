export type LocalMessage = { id?: string; created_at?: string; role: "user" | "assistant"; content: string; error?: string; intent?: "future" | "normal" };
export type LocalChat = { id: string; title: string; created_at?: string; updated_at: string; messages: LocalMessage[] };
export const LOCAL_CHATS_KEY = "jl_chats_anon_v1";

const unsavedChats = new Map<string, LocalChat | null>();
function withUnsaved(chats: LocalChat[]): LocalChat[] {
  const merged = new Map(chats.map(chat => [chat.id, chat]));
  for (const [id, chat] of unsavedChats) {
    if (chat) merged.set(id, chat);
    else merged.delete(id);
  }
  return [...merged.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function readLocalChats(): LocalChat[] {
  try { return withUnsaved(parseLocalChats(localStorage.getItem(LOCAL_CHATS_KEY))); }
  catch { return withUnsaved([]); }
}

/** Always derive a write from storage, preserving only failed changes in memory. */
export function updateLocalChats(update: (latest: LocalChat[]) => LocalChat[]): LocalChat[] {
  let stored: LocalChat[] = [];
  let readFailed = false;
  try { stored = parseLocalChats(localStorage.getItem(LOCAL_CHATS_KEY)); }
  catch { readFailed = true; }
  const latest = withUnsaved(stored);
  const chats = update(latest);
  for (const chat of latest) if (!chats.some(next => next.id === chat.id)) unsavedChats.set(chat.id, null);
  for (const chat of chats) if (latest.find(old => old.id === chat.id) !== chat) unsavedChats.set(chat.id, chat);
  if (readFailed) throw new Error("Local history could not be read");
  localStorage.setItem(LOCAL_CHATS_KEY, JSON.stringify(chats));
  unsavedChats.clear();
  return chats;
}

export function parseLocalChats(raw: string | null): LocalChat[] {
  try {
    const data: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(data)) return [];
    return data.filter((c): c is LocalChat => Boolean(c && typeof c.id === "string" &&
      typeof c.title === "string" && typeof c.updated_at === "string" && Array.isArray(c.messages) &&
      c.messages.every((m: LocalMessage) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string" &&
        (m.intent === undefined || m.intent === "normal" || m.intent === "future"))));
  } catch { return []; }
}

export function upsertLocalChat(chats: LocalChat[], id: string, messages: LocalMessage[]): LocalChat[] {
  const title = messages.find(m => m.role === "user")?.content.slice(0, 80) || "";
  if (!title) return chats;
  const previous = chats.find(chat => chat.id === id);
  const created_at = previous?.created_at || previous?.updated_at || new Date().toISOString();
  return [{ id, title, created_at, updated_at: new Date().toISOString(),
    messages: messages.map(({ id, role, content, error, intent, created_at: time }, index) => ({ id, role, content,
      created_at: time || previous?.messages[index]?.created_at || new Date(Date.parse(created_at) + index).toISOString(),
      ...(error ? { error } : {}), ...(intent ? { intent } : {}) })) },
    ...chats.filter(c => c.id !== id)];
}
