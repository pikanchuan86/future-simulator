// 长桥行情 MCP —— 包装 longbridge CLI(读机器上已登录的 OAuth token,无需 app_secret)。
// 模型做选股/股票研究时调这些工具拿真实数据,绝不自己编数字。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "node:child_process";

const CLI = process.env.LONGBRIDGE_CLI || "/usr/local/bin/longbridge";

// 跑 CLI,稳健取出第一段合法 JSON(CLI 偶尔在 JSON 后追加更新提示)
function runCli(args) {
  return new Promise((resolve) => {
    execFile(CLI, [...args, "--format", "json"], { timeout: 45000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = (stdout || "").trim();
      if (!out) {
        resolve({ ok: false, error: (stderr || err?.message || "无输出").slice(0, 300) });
        return;
      }
      // 取第一段 JSON(数组或对象)
      const start = out.search(/[[{]/);
      if (start < 0) {
        resolve({ ok: false, error: out.slice(0, 300) });
        return;
      }
      const open = out[start];
      const close = open === "[" ? "]" : "}";
      let depth = 0, end = -1, inStr = false, esc = false;
      for (let i = start; i < out.length; i++) {
        const c = out[i];
        if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === open) depth++;
        else if (c === close) { depth--; if (depth === 0) { end = i; break; } }
      }
      const jsonStr = end > 0 ? out.slice(start, end + 1) : out.slice(start);
      try {
        resolve({ ok: true, data: JSON.parse(jsonStr) });
      } catch {
        resolve({ ok: false, error: "JSON 解析失败: " + jsonStr.slice(0, 200) });
      }
    });
  });
}

function reply(result) {
  return { content: [{ type: "text", text: JSON.stringify(result.ok ? result.data : { error: result.error }, null, 2) }] };
}

const server = new McpServer({ name: "longbridge", version: "1.0.0" });

server.registerTool(
  "stock_quote",
  {
    title: "股票实时报价",
    description:
      "拉取一只或多只股票的实时报价(最新价、涨跌幅、开高低、成交量等)。做股票研究/选股时用它拿真实价格,绝不自己编。符号格式:美股 TSLA.US、A股 600519.SH、港股 700.HK。",
    inputSchema: {
      symbols: z.array(z.string()).min(1).max(20).describe("股票符号数组,如 [\"NVDA.US\",\"600519.SH\",\"700.HK\"]"),
    },
  },
  async ({ symbols }) => reply(await runCli(["quote", ...symbols])),
);

server.registerTool(
  "stock_valuation",
  {
    title: "股票估值指标",
    description:
      "拉取一只股票的估值/财务指标(PE、PB、市值 mktcap、股息率 dps_rate、换手率等),用于选股筛选。符号格式同上。",
    inputSchema: {
      symbol: z.string().describe("单只股票符号,如 NVDA.US"),
    },
  },
  async ({ symbol }) => reply(await runCli(["calc-index", symbol])),
);

server.registerTool(
  "stock_kline",
  {
    title: "股票K线",
    description:
      "拉取一只股票的 K 线(OHLCV 蜡烛图),用于看走势/算区间涨幅。A股默认前复权口径。",
    inputSchema: {
      symbol: z.string().describe("单只股票符号,如 600519.SH"),
      period: z.enum(["day", "week", "month", "year"]).default("day").describe("周期"),
      count: z.number().int().min(1).max(500).default(60).describe("取多少根,默认60"),
    },
  },
  async ({ symbol, period, count }) => reply(await runCli(["kline", symbol, "--period", period, "--count", String(count), "--adjust", "forward"])),
);

server.registerTool(
  "stock_financials",
  {
    title: "股票财报",
    description:
      "拉取一只股票的财务报表(利润表、资产负债表、现金流量表),用于基本面研究。",
    inputSchema: {
      symbol: z.string().describe("单只股票符号,如 AAPL.US"),
    },
  },
  async ({ symbol }) => reply(await runCli(["financial-report", symbol])),
);

const transport = new StdioServerTransport();
await server.connect(transport);
