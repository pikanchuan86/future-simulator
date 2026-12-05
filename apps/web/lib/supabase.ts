import { createClient } from "@supabase/supabase-js";

// 浏览器端 Supabase 客户端(用 publishable/anon key)。
// 登录态保存在浏览器,数据访问受 RLS 保护——用户只能读写自己的数据。
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseEnabled = Boolean(url && anon);

// 构建时 env 可能为空,用占位值避免 createClient 抛错;运行时以 supabaseEnabled 为准
export const supabase = createClient(
  url || "https://placeholder.supabase.co",
  anon || "placeholder-anon-key",
  {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
