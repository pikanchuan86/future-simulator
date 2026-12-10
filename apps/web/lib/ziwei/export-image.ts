// 纯离线 HTML5 Canvas 2x Retina 紫微斗数高清排盘长图导出（零外部依赖，支持宣纸/墨玉双主题）。
import {
  PALACE_GRID_POS,
  computeFlyingRays,
  surroundedIndices,
  type HoroscopeLayer,
  type HoroscopeSnapshot,
  type ZiweiFullChart,
} from "./engine";
import { SCHOOLS, type MutagenType } from "./schools";
import type { AstrolabeTheme } from "./storage";

const MUTAGEN_HEX: Record<MutagenType, string> = {
  禄: "#2D6A4F",
  权: "#A4243B",
  科: "#26547C",
  忌: "#6B3A7A",
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * 渲染高分辨率（2160 × 2480 物理像素）的 4×4 紫微命盘高清海报并返回 Blob。
 */
export async function renderAstrolabePng(options: {
  chart: ZiweiFullChart;
  horoscope: HoroscopeSnapshot | null;
  activeLayer: HoroscopeLayer;
  selectedIndex: number;
  showFlyingLines: boolean;
  theme: AstrolabeTheme;
}): Promise<Blob> {
  const { chart, horoscope, activeLayer, selectedIndex, showFlyingLines, theme } = options;
  const isInk = theme === "ink";

  const width = 1080;
  const height = 1240;
  const scale = 2;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.scale(scale, scale);

  const fontSans =
    '"Songti SC", "STSong", "Noto Serif SC", -apple-system, BlinkMacSystemFont, "PingFang SC", serif';
  const fontMono = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

  // 背景
  ctx.fillStyle = isInk ? "#0B0D12" : "#F3EDE2";
  ctx.fillRect(0, 0, width, height);

  // 顶部标题栏
  ctx.fillStyle = isInk ? "#EBC87D" : "#9E2A2B";
  ctx.font = `700 26px ${fontSans}`;
  ctx.fillText("东方朔 · 确定性星盘", 36, 52);

  const schoolMeta = SCHOOLS[chart.schoolConfig.school] ?? SCHOOLS.default;
  ctx.fillStyle = isInk ? "#94a3b8" : "#78716c";
  ctx.font = `500 13px ${fontSans}`;
  ctx.fillText(
    `${schoolMeta.name} ｜ ${chart.gender} · ${chart.fiveElements} ｜ 公历 ${chart.solarDate} ${chart.shichen}`,
    248,
    50,
  );

  // 4×4 宫格尺寸
  const padX = 32;
  const padY = 76;
  const gridW = width - padX * 2; // 1016
  const gridH = 1016;
  const cellW = gridW / 4; // 254
  const cellH = gridH / 4; // 254

  const surr = surroundedIndices(selectedIndex);
  const rays = computeFlyingRays(chart.palaces, selectedIndex, chart.schoolConfig.school);
  const activeSlice = horoscope && activeLayer !== "origin" ? horoscope[activeLayer] : null;
  const activeMutMap = new Map<string, MutagenType>();
  if (activeSlice) {
    const order: MutagenType[] = ["禄", "权", "科", "忌"];
    activeSlice.mutagen.forEach((s, i) => {
      if (s && order[i]) activeMutMap.set(s, order[i]);
    });
  }

  // 外框背景
  drawRoundRect(ctx, padX, padY, gridW, gridH, 16);
  ctx.fillStyle = isInk ? "#151820" : "#fffdf9";
  ctx.fill();
  ctx.strokeStyle = isInk ? "#2a303d" : "#dfd5c3";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 绘制 12 宫
  for (const p of chart.palaces) {
    const pos = PALACE_GRID_POS[p.index];
    const x = padX + pos.col * cellW;
    const y = padY + pos.row * cellH;
    const isTarget = p.index === surr.target;
    const isOpp = p.index === surr.opposite;
    const isTrine = p.index === surr.career || p.index === surr.wealth;

    ctx.fillStyle = isInk
      ? isTarget
        ? "#1f2633"
        : isOpp
          ? "#1d202b"
          : isTrine
            ? "#18202b"
            : "#151820"
      : isTarget
        ? "#fff8eb"
        : isOpp
          ? "#fff5f5"
          : isTrine
            ? "#f2faf8"
            : "#fffdf9";
    ctx.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);

    ctx.strokeStyle = isTarget
      ? isInk
        ? "#fbbf24"
        : "#b45309"
      : isInk
        ? "#2a303d"
        : "#dfd5c3";
    ctx.lineWidth = isTarget ? 2.2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);

    // 主星
    let curY = y + 26;
    if (p.majorStars.length > 0) {
      let curX = x + 12;
      for (const s of p.majorStars) {
        ctx.fillStyle = isInk ? "#f3c677" : "#8b2635";
        ctx.font = `700 17px ${fontSans}`;
        ctx.fillText(s.name, curX, curY);
        curX += ctx.measureText(s.name).width + 3;

        if (s.brightness) {
          ctx.fillStyle = isInk ? "#cbd5e1" : "#a16207";
          ctx.font = `500 11px ${fontSans}`;
          ctx.fillText(s.brightness, curX, curY - 1);
          curX += ctx.measureText(s.brightness).width + 4;
        }
        if (s.mutagen && MUTAGEN_HEX[s.mutagen as MutagenType]) {
          drawRoundRect(ctx, curX, curY - 13, 17, 16, 3);
          ctx.fillStyle = MUTAGEN_HEX[s.mutagen as MutagenType];
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 11px ${fontSans}`;
          ctx.fillText(s.mutagen, curX + 3, curY - 1);
          curX += 21;
        }
        curX += 4;
      }
    } else {
      ctx.fillStyle = isInk ? "#64748b" : "#a8a29e";
      ctx.font = `italic 12px ${fontSans}`;
      ctx.fillText("空宫(借对宫)", x + 12, curY);
    }

    // 辅煞星
    curY += 24;
    if (p.minorStars.length > 0) {
      ctx.fillStyle = isInk ? "#93c5fd" : "#334155";
      ctx.font = `500 12.5px ${fontSans}`;
      const minorLine = p.minorStars
        .map((s) => `${s.name}${s.mutagen ? `[${s.mutagen}]` : ""}`)
        .join(" ");
      ctx.fillText(minorLine.slice(0, 18), x + 12, curY);
      if (minorLine.length > 18) {
        curY += 17;
        ctx.fillText(minorLine.slice(18, 36), x + 12, curY);
      }
    }

    // 杂曜
    if (p.adjectiveStars.length > 0) {
      curY += 19;
      ctx.fillStyle = isInk ? "#64748b" : "#78716c";
      ctx.font = `400 11px ${fontSans}`;
      const adj = p.adjectiveStars.slice(0, 5).map((s) => s.name).join(" ");
      ctx.fillText(adj, x + 12, curY);
    }

    // 流曜
    const flow = activeSlice?.starsByPalace[p.index] ?? [];
    if (flow.length > 0) {
      curY += 18;
      ctx.fillStyle = isInk ? "#67e8f9" : "#0f766e";
      ctx.font = `600 11px ${fontSans}`;
      ctx.fillText(flow.map((s) => s.name).join(" "), x + 12, curY);
    }

    // 自化微标（右上角）
    let badgeY = y + 20;
    for (const m of p.outwardSelfMutagens) {
      ctx.fillStyle = MUTAGEN_HEX[m.mutagen];
      ctx.font = `700 11px ${fontMono}`;
      ctx.fillText(`↗${m.mutagen}`, x + cellW - 34, badgeY);
      badgeY += 14;
    }

    // 底部信息条
    ctx.strokeStyle = isInk ? "rgba(255,255,255,0.1)" : "rgba(120,113,108,0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 10, y + cellH - 36);
    ctx.lineTo(x + cellW - 10, y + cellH - 36);
    ctx.stroke();

    ctx.fillStyle = isInk ? "#94a3b8" : "#78716c";
    ctx.font = `500 11px ${fontMono}`;
    ctx.fillText(`${p.decadal.range[0]}-${p.decadal.range[1]}`, x + 12, y + cellH - 16);

    const overlayName = activeSlice ? activeSlice.palaceNames[p.index] : "";
    const title = `${overlayName ? `[${overlayName.replace(/宫$/, "")}] ` : ""}${p.name}${p.isBodyPalace ? "(身)" : ""}`;
    ctx.fillStyle = isInk ? "#f8fafc" : "#1c1917";
    ctx.font = `700 13.5px ${fontSans}`;
    const tw = ctx.measureText(title).width;
    ctx.fillText(title, x + (cellW - tw) / 2, y + cellH - 15);

    ctx.fillStyle = isInk ? "#cbd5e1" : "#57534e";
    ctx.font = `600 12px ${fontMono}`;
    ctx.fillText(`${p.heavenlyStem}${p.earthlyBranch}`, x + cellW - 36, y + cellH - 15);
  }

  // 中宫 2×2
  const cx0 = padX + cellW;
  const cy0 = padY + cellH;
  const cw = cellW * 2;
  const ch = cellH * 2;
  ctx.fillStyle = isInk ? "#11151d" : "#fbf8f1";
  ctx.fillRect(cx0 + 1, cy0 + 1, cw - 2, ch - 2);

  ctx.fillStyle = isInk ? "#f8fafc" : "#1c1917";
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillText(chart.input.name || "未命名命盘", cx0 + 26, cy0 + 48);

  ctx.fillStyle = isInk ? "#cbd5e1" : "#44403c";
  ctx.font = `500 14px ${fontSans}`;
  const metaLines = [
    `公历：${chart.solarDate} ${chart.shichen}${chart.trueSolar ? `（真太阳时 ${chart.trueSolar.formattedTime}）` : ""}`,
    `农历：${chart.lunarDate}（属${chart.zodiac} · ${chart.sign}）`,
    `四柱：${chart.bazi}`,
    `五行局：${chart.fiveElements} ｜ 命主：${chart.soul} ｜ 身主：${chart.body}`,
  ];
  metaLines.forEach((line, i) => {
    ctx.fillText(line, cx0 + 26, cy0 + 84 + i * 26);
  });

  if (horoscope) {
    ctx.fillStyle = isInk ? "#fbbf24" : "#8b2635";
    ctx.font = `600 13.5px ${fontSans}`;
    ctx.fillText(
      `运限基准：${horoscope.targetDate}（虚岁 ${horoscope.nominalAge}岁）`,
      cx0 + 26,
      cy0 + 204,
    );
    ctx.fillStyle = isInk ? "#94a3b8" : "#57534e";
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillText(
      `大限四化：禄${horoscope.decadal.mutagen[0]} 权${horoscope.decadal.mutagen[1]} 科${horoscope.decadal.mutagen[2]} 忌${horoscope.decadal.mutagen[3]}`,
      cx0 + 26,
      cy0 + 228,
    );
    ctx.fillText(
      `流年四化：禄${horoscope.yearly.mutagen[0]} 权${horoscope.yearly.mutagen[1]} 科${horoscope.yearly.mutagen[2]} 忌${horoscope.yearly.mutagen[3]}`,
      cx0 + 26,
      cy0 + 252,
    );
  }

  // 飞星列表
  const focusPalace = chart.palaces[selectedIndex] ?? chart.palaces[chart.mingPalaceIndex];
  ctx.fillStyle = isInk ? "#f8fafc" : "#1c1917";
  ctx.font = `700 14px ${fontSans}`;
  ctx.fillText(
    `焦点宫位：${focusPalace.name}[${focusPalace.heavenlyStem}${focusPalace.earthlyBranch}] 宫干飞星`,
    cx0 + 26,
    cy0 + 300,
  );
  rays.forEach((r, idx) => {
    const rx = cx0 + 26 + (idx % 2) * 230;
    const ry = cy0 + 330 + Math.floor(idx / 2) * 28;
    drawRoundRect(ctx, rx, ry - 14, 18, 18, 4);
    ctx.fillStyle = MUTAGEN_HEX[r.mutagen];
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 11px ${fontSans}`;
    ctx.fillText(r.mutagen, rx + 3.5, ry - 1);

    ctx.fillStyle = isInk ? "#e2e8f0" : "#292524";
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillText(`${r.star} → ${r.toPalaceName}`, rx + 24, ry - 1);
  });

  // 飞星矢量弧线叠加
  if (showFlyingLines) {
    const anchor = (idx: number) => {
      const pos = PALACE_GRID_POS[idx];
      const cx = padX + pos.col * cellW + cellW / 2;
      const cy = padY + pos.row * cellH + cellH / 2;
      const midX = padX + gridW / 2;
      const midY = padY + gridH / 2;
      const dx = midX - cx;
      const dy = midY - cy;
      const len = Math.hypot(dx, dy) || 1;
      return { x: cx + (dx / len) * 90, y: cy + (dy / len) * 90 };
    };

    const midX = padX + gridW / 2;
    const midY = padY + gridH / 2;
    rays
      .filter((r) => !r.isOutwardSelf)
      .forEach((r, idx) => {
        const a = anchor(r.fromIndex);
        const b = anchor(r.toIndex);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ctrlX = mx + (midX - mx) * (0.24 + idx * 0.06);
        const ctrlY = my + (midY - my) * (0.24 + idx * 0.06);

        ctx.save();
        ctx.strokeStyle = MUTAGEN_HEX[r.mutagen];
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, b.x, b.y);
        ctx.stroke();

        // 终点圆点
        ctx.beginPath();
        ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = MUTAGEN_HEX[r.mutagen];
        ctx.fill();
        ctx.restore();
      });
  }

  // 底部说明
  ctx.fillStyle = isInk ? "#64748b" : "#78716c";
  ctx.font = `400 12.5px ${fontSans}`;
  ctx.fillText(
    "东方朔（dongfangshuo.vercel.app）｜确定性离线排盘 · 仅供个人探索与复盘参考",
    36,
    height - 32,
  );
  ctx.fillText(
    `生成于 ${new Date().toISOString().slice(0, 10)}`,
    width - 170,
    height - 32,
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG export failed"))),
      "image/png",
    );
  });
}
