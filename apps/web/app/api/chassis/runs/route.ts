import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isLoopbackUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  } catch {
    return false;
  }
}

function bearerMatches(authHeader: string | null, expectedToken: string): boolean {
  if (!authHeader || !expectedToken) return false;
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) return false;
  const provided = Buffer.from(authHeader.slice(prefix.length).trim(), "utf8");
  const expected = Buffer.from(expectedToken.trim(), "utf8");
  if (provided.length !== expected.length || provided.length === 0) return false;
  return timingSafeEqual(provided, expected);
}

/**
 * 仅供本机隧道节点启用的受保护 Chassis /runs 桥接端点：
 * - 仅当 HERMES_URL 指向本机回环地址时才开放（在 Vercel 云端自动返回 404，防止自回环）；
 * - 严格校验 Authorization: Bearer HERMES_TOKEN 后透传 NDJSON 流给本机 FastAPI Chassis。
 */
export async function POST(req: Request) {
  const localBase = process.env.HERMES_URL?.replace(/\/$/, "") ?? "";
  const token = process.env.HERMES_TOKEN ?? "";

  if (!localBase || !isLoopbackUrl(localBase)) {
    return new Response("Not Found", { status: 404 });
  }
  if (!bearerMatches(req.headers.get("authorization"), token)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const upstream = await fetch(`${localBase}/runs`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: await req.text(),
    signal: req.signal,
  });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
