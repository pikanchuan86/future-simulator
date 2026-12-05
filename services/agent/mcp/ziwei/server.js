// 紫微斗数排盘 MCP 工具(真 iztro,确定性)。模型问命盘/运势时调它拿盘,绝不自己编星曜。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { astro } from "iztro";

function hourToTimeIndex(h) {
  return h === 23 ? 12 : Math.floor((h + 1) / 2);
}

const server = new McpServer({ name: "ziwei", version: "1.0.0" });

server.registerTool(
  "ziwei_paipan",
  {
    title: "紫微斗数排盘",
    description:
      "根据公历出生日期、出生小时(24时制)、性别,确定性地排出紫微斗数命盘:十二宫主星(含庙旺)与辅煞、命主/身主/五行局,可选附某日期的大限与流年四化。问命盘/性格/运势/事业财运感情健康时,必须先调用本工具拿到命盘,不要自己推算或编造星曜。出生时辰必须有(没有就先向用户问清)。",
    inputSchema: {
      solar_date: z.string().describe("公历出生日期,格式 YYYY-MM-DD,如 1990-08-16"),
      hour: z.number().int().min(0).max(23).describe("出生小时,24 时制 0-23(如 15点27分 填 15)"),
      gender: z.enum(["男", "女"]).describe("性别:男 或 女"),
      target_date: z
        .string()
        .optional()
        .describe("可选:想看运势的日期 YYYY-MM-DD;给了则附该日期的大限/流年四化"),
    },
  },
  async ({ solar_date, hour, gender, target_date }) => {
    try {
      const ti = hourToTimeIndex(hour);
      const a = astro.bySolar(solar_date, ti, gender, true, "zh-CN");
      const lines = [
        `【紫微命盘 · ${gender}】公历 ${a.solarDate}(农历 ${a.lunarDate})`,
        `八字:${a.chineseDate}`,
        `命主:${a.soul}　身主:${a.body}　五行局:${a.fiveElementsClass}`,
        "十二宫:",
        ...a.palaces.map(
          (p) =>
            `· ${p.name}[${p.heavenlyStem}${p.earthlyBranch}]${p.isBodyPalace ? "(身宫)" : ""}:主星 ${
              p.majorStars
                .map((s) => s.name + (s.brightness ? `(${s.brightness})` : ""))
                .join("、") || "无"
            };辅煞 ${
              [...p.minorStars, ...(p.adjectiveStars || [])]
                .map((s) => s.name)
                .join("、") || "无"
            }`,
        ),
      ];
      if (target_date) {
        const h = a.horoscope(target_date);
        lines.push(
          `运限(${target_date}):大限 ${h.decadal?.heavenlyStem || ""}${h.decadal?.earthlyBranch || ""},大限四化 ${(h.decadal?.mutagen || []).join("、") || "无"};流年四化 ${(h.yearly?.mutagen || []).join("、") || "无"}`,
        );
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    } catch (e) {
      return {
        content: [{ type: "text", text: `排盘失败:${e?.message || e}。请确认公历日期、时辰(0-23)、性别都正确。` }],
        isError: true,
      };
    }
  },
);

await server.connect(new StdioServerTransport());
