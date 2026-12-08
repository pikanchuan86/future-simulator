import type { Metadata } from "next";
import {
  Activity, AlertTriangle, BarChart3, Database, LockKeyhole,
  LogOut, MessageSquareText, ShieldCheck, Sparkles, Users,
} from "lucide-react";
import { adminConfigStatus, isAdminAuthenticated, loadAdminDashboard, type AdminDashboard } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "后台", robots: { index: false, follow: false } };

const KIND_LABELS: Record<string, string> = { future: "未来推演", stocks: "全球选股", fate: "个人命盘", normal: "普通问答" };

const fmtDate = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai",
      }).format(new Date(value))
    : "-";

const truncate = (value: string | null | undefined, max = 92) => {
  if (!value) return "-";
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
};

const shortId = (v: string | null | undefined) => (!v ? "-" : v.length > 10 ? `${v.slice(0, 6)}...${v.slice(-4)}` : v);
const countValue = (d: AdminDashboard, label: string) => d.counts.find((c) => c.label === label)?.value ?? 0;
const eventValue = (d: AdminDashboard, name: string) => d.eventCounts[name] ?? 0;
const fmtMs = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "-" : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)} 秒`;

function SetupPanel({ missing }: { missing: string[] }) {
  return (
    <main className="min-h-dvh bg-zinc-950 px-4 py-10 text-zinc-50">
      <section className="mx-auto max-w-2xl rounded-lg border border-amber-400/25 bg-amber-400/10 p-6">
        <div className="flex items-center gap-3"><AlertTriangle className="text-amber-300" size={22} /><h1 className="text-xl font-semibold">后台尚未启用</h1></div>
        <p className="mt-4 text-sm leading-6 text-zinc-300">为了避免后台裸奔，缺少必要环境变量时 `/admin` 会自动关闭。补齐下面变量后重新部署即可启用。</p>
        <div className="mt-4 grid gap-2">
          {missing.map((name) => <code key={name} className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-amber-100">{name}</code>)}
        </div>
      </section>
    </main>
  );
}

function LoginPanel({ error }: { error?: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 text-zinc-50">
      <section className="w-full max-w-sm rounded-lg border border-white/10 bg-white/[0.04] p-6 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand text-white"><LockKeyhole size={20} /></div>
        <h1 className="mt-5 text-2xl font-semibold">建联后台</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">输入后台口令后可查看用户、会话、消息，以及历史遗留的命盘数据。</p>
        {error === "bad-password" && <div className="mt-4 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2 text-sm text-red-200">口令不正确。</div>}
        {error === "rate-limited" && <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">尝试过于频繁,请稍后再试。</div>}
        <form action="/admin/login" method="post" className="mt-5 space-y-3">
          <input name="password" type="password" autoComplete="current-password" placeholder="后台口令" className="h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm outline-none transition-colors placeholder:text-zinc-600 focus:border-brand" />
          <button className="h-11 w-full rounded-lg bg-brand text-sm font-medium text-white transition-opacity hover:opacity-90">进入后台</button>
        </form>
      </section>
    </main>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-zinc-100 px-4">
        <h2 className="text-sm font-semibold text-zinc-950">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function DataTable<T>({
  headers, rows, keyOf, renderCells, empty, minWidth,
}: {
  headers: string[]; rows: T[]; keyOf: (row: T, idx: number) => string | number;
  renderCells: (row: T) => React.ReactNode; empty: string; minWidth: string;
}) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-sm text-zinc-500">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${minWidth} text-left text-sm`}>
        <thead className="bg-zinc-50 text-xs text-zinc-500">
          <tr>{headers.map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((r, i) => <tr key={keyOf(r, i)}>{renderCells(r)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Dashboard({ data }: { data: AdminDashboard }) {
  const maxDaily = Math.max(1, ...data.dailyMessages.map((d) => d.count));
  const kindEntries = Object.entries(data.messageKindCounts).sort((a, b) => b[1] - a[1]);
  const submitted = eventValue(data, "question_submit"), completed = eventValue(data, "question_complete");
  const completionRate = submitted ? Math.round((completed / submitted) * 100) : 0;

  const metrics: [string, string | number, string, React.ReactNode][] = [
    ["注册用户", data.authUsers.length, "Supabase Auth 前 100 个", <Users key="u" size={18} />],
    ["会话", countValue(data, "会话"), "云端 conversations", <MessageSquareText key="c" size={18} />],
    ["消息", countValue(data, "消息"), "云端 messages", <BarChart3 key="m" size={18} />],
    ["7日活跃", data.activeUsers7d, `24小时活跃 ${data.activeUsers24h}`, <Activity key="a" size={18} />],
    ["命盘", countValue(data, "命盘"), "已保存 user_charts", <Sparkles key="z" size={18} />],
    ["预测复盘", countValue(data, "预测复盘"), "已保存 prediction_records", <ShieldCheck key="r" size={18} />],
  ];

  const funnel: [string, string | number, string][] = [
    ["独立访客", data.uniqueVisitors7d, `${data.uniqueSessions7d} 个会话`],
    ["提交问题", submitted, `${eventValue(data, "page_view")} 次访问`],
    ["完成回答", completed, `完成率 ${completionRate}%`],
    ["首段文字中位数", fmtMs(data.medianFirstTextMs), "从发送到有效文字"],
    ["完整回答中位数", fmtMs(data.medianCompletionMs), "从发送到完成"],
    ["图谱成功率", data.mapSuccessRate == null ? "-" : `${data.mapSuccessRate}%`, `${eventValue(data, "map_success")} 成功 / ${eventValue(data, "map_failure")} 失败`],
    ["回答反馈", data.feedback.helpful + data.feedback.needsWork, `${data.feedback.helpful} 有帮助 / ${data.feedback.needsWork} 需改进`],
  ];

  return (
    <main className="min-h-dvh bg-zinc-50 text-zinc-950">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand text-white"><Database size={20} /></div>
          <div>
            <h1 className="text-base font-semibold">建联后台</h1>
            <p className="text-xs text-zinc-500">数据更新时间：{fmtDate(data.generatedAt)}</p>
          </div>
          <form action="/admin/logout" method="post" className="ml-auto">
            <button className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm text-zinc-600 transition-colors hover:bg-zinc-100">
              <LogOut size={16} />退出
            </button>
          </form>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5">
        {data.errors.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
            <div className="flex items-center gap-2 font-medium"><AlertTriangle size={16} />有些数据暂时读不到</div>
            <div className="mt-1 text-xs">{data.errors.join("；")}</div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          {metrics.map(([title, value, note, icon]) => (
            <div key={title} className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm text-zinc-500">{title}</div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600">{icon}</div>
              </div>
              <div className="mt-3 text-3xl font-semibold tracking-tight text-zinc-950">{value}</div>
              <div className="mt-1 text-xs text-zinc-500">{note}</div>
            </div>
          ))}
        </div>

        <Section title="产品漏斗与性能" right={<span className="text-xs text-zinc-400">最近 7 天</span>}>
          <div className="grid gap-px bg-zinc-100 sm:grid-cols-2 xl:grid-cols-6">
            {funnel.map(([title, value, note]) => (
              <div key={title} className="bg-white px-4 py-4">
                <div className="text-xs text-zinc-500">{title}</div>
                <div className="mt-2 text-2xl font-semibold text-zinc-950">{value}</div>
                <div className="mt-1 text-[11px] text-zinc-400">{note}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="最近浏览器 Session" right={<span className="text-xs text-zinc-400">最近 7 天 · 不含问题正文</span>}>
          <DataTable
            minWidth="min-w-[980px]"
            headers={["最近活动", "Session ID", "登录用户", "事件", "问题/完成", "模式", "最后事件"]}
            rows={data.recentSessions}
            keyOf={(s) => s.session_id}
            empty="最近 7 天还没有浏览器 Session 事件。"
            renderCells={(s) => (
              <>
                <td className="whitespace-nowrap px-4 py-3 text-zinc-500">{fmtDate(s.last_seen)}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(s.session_id)}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(s.user_id || s.anonymous_id)}</td>
                <td className="px-4 py-3 text-zinc-700">{s.event_count}</td>
                <td className="px-4 py-3 text-zinc-700">{s.question_count} / {s.completed_count}</td>
                <td className="px-4 py-3 text-xs text-zinc-600">{s.modes.length ? s.modes.join("、") : "-"}</td>
                <td className="px-4 py-3 text-xs text-zinc-500">{s.last_event || "-"}</td>
              </>
            )}
          />
        </Section>

        <Section title="Hermes 最近运行" right={<span className="text-xs text-zinc-400">不记录问题正文</span>}>
          <DataTable
            minWidth="min-w-[1060px]"
            headers={["时间", "类型", "模型", "Session", "云端会话", "首段文字", "总耗时", "工具", "结构化", "状态"]}
            rows={data.recentRuns.slice(0, 30)}
            keyOf={(r, i) => r.request_id || i}
            empty="Hermes 更新后会在这里显示运行耗时、工具调用和错误。"
            renderCells={(r) => (
              <>
                <td className="px-4 py-3 text-xs text-zinc-500">{fmtDate(r.started_at)}</td>
                <td className="px-4 py-3">{KIND_LABELS[r.intent || ""] || r.intent || "-"}</td>
                <td className="px-4 py-3 text-xs text-zinc-600">{r.model || "default"}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(r.session_id)}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(r.conversation_id)}</td>
                <td className="px-4 py-3 text-xs">{fmtMs(r.first_text_ms)}</td>
                <td className="px-4 py-3 text-xs">{fmtMs(r.duration_ms)}</td>
                <td className="px-4 py-3 text-xs">{r.tool_calls ?? 0}</td>
                <td className="px-4 py-3 text-xs">{r.structured ? "是" : "否"}</td>
                <td className={`px-4 py-3 text-xs ${r.status === "ok" ? "text-emerald-600" : "text-rose-600"}`}>{r.status || "-"}</td>
              </>
            )}
          />
        </Section>

        <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
          <Section title="最近会话">
            <DataTable
              minWidth="min-w-[720px]"
              headers={["标题", "用户", "会话 ID", "更新时间"]}
              rows={data.recentConversations}
              keyOf={(c) => c.id}
              empty="还没有云端会话。"
              renderCells={(c) => (
                <>
                  <td className="max-w-[360px] px-4 py-3 font-medium text-zinc-800">{truncate(c.title, 54)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(c.user_id)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(c.id)}</td>
                  <td className="px-4 py-3 text-zinc-500">{fmtDate(c.updated_at)}</td>
                </>
              )}
            />
          </Section>

          <Section title="消息类型" right={<span className="text-xs text-zinc-500">近 7 日用户消息</span>}>
            <div className="space-y-3 p-4">
              {kindEntries.length ? kindEntries.map(([kind, count]) => (
                <div key={kind}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium">{KIND_LABELS[kind] ?? kind}</span>
                    <span className="text-zinc-500">{count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-100">
                    <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.max(8, (count / Math.max(1, kindEntries[0][1])) * 100)}%` }} />
                  </div>
                </div>
              )) : <div className="px-4 py-8 text-center text-sm text-zinc-500">近 7 日暂无用户消息。</div>}
            </div>
          </Section>
        </div>

        <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
          <Section title="消息趋势" right={<span className="text-xs text-zinc-500">近 7 日</span>}>
            <div className="flex h-56 items-end gap-2 p-4">
              {data.dailyMessages.map((d) => (
                <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <div className="w-full rounded-t-md bg-brand" style={{ height: `${Math.max(4, (d.count / maxDaily) * 170)}px` }} title={`${d.date}: ${d.count}`} />
                  <div className="text-[11px] text-zinc-500">{d.date.slice(5)}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="最近消息">
            <DataTable
              minWidth="min-w-[860px]"
              headers={["时间", "角色", "类型", "内容", "模型/视角"]}
              rows={data.recentMessages}
              keyOf={(m, i) => m.id ?? `${m.conversation_id}-${i}`}
              empty="还没有云端消息。"
              renderCells={(m) => (
                <>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-500">{fmtDate(m.created_at)}</td>
                  <td className="px-4 py-3"><span className="rounded-md bg-zinc-100 px-2 py-1 text-xs text-zinc-600">{m.role}</span></td>
                  <td className="px-4 py-3 text-zinc-500">{m.kind ? KIND_LABELS[m.kind] ?? m.kind : "-"}</td>
                  <td className="max-w-[420px] px-4 py-3 text-zinc-800">{truncate(m.content)}</td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{m.model || "-"}{m.persona ? ` / ${m.persona}` : ""}</td>
                </>
              )}
            />
          </Section>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <Section title="认证用户" right={<span className="text-xs text-zinc-500">最多显示 100 个</span>}>
            <DataTable
              minWidth="min-w-[620px]"
              headers={["邮箱", "用户 ID", "注册", "最近登录"]}
              rows={data.authUsers}
              keyOf={(u) => u.id}
              empty="还没有认证用户。"
              renderCells={(u) => (
                <>
                  <td className="px-4 py-3 font-medium text-zinc-800">{u.email ?? "-"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(u.id)}</td>
                  <td className="px-4 py-3 text-zinc-500">{fmtDate(u.created_at)}</td>
                  <td className="px-4 py-3 text-zinc-500">{fmtDate(u.last_sign_in_at)}</td>
                </>
              )}
            />
          </Section>

          <Section title="命盘数据">
            <DataTable
              minWidth="min-w-[520px]"
              headers={["用户", "系统", "更新时间"]}
              rows={data.recentCharts}
              keyOf={(c) => `${c.user_id}-${c.updated_at}`}
              empty="还没有保存命盘。"
              renderCells={(c) => (
                <>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-500">{shortId(c.user_id)}</td>
                  <td className="px-4 py-3 text-zinc-700">{c.system ?? "-"}</td>
                  <td className="px-4 py-3 text-zinc-500">{fmtDate(c.updated_at)}</td>
                </>
              )}
            />
          </Section>
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-950">
          <div className="flex items-center gap-2 font-medium"><ShieldCheck size={16} />数据边界</div>
          <p className="mt-1 text-xs">后台不会保存匿名用户的问题正文；产品事件只记录随机匿名 ID、功能类型、耗时和成功状态。登录用户的会话与命盘仍按 Supabase user_id 隔离。</p>
        </div>
      </div>
    </main>
  );
}

export default async function AdminPage({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const params = await searchParams;
  const status = adminConfigStatus();
  if (!status.ready) return <SetupPanel missing={status.missing} />;
  if (!(await isAdminAuthenticated())) return <LoginPanel error={params?.error} />;
  return <Dashboard data={await loadAdminDashboard()} />;
}
