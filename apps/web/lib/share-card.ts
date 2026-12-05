import type { Lang } from "@/lib/i18n";
import type { ResultHeader } from "@/lib/parse-answer";

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 结论卡分享 PNG(按需动态 import,不进首屏包) */
export async function downloadShareCard(header: ResultHeader, lang: Lang) {
  const w = 1080;
  const h = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#f7f5ff");
  grad.addColorStop(0.55, "#ffffff");
  grad.addColorStop(1, "#eef2ff");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#4f46e5";
  ctx.fillRect(0, 0, w, 12);

  ctx.fillStyle = "#312e81";
  ctx.font = "600 36px PingFang SC, Noto Sans SC, sans-serif";
  ctx.fillText(lang === "en" ? "Jianlian · Future Simulator" : "建联 · 未来模拟器", 72, 100);

  const headline = header.headline || (lang === "en" ? "A reviewable judgment" : "一条可复盘的判断");
  ctx.fillStyle = "#18181b";
  ctx.font = "700 54px PingFang SC, Noto Sans SC, sans-serif";
  const wrap = (text: string, maxWidth: number, lineHeight: number, startY: number) => {
    const chars = text.split("");
    let line = "";
    let y = startY;
    for (const ch of chars) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, 72, y);
        line = ch;
        y += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, 72, y);
    return y;
  };
  let y = wrap(headline, w - 144, 72, 190);

  y += 48;
  ctx.fillStyle = "#52525b";
  ctx.font = "500 28px PingFang SC, Noto Sans SC, sans-serif";
  const meta = [
    header.credibility
      ? `${lang === "en" ? "Credibility" : "可信度"} · ${header.credibility}`
      : "",
    header.horizon
      ? `${lang === "en" ? "Horizon" : "时间尺度"} · ${header.horizon}`
      : "",
  ]
    .filter(Boolean)
    .join("    ");
  if (meta) {
    ctx.fillText(meta, 72, y);
    y += 56;
  }

  if (header.credibility_reason) {
    ctx.fillStyle = "#71717a";
    ctx.font = "400 26px PingFang SC, Noto Sans SC, sans-serif";
    y = wrap(header.credibility_reason, w - 144, 40, y) + 40;
  }

  const paths = (header.paths ?? []).slice(0, 3);
  for (const p of paths) {
    y += 24;
    ctx.fillStyle = "#eef2ff";
    roundRect(ctx, 72, y, w - 144, 150, 24);
    ctx.fill();
    ctx.fillStyle = "#312e81";
    ctx.font = "700 30px PingFang SC, Noto Sans SC, sans-serif";
    ctx.fillText(
      `${p.name}${p.prob ? ` · ${lang === "en" ? "Prob." : "可能"} ${p.prob}` : ""}`,
      100,
      y + 48,
    );
    ctx.fillStyle = "#3f3f46";
    ctx.font = "400 26px PingFang SC, Noto Sans SC, sans-serif";
    wrap(p.summary || "", w - 220, 36, y + 96);
    y += 150;
  }

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "400 24px PingFang SC, Noto Sans SC, sans-serif";
  ctx.fillText(
    lang === "en"
      ? "For reference only · not financial / legal / medical advice"
      : "仅供参考 · 不构成投资 / 法律 / 医疗建议",
    72,
    h - 80,
  );
  ctx.fillText("jianlian.site", 72, h - 40);

  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `jianlian-${Date.now()}.png`;
  a.click();
}
