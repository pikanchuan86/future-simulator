import { NextResponse, type NextRequest } from "next/server";
import {
  adminConfigStatus,
  createAdminSessionCookie,
  verifyAdminPassword,
} from "@/lib/admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  // 比 chat 更严:每 IP 15 分钟最多 5 次,防暴力猜密
  const limit = rateLimit(`admin-login:${ip}`, 5, 15 * 60_000);
  if (!limit.ok) {
    return NextResponse.redirect(new URL("/admin?error=rate-limited", req.url));
  }

  const status = adminConfigStatus();
  if (!status.ready) {
    return NextResponse.redirect(new URL("/admin?error=not-configured", req.url));
  }

  const form = await req.formData();
  const password = String(form.get("password") ?? "");
  if (!verifyAdminPassword(password)) {
    return NextResponse.redirect(new URL("/admin?error=bad-password", req.url));
  }

  const res = NextResponse.redirect(new URL("/admin", req.url));
  const session = createAdminSessionCookie();
  res.cookies.set(session.name, session.value, session.options);
  return res;
}
