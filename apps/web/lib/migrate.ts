import pg from "pg";
import { MIGRATION_SQL } from "./migrate-sql";

function projectRef(): string | undefined {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return url.match(/https:\/\/([^.]+)\.supabase\.co/)?.[1];
}

export function databaseUrl(): string | undefined {
  return (
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL ||
    process.env.SUPABASE_DB_URL
  );
}

function candidateUrls(): string[] {
  const urls: string[] = [];
  const direct = databaseUrl();
  if (direct) urls.push(direct);

  const ref = projectRef();
  const secret =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!ref || !secret) return urls;

  const enc = encodeURIComponent(secret);
  const regions = [
    "ap-southeast-1",
    "us-east-1",
    "us-west-1",
    "eu-west-1",
    "eu-central-1",
    "ap-northeast-1",
  ];
  for (const region of regions) {
    urls.push(
      `postgresql://postgres.${ref}:${enc}@aws-0-${region}.pooler.supabase.com:6543/postgres`,
      `postgresql://postgres.${ref}:${enc}@aws-0-${region}.pooler.supabase.com:5432/postgres`,
    );
  }
  urls.push(`postgresql://postgres:${enc}@db.${ref}.supabase.co:5432/postgres`);
  return [...new Set(urls)];
}

async function tryPg(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = new pg.Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
  });
  try {
    await client.connect();
    await client.query(MIGRATION_SQL);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await client.end().catch(() => {});
  }
}

async function tryManagementApi(): Promise<{ ok: true } | { ok: false; error: string }> {
  const ref = projectRef();
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const access = process.env.SUPABASE_ACCESS_TOKEN;
  if (!ref) return { ok: false, error: "no project ref" };

  const attempts: Array<{ label: string; headers: Record<string, string> }> = [];
  if (access) {
    attempts.push({
      label: "access-token",
      headers: { Authorization: `Bearer ${access}` },
    });
  }
  if (secret) {
    attempts.push(
      { label: "secret-bearer", headers: { Authorization: `Bearer ${secret}` } },
      { label: "secret-apikey", headers: { apikey: secret } },
    );
  }
  if (!attempts.length) return { ok: false, error: "no management token" };

  const errors: string[] = [];
  for (const a of attempts) {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: "POST",
      headers: { ...a.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ query: MIGRATION_SQL }),
    });
    if (res.ok) return { ok: true };
    const body = await res.text();
    if (/already exists|duplicate/i.test(body)) return { ok: true };
    errors.push(`${a.label} ${res.status}: ${body.slice(0, 120)}`);
  }
  return { ok: false, error: errors.join(" | ") };
}

export async function runMigration(): Promise<
  { ok: true; method: string } | { ok: false; error: string; attempts?: string[] }
> {
  const attempts: string[] = [];

  for (const url of candidateUrls()) {
    const r = await tryPg(url);
    if (r.ok) return { ok: true, method: "pg" };
    attempts.push(r.error);
  }

  const mgmt = await tryManagementApi();
  if (mgmt.ok) return { ok: true, method: "management-api" };
  attempts.push(mgmt.error);

  return { ok: false, error: attempts[attempts.length - 1] ?? "migration failed", attempts };
}
