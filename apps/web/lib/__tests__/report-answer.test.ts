import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { runHermes, type StreamEvent } from "../hermes";
import { parseAnswer } from "../parse-answer";
import { groundReportAnswer } from "../report-answer";

const valid = "https://verified.example/study";
const invalid = "https://unverified.example/claim";
const modelHeader = { headline: "结论", sources: [{url:invalid}], paths: [{name:"路径", summary:`[参考](${invalid})`}] };
const report = '```future\n' + JSON.stringify(modelHeader) + '\n```\n\n#### 可能路径\n旧路径\n#### 观察信号\n保持信号。\n#### 失效条件\n保持条件。\n\n[伪来源](' + invalid + ')\n[真实来源](' + valid + ')';

test("only the result whitelist authorizes body sources and canonical path links", async () => {
  const prior = process.env.HERMES_URL;
  process.env.HERMES_URL = "http://fixture.invalid";
  const events: StreamEvent[] = [];
  let marked = false;
  const header = {...modelHeader, sources:[{url:valid}]};
  const stub = mock.method(globalThis,"fetch",async()=>new Response([
    {type:"text",text:"FAILED"}, {type:"text_replace",text:report},
    {type:"result",data:header}, {type:"text",text:"\nMore " + invalid}, {type:"done"},
  ].map(e=>JSON.stringify(e)).join("\n")));
  try {
    await runHermes({intent:"future",messages:[{role:"user",content:"未来如何？"}]},e=>events.push(e),{markEmit:()=>{marked=true;},emitted:()=>marked});
    const final=events.reduce((s,e)=>e.type==="text_replace"?e.text:e.type==="text"?s+e.text:s,"");
    const parsed=parseAnswer(final);
    assert.deepEqual(parsed.header?.sources?.map(s=>s.url),[valid]);
    assert.match(parsed.body,/伪来源（来源未核实）/);
    assert.match(parsed.body,/参考（来源未核实）/);
    assert.ok(parsed.body.includes(`[真实来源](${valid})`));
    assert.ok(parsed.body.includes("#### 观察信号"));
    assert.ok(parsed.body.includes("#### 失效条件"));
    assert.equal(final.includes("FAILED"),false);
    assert.deepEqual(events.slice(-3).map(e=>e.type),["text_replace","result","done"]);
    assert.equal(groundReportAnswer(final,header),final);
  } finally {stub.mock.restore();if(prior===undefined)delete process.env.HERMES_URL;else process.env.HERMES_URL=prior;}
});

test("missing result never trusts model-authored sources",()=>{
  const final=groundReportAnswer(report,null,"en");
  assert.equal(parseAnswer(final).header?.sources,undefined);
  assert.ok(final.includes("Source unverified"));
  assert.equal(parseAnswer(final).body.includes(`](${invalid})`),false);
  assert.equal(parseAnswer(final).body.includes(`](${valid})`),false);
});
