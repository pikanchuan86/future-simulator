import type { Lang } from "@/lib/i18n";
import type { ResultHeader } from "@/lib/parse-answer";

/** 结论卡分享 PNG(按需动态 import,不进首屏包) */
export async function downloadShareCard(header: ResultHeader, lang: Lang) {
  const w = 1080, h = 1350;
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const en = lang === "en";
  const font = (weight: number, size: number) => `${weight} ${size}px PingFang SC, Noto Sans SC, sans-serif`;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#f7f5ff"); grad.addColorStop(0.55, "#ffffff"); grad.addColorStop(1, "#eef2ff");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#4f46e5"; ctx.fillRect(0, 0, w, 12);

  ctx.fillStyle = "#312e81"; ctx.font = font(600, 36);
  ctx.fillText(en ? "Jianlian · Future Simulator" : "建联 · 未来模拟器", 72, 100);

  const wrap = (text: string, maxW: number, lh: number, startY: number) => {
    let line = "", y = startY;
    for (const ch of text) {
      if (ctx.measureText(line + ch).width > maxW && line) { ctx.fillText(line, 72, y); line = ch; y += lh; }
      else line += ch;
    }
    if (line) ctx.fillText(line, 72, y);
    return y;
  };

  ctx.fillStyle = "#18181b"; ctx.font = font(700, 54);
  let y = wrap(header.headline || (en ? "A reviewable judgment" : "一条可复盘的判断"), w - 144, 72, 190) + 48;

  const meta = [
    header.credibility ? `${en ? "Credibility" : "可信度"} · ${header.credibility}` : "",
    header.horizon ? `${en ? "Horizon" : "时间尺度"} · ${header.horizon}` : "",
  ].filter(Boolean).join("    ");
  if (meta) { ctx.fillStyle = "#52525b"; ctx.font = font(500, 28); ctx.fillText(meta, 72, y); y += 56; }
  if (header.credibility_reason) { ctx.fillStyle = "#71717a"; ctx.font = font(400, 26); y = wrap(header.credibility_reason, w - 144, 40, y) + 40; }

  for (const p of (header.paths ?? []).slice(0, 3)) {
    y += 24;
    ctx.fillStyle = "#eef2ff";
    ctx.beginPath(); ctx.roundRect(72, y, w - 144, 150, 24); ctx.fill();
    ctx.fillStyle = "#312e81"; ctx.font = font(700, 30);
    ctx.fillText(`${p.name}${p.prob ? ` · ${en ? "Prob." : "可能"} ${p.prob}` : ""}`, 100, y + 48);
    ctx.fillStyle = "#3f3f46"; ctx.font = font(400, 26);
    wrap(p.summary || "", w - 220, 36, y + 96);
    y += 150;
  }

  ctx.fillStyle = "#a1a1aa"; ctx.font = font(400, 24);
  ctx.fillText(en ? "For reference only · not financial / legal / medical advice" : "仅供参考 · 不构成投资 / 法律 / 医疗建议", 72, h - 80);
  ctx.fillText("jianlian.site", 72, h - 40);

  Object.assign(document.createElement("a"), { href: canvas.toDataURL("image/png"), download: `jianlian-${Date.now()}.png` }).click();
}
