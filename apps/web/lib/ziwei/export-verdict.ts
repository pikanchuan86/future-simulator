// 离线生成宋韵宣纸竖版「紫微先生签文卡」PNG（适合手机保存或分享给朋友），零外网依赖。

export type VerdictCardInput = {
  question: string;
  answerMarkdown: string;
  castSummary?: string;
  yearGanzhi: string;
  isInk?: boolean;
};

/**
 * 从先生的回答中提取核心断语（优先取首条 `> 引用` 结论卡，其次取前 120 字清洗正文）。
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

export async function renderVerdictCardPng(input: VerdictCardInput): Promise<Blob> {
  const W = 780;
  const H = 1040;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const dark = Boolean(input.isInk);
  const bg = dark ? "#10131B" : "#F6F1E7";
  const borderOuter = dark ? "rgba(235, 200, 125, 0.28)" : "rgba(158, 42, 43, 0.22)";
  const borderInner = dark ? "rgba(235, 200, 125, 0.14)" : "rgba(158, 42, 43, 0.12)";
  const accent = dark ? "#EBC87D" : "#9E2A2B";
  const textMain = dark ? "#F2ECE0" : "#261F19";
  const textSub = dark ? "#9AA2B2" : "#7A6F62";

  // 宣纸底色 + 顶部微光
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W * 0.5, 160, 20, W * 0.5, 160, 560);
  grad.addColorStop(0, dark ? "rgba(235,200,125,0.08)" : "rgba(180,140,86,0.11)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 宋版书双细框
  ctx.strokeStyle = borderOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.strokeStyle = borderInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(46, 46, W - 92, H - 92);

  // 顶部朱砂印章「微」
  const sealX = W / 2 - 34;
  const sealY = 96;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(sealX, sealY, 68, 68, 16);
  ctx.fill();
  ctx.strokeStyle = dark ? "rgba(16,19,27,0.35)" : "rgba(252,249,243,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(sealX + 5, sealY + 5, 58, 58, 12);
  ctx.stroke();

  ctx.fillStyle = dark ? "#10131B" : "#FCF9F3";
  ctx.font = 'bold 34px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("微", W / 2, sealY + 36);

  // 岁次题款
  ctx.fillStyle = textSub;
  ctx.font = '500 20px "Songti SC", "STSong", "Noto Serif SC", serif';
  ctx.fillText(`紫微先生 · ${input.yearGanzhi}`, W / 2, 204);

  // 细分隔线
  ctx.strokeStyle = borderInner;
  ctx.beginPath();
  ctx.moveTo(120, 240);
  ctx.lineTo(W - 120, 240);
  ctx.stroke();

  // 所问之事
  ctx.textAlign = "left";
  ctx.fillStyle = textSub;
  ctx.font = '500 20px "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.fillText("所问", 92, 294);

  ctx.fillStyle = textMain;
  ctx.font = '500 26px "PingFang SC", "Noto Sans SC", sans-serif';
  const qLines = wrapCjkLines(ctx, input.question.trim(), W - 184, 3);
  let y = 340;
  for (const line of qLines) {
    ctx.fillText(line, 92, y);
    y += 40;
  }

  // 先生断语卡片区
  const cardTop = Math.max(y + 28, 450);
  const verdict = extractVerdictQuote(input.answerMarkdown);
  ctx.font = '600 32px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
  const vLines = wrapCjkLines(ctx, verdict, W - 220, 6);
  const cardH = Math.max(240, vLines.length * 52 + 88);

  ctx.fillStyle = dark ? "rgba(255,255,255,0.035)" : "rgba(255,255,255,0.68)";
  ctx.beginPath();
  ctx.roundRect(84, cardTop, W - 168, cardH, 20);
  ctx.fill();

  // 左侧朱砂竖条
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

  // 底部命盘摘要与落款
  if (input.castSummary) {
    ctx.textAlign = "center";
    ctx.fillStyle = textSub;
    ctx.font = '400 19px "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillText(input.castSummary, W / 2, H - 148);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = textSub;
  ctx.font = '400 18px "Songti SC", "STSong", serif';
  ctx.fillText("坐堂观盘 · 谈人论事 · jianlian.site", W / 2, H - 96);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG export failed"));
    }, "image/png");
  });
}
