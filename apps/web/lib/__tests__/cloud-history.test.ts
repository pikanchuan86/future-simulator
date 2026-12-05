import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { supabase } from "../supabase";
import { listRecords, syncLocalChat } from "../db";
import { reconcileCloudRecords } from "../records";
import { upsertLocalChat } from "../local-chats";

test("repeat import preserves message times and cloud continuation ordering", async () => {
  const rows = new Map<string, Record<string, unknown>>();
  const stub = mock.method(supabase, "from", (table: string) => ({
    upsert: async (input: Record<string, unknown> | Record<string, unknown>[], options: {ignoreDuplicates?: boolean}) => {
      for (const row of Array.isArray(input) ? input : [input]) {
        const key = `${table}:${row.id}`;
        if (!rows.has(key) || !options?.ignoreDuplicates) rows.set(key, row);
      }
      return {error:null};
    },
  }));
  try {
    const chat = { id:"local-order", title:"U1", updated_at:"2026-10-01T00:00:00.000Z", messages:[
      {role:"user" as const,content:"U1"},{role:"assistant" as const,content:"A1"},
    ]};
    await syncLocalChat("owner", chat);
    const initial = [...rows.values()].filter(r=>r.role);
    rows.set("messages:U2", {role:"user",content:"U2",created_at:"2026-10-02T00:00:00.000Z"});
    rows.set("messages:A2", {role:"assistant",content:"A2",created_at:"2026-10-02T00:00:01.000Z"});
    await syncLocalChat("owner", {...chat,updated_at:"2026-10-03T00:00:00.000Z"});
    const all = [...rows.values()].filter(r=>r.role).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
    assert.deepEqual(all.map(r=>r.content),["U1","A1","U2","A2"]);
    assert.deepEqual(all.slice(0,2),initial);
    const first = upsertLocalChat([chat],chat.id,chat.messages)[0];
    const again = upsertLocalChat([first],chat.id,first.messages)[0];
    assert.deepEqual(again.messages.map(m=>m.created_at), first.messages.map(m=>m.created_at));
  } finally {stub.mock.restore();}
});

test("deleted cloud cache is removed while genuinely pending and local records survive", () => {
  const cached = [{id:"deleted",cloudState:"synced" as const},{id:"existing"},{id:"pending",cloudState:"pending" as const},{id:"local",cloudState:"local" as const}];
  assert.deepEqual(reconcileCloudRecords(cached,[{id:"existing"}]).map(r=>r.id).sort(),["existing","local","pending"]);
});

test("slow refresh does not discard a newly saved record absent from its older snapshot", () => {
  const current = [{id:"old-deleted",createdAt:100,cloudState:"synced" as const},{id:"just-saved",createdAt:300,cloudState:"synced" as const}];
  assert.deepEqual(reconcileCloudRecords(current,[],200).map(r=>r.id),["just-saved"]);
});

test("record refresh reads beyond 200 and treats errors as failure, not an empty database", async () => {
  let fail = false;
  const requested: number[] = [];
  const stub = mock.method(supabase,"from",()=>({select:()=>({order:()=>({order:()=>({range:async (start:number)=>{
    requested.push(start);
    return fail ? {data:null,error:{message:"offline"}} : {data:Array.from({length:start===0?200:3},(_,i)=>({id:String(start+i)})),error:null};
  }})})})}));
  try {
    assert.equal((await listRecords()).length,203);
    assert.deepEqual(requested,[0,200]);
    fail=true;
    await assert.rejects(listRecords(),/could not be loaded/);
  } finally {stub.mock.restore();}
});
