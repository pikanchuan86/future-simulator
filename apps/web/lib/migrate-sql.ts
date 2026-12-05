import { readFileSync, readdirSync } from "fs";
import { join } from "path";

/** 单一真源:supabase/migrations 下按文件名顺序执行的全部 SQL。 */
const migrationsDir = join(process.cwd(), "supabase/migrations");
export const MIGRATION_SQL = readdirSync(migrationsDir)
  .filter((name) => /^\d+.*\.sql$/.test(name))
  .sort()
  .map((name) => readFileSync(join(migrationsDir, name), "utf8"))
  .join("\n\n");
