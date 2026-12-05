/**
 * 通过 Supabase Management API 执行迁移(需 SUPABASE_ACCESS_TOKEN)。
 */
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SQL = readFileSync(
  join(__dirname, "../supabase/migrations/001_records_cascade.sql"),
  "utf8",
);

const ref = process.env.SUPABASE_PROJECT_REF || "jmmktgxpafafhbkkjpmf";
const token = process.env.SUPABASE_ACCESS_TOKEN;

if (!token) {
  console.log("[migrate-mgmt] 未配置 SUPABASE_ACCESS_TOKEN,跳过");
  process.exit(0);
}

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ query: SQL }),
});

const body = await res.text();
if (!res.ok) {
  console.error("[migrate-mgmt] 失败:", res.status, body);
  process.exit(1);
}
console.log("[migrate-mgmt] 完成:", body.slice(0, 200));
