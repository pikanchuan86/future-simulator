// 大师视角:叠加到推演引擎的思维框架(女娲蒸馏,框架文件在云主机 /root/.hermes/personas/<id>.md)。
// 前端显示方法论标签,避免让用户误解为真人扮演或名人背书。
export type Persona = { id: string; label: string; hint?: string; en?: string };

export const PERSONAS: Persona[] = [
  { id: "", label: "默认推演", hint: "中立·无视角", en: "Default" },
  { id: "musk", label: "第一性原理", hint: "物理·成本", en: "First principles" },
  { id: "taleb", label: "反脆弱", hint: "尾部风险", en: "Black swans" },
  { id: "munger", label: "多元模型", hint: "护城河", en: "Mental models" },
  { id: "ilya", label: "Scaling 视角", hint: "AGI·算力", en: "AGI lens" },
  { id: "zhangyiming", label: "系统算法", hint: "反馈·终局", en: "Systems lens" },
  { id: "naval", label: "长期杠杆", hint: "复利·自由", en: "Leverage lens" },
  { id: "pg", label: "创业增长", hint: "用户·速度", en: "Startup lens" },
  { id: "jobs", label: "产品人性", hint: "体验·取舍", en: "Product lens" },
  { id: "sunyuchen", label: "叙事资本", hint: "传播·流动性", en: "Narrative lens" },
];

export const DEFAULT_PERSONA = "";

export function getPersona(id?: string): Persona {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}
