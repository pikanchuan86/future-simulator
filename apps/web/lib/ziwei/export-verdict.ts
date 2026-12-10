// 离线生成现代东方极简竖版「刘伯温签文卡」PNG（复用官方北极星仪标志），零外网依赖。

export type VerdictCardInput = {
  question: string;
  answerMarkdown: string;
  castSummary?: string;
  yearGanzhi: string;
  isInk?: boolean;
};

/**
 * 从大师的回答中提取核心断语（优先取首条 `> 引用` 结论卡，其次取首段实质正文）。
 */
export function extractVerdictQuote(markdown: string): string {
  const clean = markdown.replace(/\r\n/g, "\n").trim();
  const quoteLines: string[] = [];
  for (const line of clean.split("\n")) {
    if (/^\s*>\s?/.test(line)) {
      quoteLines.push(line.replace(/^\s*>\s?/, "").trim());
    } else if (quoteLines.length > 0) {
      break;
    }
  }
  const raw =
    quoteLines.length > 0
      ? quoteLines.join("")
      : clean
          .replace(/^#+\s*/gm, "")
          .replace(/\*\*/g, "")
          .split(/\n{2,}/)
          .find((p) => p.trim().length > 12) ?? clean;

  return raw.replace(/\*\*/g, "").replace(/[`*_~]/g, "").trim().slice(0, 140);
}

function wrapCjkLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (ch === "\n") {
      if (cur) lines.push(cur);
      cur = "";
      continue;
    }
    const test = cur + ch;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1) + "…";
        return lines;
      }
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function drawAstrolabeMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  strokeColor: string,
  accentColor: string,
) {
  ctx.save();
  const scale = size / 128;
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(scale, scale);

  // 外周天开环（东北方留白呼吸缺口）
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 3.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(64, 64, 42, (-14 * Math.PI) / 180, (-62 * Math.PI) / 180, false);
  ctx.stroke();

  // 倾角黄道椭圆环
  ctx.save();
  ctx.translate(64, 64);
  ctx.rotate((-34 * Math.PI) / 180);
  ctx.globalAlpha = 0.76;
  ctx.lineWidth = 2.9;
  ctx.beginPath();
  ctx.ellipse(0, 0, 53, 20.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 紫微四芒帝星
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(64, 41);
  ctx.bezierCurveTo(65.6, 55.6, 70.6, 62.4, 83.5, 64);
  ctx.bezierCurveTo(70.6, 65.6, 65.6, 72.4, 64, 87);
  ctx.bezierCurveTo(62.4, 72.4, 57.4, 65.6, 44.5, 64);
  ctx.bezierCurveTo(57.4, 62.4, 62.4, 55.6, 64, 41);
  ctx.closePath();
  ctx.fill();

  // 东北青玉星枢
  ctx.beginPath();
  ctx.arc(97.8, 38.8, 4.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export async function renderVerdictCardPng(input: VerdictCardInput): Promise<Blob> {
  const W = 780;
  const H = 1040;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const dark = Boolean(input.isInk);
  const bg = dark ? "#0D1318" : "#F7F9FC";
  const borderOuter = dark ? "rgba(86, 194, 199, 0.24)" : "rgba(20, 125, 131, 0.20)";
  const borderInner = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(203, 215, 226, 0.65)";
  const accent = dark ? "#56C2C7" : "#147D83";
  const markStroke = dark ? "#E6F3F3" : "#182422";
  const textMain = dark ? "#EDF2F7" : "#16202C";
  const textSub = dark ? "#8FA1B3" : "#64748B";

  // 冰雾宣白底色 + 顶部青玉微光
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W * 0.5, 130, 20, W * 0.5, 130, 560);
  grad.addColorStop(0, dark ? "rgba(86,194,199,0.10)" : "rgba(20,125,131,0.09)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 极简建筑感细框
  ctx.strokeStyle = borderOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.strokeStyle = borderInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // 刘伯温官方北极星仪标志
  drawAstrolabeMark(ctx, W / 2, 130, 88, markStroke, accent);

  // 岁次题款
  ctx.fillStyle = accent;
  ctx.font = '600 20px "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`刘伯温 · ${input.yearGanzhi}`, W / 2, 206);

  // 细分隔线
  ctx.strokeStyle = borderInner;
  ctx.beginPath();
  ctx.moveTo(116, 244);
  ctx.lineTo(W - 116, 244);
  ctx.stroke();

  // 所问之事
  ctx.textAlign = "left";
  ctx.fillStyle = textSub;
  ctx.font = '500 19px "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.fillText("所问", 92, 294);

  ctx.fillStyle = textMain;
  ctx.font = '500 26px "PingFang SC", "Noto Sans SC", sans-serif';
  const qLines = wrapCjkLines(ctx, input.question.trim(), W - 184, 3);
  let y = 340;
  for (const line of qLines) {
    ctx.fillText(line, 92, y);
    y += 40;
  }

  // 核心断语卡
  const cardTop = Math.max(y + 28, 450);
  const verdict = extractVerdictQuote(input.answerMarkdown);
  ctx.font = '600 31px "PingFang SC", "Noto Sans SC", "Songti SC", sans-serif';
  const vLines = wrapCjkLines(ctx, verdict, W - 220, 6);
  const cardH = Math.max(240, vLines.length * 52 + 88);

  ctx.fillStyle = dark ? "rgba(255,255,255,0.04)" : "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(84, cardTop, W - 168, cardH, 20);
  ctx.fill();
  ctx.strokeStyle = borderInner;
  ctx.lineWidth = 1;
  ctx.stroke();

  // 左侧建联青玉竖条
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(84, cardTop + 26, 6, cardH - 52, 3);
  ctx.fill();

  ctx.fillStyle = textMain;
  let vy = cardTop + 62;
  for (const line of vLines) {
    ctx.fillText(line, 118, vy);
    vy += 52;
  }

  if (input.castSummary) {
    ctx.textAlign = "center";
    ctx.fillStyle = textSub;
    ctx.font = '400 19px "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillText(input.castSummary, W / 2, H - 148);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = textSub;
  ctx.font = '400 18px "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.fillText("坐堂观盘 · 谈人论事 · liubowen-ai.vercel.app", W / 2, H - 96);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG export failed"));
    }, "image/png");
  });
}
