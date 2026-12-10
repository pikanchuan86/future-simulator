import { rateLimit, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limit = rateLimit(`followups:${ip}`, 300, 60_000);
  if (!limit.ok) {
    return Response.json({ followUps: [] }, { status: 429 });
  }

  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  if (!base) {
    return Response.json({ followUps: [] }, { status: 200 });
  }

  let question = "";
  let answer = "";
  let hasChart = false;
  try {
    const body = await req.json();
    question = typeof body?.question === "string" ? body.question.trim().slice(0, 800) : "";
    answer = typeof body?.answer === "string" ? body.answer.trim().slice(0, 2400) : "";
    hasChart = body?.hasChart === true;
  } catch {
    return Response.json({ followUps: [] }, { status: 400 });
  }

  if (!question || !answer) {
    return Response.json({ followUps: [] }, { status: 200 });
  }

  try {
    const res = await fetch(`${base}/followups`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.HERMES_TOKEN || ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question, answer, hasChart }),
      signal: req.signal,
    });
    if (!res.ok) return Response.json({ followUps: [] }, { status: 200 });
    const data = (await res.json()) as { followUps?: unknown };
    const items = Array.isArray(data.followUps)
      ? data.followUps.filter((x): x is string => typeof x === "string" && x.trim().length >= 4).slice(0, 3)
      : [];
    return Response.json({ followUps: items }, { status: 200 });
  } catch {
    return Response.json({ followUps: [] }, { status: 200 });
  }
}
