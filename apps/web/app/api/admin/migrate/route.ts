import { NextResponse } from "next/server";
import { runMigration } from "@/lib/migrate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST: 需 service role 鉴权,供手动触发。无鉴权 GET 已移除。 */
export async function POST(req: Request) {
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const auth = req.headers.get("authorization") ?? "";
  if (!serviceKey || auth !== `Bearer ${serviceKey}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await runMigration();
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, attempts: result.attempts },
      { status: 500 },
    );
  }
  return NextResponse.json({
    ok: true,
    message: "migration applied",
    method: result.method,
  });
}
