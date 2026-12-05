/**
 * 构建后尝试执行 Supabase 迁移(Vercel 构建阶段通常无 DB 连接,会跳过)。
 */
import { readFileSync, readdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(__dirname, "../supabase/migrations");
const SQL = readdirSync(migrationsDir)
  .filter((name) => /^\d+.*\.sql$/.test(name))
  .sort()
  .map((name) => readFileSync(join(migrationsDir, name), "utf8"))
  .join("\n\n");

const url =
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  process.env.SUPABASE_DB_URL;

if (!url) {
  console.log("[migrate] 未配置数据库连接,跳过(本地/CI 正常)");
  process.exit(0);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
  await client.query(SQL);
  console.log("[migrate] ok");
} catch (e) {
  console.warn("[migrate] 跳过:", e instanceof Error ? e.message : e);
} finally {
  await client.end().catch(() => {});
}
