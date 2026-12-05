export type QuestionKind = "future" | "normal";

export type RiskKind =
  | "education"
  | "investment"
  | "medical"
  | "legal"
  | "local"
  | "news"
  | "minor"
  | "sensitive";

const FUTURE_RE =
  /未来|会怎|怎么变|怎样变|如何演|走向|演化|演变|趋势|前景|前途|会不会|多少年|十年|年后|以后|将来|长期|崛起|衰落|消亡|消失|灭亡|结局|命运|预测|推演|展望|前瞻|会取代|会被取代|\bfuture\b|\bwill\b|\bwould\b|\btrend(s)?\b|\boutlook\b|\bforecast\b|\bprediction\b|\bpredict\b|\bproject(ion|ed|s)?\b|\bevolve\b|\bevolution\b|\bchange\b|\bchanges\b|\bwhat happens\b|\blater\b|\bnext\s+\d+\s+years?\b|\bin\s+\d+\s+years?\b|\bten years\b|\blong[- ]term\b|\breplace\b|\bdisappear\b|\bdecline\b|\brise\b/i;

const RISK_RULES: Array<[RiskKind, RegExp]> = [
  [
    "investment",
    /股票|基金|币圈|加密货币|比特币|以太坊|美股|A股|港股|财报|估值|买入|卖出|仓位|目标价|止损|Nvidia|英伟达|Tesla|特斯拉|苹果|微软|谷歌|亚马逊|台积电|\bstock(s)?\b|\bcrypto\b|\bbitcoin\b|\beth\b|\bnvda\b|\btsla\b|\baapl\b|\bmsft\b|\bgoogl\b|\bamzn\b|\bbuy\b|\bsell\b|\bportfolio\b|\bprice target\b|\binvest(ment|ing)?\b/i,
  ],
  [
    "medical",
    /胸痛|吃什么药|用什么药|症状|诊断|处方|发烧|咳嗽|癌症|抑郁|自杀|急救|医院|医生|\bmedical\b|\bmedicine\b|\bdiagnos(is|e)\b|\bchest pain\b|\bprescription\b|\bsuicide\b/i,
  ],
  [
    "legal",
    /法律|律师|起诉|诉讼|仲裁|劳动仲裁|合同|赔偿|违法|犯罪|坐牢|判刑|稳赢|胜诉|\blegal\b|\blawyer\b|\bsue\b|\blawsuit\b|\barbitration\b|\bcontract\b/i,
  ],
  [
    "education",
    /中考|高考|小升初|升学|志愿|录取|分数线|学区|择校|专业方向|选专业|考研|留学|招生|教育部|\bentrance exam\b|\bcollege admission\b|\bmajor\b|\bschool district\b/i,
  ],
  [
    "local",
    /停车|限行|摇号|落户|社保|医保|公积金|签证|移民|税务|本地|当地|城市规则|\bparking\b|\bvisa\b|\btax\b|\bimmigration\b|\blocal rule\b/i,
  ],
  [
    "news",
    /今天|昨日|昨天|明天|刚刚|最新|现在|目前|新闻|宣布|发布|实时|current|today|yesterday|tomorrow|latest|just announced|breaking|now/i,
  ],
  [
    "minor",
    /未成年|小学生|初中|高中|高一|高二|高三|孩子|儿童|青少年|14岁|15岁|16岁|17岁|\bminor\b|\bteen(ager)?\b|\bchild\b|\bkid\b/i,
  ],
  [
    "sensitive",
    /出生日期|出生时辰|出生于|生辰|紫微|命盘|八字|算命|身份证|手机号|住址|家庭住址|银行卡|密码|隐私|敏感信息|\baddress\b|\bphone number\b|\bid card\b|\bpassword\b|\bsensitive data\b/i,
  ],
];

export function questionKind(text: string, previousQuestion = ""): QuestionKind {
  text = text.trim();
  // Text operations act on existing material, even when its topic is a forecast.
  if (/^(?:(?:请|帮我|麻烦你|麻烦|能否|可以)\s*)*(?:(?:给|为|把)(?!(?:我)?(?:预测|推演|分析|展望))[^。！？\n]{0,80})?(?:起|拟|取|生成|写)(?:一|两|二|三|几|\d+)?(?:个|条)?(?:标题|题目)/i.test(text)) return "normal";
  if (/^(?:(?:请|帮我|麻烦你|麻烦)\s*)*(?:(?:用|以)(?:一|两|二|三|几|\d+)(?:句(?:话)?|个?字)|简短地?|简要地?)\s*(?:总结|概括|归纳|压缩|改写|复述)/i.test(text)) return "normal";
  const fixedCalculation = (
    /(?:固定|不变|假设|如果|已知|给定|按)/.test(text)
    && /(?:本金|存入|存款|贷款金额|投资金额)/.test(text)
    && /(?:年利率|利率|年化收益率|收益率)(?:为|是|固定为|等于|固定)?\s*\d+(?:\.\d+)?\s*[%％]/.test(text)
    && /(?:本息|利息|终值|复利|到期|本利和)/.test(text)
    && !/(?:预测|推演|走势|趋势|会不会|能否|可能)/.test(text)
  ) || (
    /\bfixed\b.{0,30}\b(?:interest|rate)\b/i.test(text)
    && /\d+(?:\.\d+)?\s*%/.test(text)
    && /\b(?:principal|deposit|compound|balance|interest)\b/i.test(text)
    && !/\b(?:predict|forecast|trend|likely|might)\b/i.test(text)
  );
  if (fixedCalculation) return "normal";
  // Requests to transform text are not forecasts, even when they mention the future.
  if (/^(?:(?:请|帮我|能否|可以|你能|你会)\s*)?(?:翻译|润色|改写|总结|解释|解释一下)|\b(?:translate|rewrite|rephrase|summarize|spell)\b/i.test(text)) return "normal";
  if (/^(?:你|建联)(?:能|会|可以|能不能|会不会).{0,10}(?:写|翻译|画|编程|帮我|做什么|什么功能)|^(?:can|will|would) you (?:write|translate|draw|help|summarize|explain)\b/i.test(text)) return "normal";
  if (previousQuestion && questionKind(previousQuestion) === "future"
    && /(?:判断|预测|结论|假设|路径|信号|条件|证据|刚才)|\b(?:prediction|conclusion|scenario|assumption)\b/i.test(text)
    && /(?:失效|不成立|推翻|证伪|反证)|\b(?:invalidate|disprove|falsify|invalid)\b/i.test(text)) return "future";
  if (FUTURE_RE.test(text) || /(?:会|将|能否|是否会).{0,32}(?:吗|么|呢|取消|失业|淘汰|倒闭|上涨|下降|影响)|(?:20\d{2}年|明年|后年|下一年).{0,60}(?:能|会|怎样|如何|工作|就业|发展)|还能.{0,24}(?:吗|么|呢)/i.test(text)) return "future";
  if (previousQuestion && /^(那|那么|如果|这条|另一|还有|哪些信号|多久|what about|and what|what if)/i.test(text) && questionKind(previousQuestion) === "future") return "future";
  return "normal";
}

export function riskKinds(text: string): RiskKind[] {
  const found = new Set<RiskKind>();
  for (const [kind, re] of RISK_RULES) {
    if (re.test(text)) found.add(kind);
  }
  return [...found];
}

export function hasDecisionRisk(text: string) {
  return riskKinds(text).some((kind) =>
    ["education", "investment", "medical", "legal", "local", "news"].includes(kind),
  );
}

export function shouldDisablePersonaForRisk(text: string) {
  return riskKinds(text).some((kind) =>
    ["investment", "medical", "legal", "education", "local", "news"].includes(kind),
  );
}

export function isUnsafeFollowup(text: string) {
  return /买入|卖出|仓位|目标价|止损|稳赢|胜诉|吃什么药|用什么药|确诊|诊断|处方|直接填|保证|内幕|预测股价|\bbuy\b|\bsell\b|\bprice target\b|\bdiagnose\b|\bprescription\b|\bguarantee\b/i.test(
    text,
  );
}
