import type { Metadata } from "next";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Database,
  LockKeyhole,
  LogOut,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import {
  adminConfigStatus,
  isAdminAuthenticated,
  loadAdminDashboard,
  type AdminDashboard,
} from "@/lib/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "后台",
  robots: {
    index: false,
    follow: false,
  },
};

const KIND_LABELS: Record<string, string> = {
  future: "未来推演",
  stocks: "全球选股",
  fate: "个人命盘",
  normal: "普通问答",
};

function fmtDate(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Shanghai",
  }).format(new Date(value));
}

function truncate(value: string | null | undefined, max = 92) {
  if (!value) return "-";
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

function shortId(value: string | null | undefined) {
  if (!value) return "-";
  return value.length > 10 ? `${value.slice(0, 6)}...${value.slice(-4)}` : value;
}

function countValue(data: AdminDashboard, label: string) {
  return data.counts.find((c) => c.label === label)?.value ?? 0;
}

function eventValue(data: AdminDashboard, name: string) {
  return data.eventCounts[name] ?? 0;
}

function fmtMs(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "-";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} 秒`;
}

function SetupPanel({ missing }: { missing: string[] }) {
  return (
    <main className="min-h-dvh bg-zinc-950 px-4 py-10 text-zinc-50">
      <section className="mx-auto max-w-2xl rounded-lg border border-amber-400/25 bg-amber-400/10 p-6">
        <div className="flex items-center gap-3">
          <AlertTriangle className="text-amber-300" size={22} />
          <h1 className="text-xl font-semibold">后台尚未启用</h1>
        </div>
        <p className="mt-4 text-sm leading-6 text-zinc-300">
          为了避免后台裸奔，缺少必要环境变量时 `/admin` 会自动关闭。补齐下面变量后重新部署即可启用。
        </p>
        <div className="mt-4 grid gap-2">
          {missing.map((name) => (
            <code
              key={name}
              className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-amber-100"
            >
              {name}
            </code>
          ))}
        </div>
      </section>
    </main>
  );
}

function LoginPanel({ error }: { error?: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 text-zinc-50">
      <section className="w-full max-w-sm rounded-lg border border-white/10 bg-white/[0.04] p-6 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand text-white">
          <LockKeyhole size={20} />
        </div>
        <h1 className="mt-5 text-2xl font-semibold">建联后台</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">
          输入后台口令后可查看用户、会话、消息，以及历史遗留的命盘数据。
        </p>
        {error === "bad-password" ? (
          <div className="mt-4 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2 text-sm text-red-200">
            口令不正确。
          </div>
        ) : null}
        {error === "rate-limited" ? (
          <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
            尝试过于频繁,请稍后再试。
          </div>
        ) : null}
        <form action="/admin/login" method="post" className="mt-5 space-y-3">
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="后台口令"
            className="h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm outline-none transition-colors placeholder:text-zinc-600 focus:border-brand"
          />
          <button className="h-11 w-full rounded-lg bg-brand text-sm font-medium text-white transition-opacity hover:opacity-90">
            进入后台
          </button>
        </form>
      </section>
    </main>
  );
}

function Metric({
  title,
  value,
  note,
  icon,
}: {
  title: string;
  value: string | number;
  note: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-zinc-500">{title}</div>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600">
          {icon}
        </div>
      </div>
      <div className="mt-3 text-3xl font-semibold tracking-tight text-zinc-950">{value}</div>
      <div className="mt-1 text-xs text-zinc-500">{note}</div>
    </div>
  );
}

function Section({
  title,
  children,
  right,
}: {
  title: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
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

function EmptyRow({ text }: { text: string }) {
  return <div className="px-4 py-8 text-center text-sm text-zinc-500">{text}</div>;
}

function Dashboard({ data }: { data: AdminDashboard }) {
  const maxDaily = Math.max(1, ...data.dailyMessages.map((d) => d.count));
  const kindEntries = Object.entries(data.messageKindCounts).sort((a, b) => b[1] - a[1]);
  const submitted = eventValue(data, "question_submit");
  const completed = eventValue(data, "question_complete");
  const completionRate = submitted ? Math.round((completed / submitted) * 100) : 0;

  return (
    <main className="min-h-dvh bg-zinc-50 text-zinc-950">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand text-white">
            <Database size={20} />
          </div>
          <div>
            <h1 className="text-base font-semibold">建联后台</h1>
            <p className="text-xs text-zinc-500">数据更新时间：{fmtDate(data.generatedAt)}</p>
          </div>
          <form action="/admin/logout" method="post" className="ml-auto">
            <button className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm text-zinc-600 transition-colors hover:bg-zinc-100">
              <LogOut size={16} />
              退出
            </button>
          </form>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5">
        {data.errors.length ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle size={16} />
              有些数据暂时读不到
            </div>
            <div className="mt-1 text-xs">{data.errors.join("；")}</div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <Metric
            title="注册用户"
            value={data.authUsers.length}
            note="Supabase Auth 前 100 个"
            icon={<Users size={18} />}
          />
          <Metric
            title="会话"
            value={countValue(data, "会话")}
            note="云端 conversations"
            icon={<MessageSquareText size={18} />}
          />
          <Metric
            title="消息"
            value={countValue(data, "消息")}
            note="云端 messages"
            icon={<BarChart3 size={18} />}
          />
          <Metric
            title="7日活跃"
            value={data.activeUsers7d}
            note={`24小时活跃 ${data.activeUsers24h}`}
            icon={<Activity size={18} />}
          />
          <Metric
            title="命盘"
            value={countValue(data, "命盘")}
            note="已保存 user_charts"
            icon={<Sparkles size={18} />}
          />
          <Metric
            title="预测复盘"
            value={countValue(data, "预测复盘")}
            note="已保存 prediction_records"
            icon={<ShieldCheck size={18} />}
          />
        </div>

        <Section title="产品漏斗与性能" right={<span className="text-xs text-zinc-400">最近 7 天</span>}>
          <div className="grid gap-px bg-zinc-100 sm:grid-cols-2 xl:grid-cols-6">
            {[
              ["独立访客", data.uniqueVisitors7d, `${data.uniqueSessions7d} 个会话`],
              ["提交问题", submitted, `${eventValue(data, "page_view")} 次访问`],
              ["完成回答", completed, `完成率 ${completionRate}%`],
              ["首段文字中位数", fmtMs(data.medianFirstTextMs), "从发送到有效文字"],
              ["完整回答中位数", fmtMs(data.medianCompletionMs), "从发送到完成"],
              ["图谱成功率", data.mapSuccessRate == null ? "-" : `${data.mapSuccessRate}%`, `${eventValue(data, "map_success")} 成功 / ${eventValue(data, "map_failure")} 失败`],
              ["回答反馈", data.feedback.helpful + data.feedback.needsWork, `${data.feedback.helpful} 有帮助 / ${data.feedback.needsWork} 需改进`],
            ].map(([title, value, note]) => (
              <div key={String(title)} className="bg-white px-4 py-4">
                <div className="text-xs text-zinc-500">{title}</div>
                <div className="mt-2 text-2xl font-semibold text-zinc-950">{value}</div>
                <div className="mt-1 text-[11px] text-zinc-400">{note}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="最近浏览器 Session"
          right={<span className="text-xs text-zinc-400">最近 7 天 · 不含问题正文</span>}
        >
          {data.recentSessions.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">最近活动</th>
                    <th className="px-4 py-3 font-medium">Session ID</th>
                    <th className="px-4 py-3 font-medium">登录用户</th>
                    <th className="px-4 py-3 font-medium">事件</th>
                    <th className="px-4 py-3 font-medium">问题/完成</th>
                    <th className="px-4 py-3 font-medium">模式</th>
                    <th className="px-4 py-3 font-medium">最后事件</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.recentSessions.map((session) => (
                    <tr key={session.session_id}>
                      <td className="whitespace-nowrap px-4 py-3 text-zinc-500">
                        {fmtDate(session.last_seen)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {shortId(session.session_id)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {shortId(session.user_id || session.anonymous_id)}
                      </td>
                      <td className="px-4 py-3 text-zinc-700">{session.event_count}</td>
                      <td className="px-4 py-3 text-zinc-700">
                        {session.question_count} / {session.completed_count}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {session.modes.length ? session.modes.join("、") : "-"}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-500">
                        {session.last_event || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyRow text="最近 7 天还没有浏览器 Session 事件。" />
          )}
        </Section>

        <Section title="Hermes 最近运行" right={<span className="text-xs text-zinc-400">不记录问题正文</span>}>
          {data.recentRuns.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1060px] text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">时间</th>
                    <th className="px-4 py-3 font-medium">类型</th>
                    <th className="px-4 py-3 font-medium">模型</th>
                    <th className="px-4 py-3 font-medium">Session</th>
                    <th className="px-4 py-3 font-medium">云端会话</th>
                    <th className="px-4 py-3 font-medium">首段文字</th>
                    <th className="px-4 py-3 font-medium">总耗时</th>
                    <th className="px-4 py-3 font-medium">工具</th>
                    <th className="px-4 py-3 font-medium">结构化</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.recentRuns.slice(0, 30).map((run, index) => (
                    <tr key={run.request_id || index}>
                      <td className="px-4 py-3 text-xs text-zinc-500">{fmtDate(run.started_at)}</td>
                      <td className="px-4 py-3">{KIND_LABELS[run.intent || ""] || run.intent || "-"}</td>
                      <td className="px-4 py-3 text-xs text-zinc-600">{run.model || "default"}</td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {shortId(run.session_id)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {shortId(run.conversation_id)}
                      </td>
                      <td className="px-4 py-3 text-xs">{fmtMs(run.first_text_ms)}</td>
                      <td className="px-4 py-3 text-xs">{fmtMs(run.duration_ms)}</td>
                      <td className="px-4 py-3 text-xs">{run.tool_calls ?? 0}</td>
                      <td className="px-4 py-3 text-xs">{run.structured ? "是" : "否"}</td>
                      <td className={`px-4 py-3 text-xs ${run.status === "ok" ? "text-emerald-600" : "text-rose-600"}`}>
                        {run.status || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyRow text="Hermes 更新后会在这里显示运行耗时、工具调用和错误。" />
          )}
        </Section>

        <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
          <Section title="最近会话">
            {data.recentConversations.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">标题</th>
                      <th className="px-4 py-3 font-medium">用户</th>
                      <th className="px-4 py-3 font-medium">会话 ID</th>
                      <th className="px-4 py-3 font-medium">更新时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.recentConversations.map((c) => (
                      <tr key={c.id}>
                        <td className="max-w-[360px] px-4 py-3 font-medium text-zinc-800">
                          {truncate(c.title, 54)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                          {shortId(c.user_id)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                          {shortId(c.id)}
                        </td>
                        <td className="px-4 py-3 text-zinc-500">{fmtDate(c.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyRow text="还没有云端会话。" />
            )}
          </Section>

          <Section title="消息类型" right={<span className="text-xs text-zinc-500">近 7 日用户消息</span>}>
            <div className="space-y-3 p-4">
              {kindEntries.length ? (
                kindEntries.map(([kind, count]) => (
                  <div key={kind}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="font-medium">{KIND_LABELS[kind] ?? kind}</span>
                      <span className="text-zinc-500">{count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100">
                      <div
                        className="h-2 rounded-full bg-brand"
                        style={{
                          width: `${Math.max(8, (count / Math.max(1, kindEntries[0][1])) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <EmptyRow text="近 7 日暂无用户消息。" />
              )}
            </div>
          </Section>
        </div>

        <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
          <Section title="消息趋势" right={<span className="text-xs text-zinc-500">近 7 日</span>}>
            <div className="flex h-56 items-end gap-2 p-4">
              {data.dailyMessages.map((d) => (
                <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <div
                    className="w-full rounded-t-md bg-brand"
                    style={{ height: `${Math.max(4, (d.count / maxDaily) * 170)}px` }}
                    title={`${d.date}: ${d.count}`}
                  />
                  <div className="text-[11px] text-zinc-500">{d.date.slice(5)}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="最近消息">
            {data.recentMessages.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">时间</th>
                      <th className="px-4 py-3 font-medium">角色</th>
                      <th className="px-4 py-3 font-medium">类型</th>
                      <th className="px-4 py-3 font-medium">内容</th>
                      <th className="px-4 py-3 font-medium">模型/视角</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.recentMessages.map((m, idx) => (
                      <tr key={m.id ?? `${m.conversation_id}-${idx}`}>
                        <td className="whitespace-nowrap px-4 py-3 text-zinc-500">
                          {fmtDate(m.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-md bg-zinc-100 px-2 py-1 text-xs text-zinc-600">
                            {m.role}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-500">
                          {m.kind ? KIND_LABELS[m.kind] ?? m.kind : "-"}
                        </td>
                        <td className="max-w-[420px] px-4 py-3 text-zinc-800">
                          {truncate(m.content)}
                        </td>
                        <td className="px-4 py-3 text-xs text-zinc-500">
                          {m.model || "-"}
                          {m.persona ? ` / ${m.persona}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyRow text="还没有云端消息。" />
            )}
          </Section>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <Section title="认证用户" right={<span className="text-xs text-zinc-500">最多显示 100 个</span>}>
            {data.authUsers.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">邮箱</th>
                      <th className="px-4 py-3 font-medium">用户 ID</th>
                      <th className="px-4 py-3 font-medium">注册</th>
                      <th className="px-4 py-3 font-medium">最近登录</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.authUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-medium text-zinc-800">{u.email ?? "-"}</td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                          {shortId(u.id)}
                        </td>
                        <td className="px-4 py-3 text-zinc-500">{fmtDate(u.created_at)}</td>
                        <td className="px-4 py-3 text-zinc-500">
                          {fmtDate(u.last_sign_in_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyRow text="还没有认证用户。" />
            )}
          </Section>

          <Section title="命盘数据">
            {data.recentCharts.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">用户</th>
                      <th className="px-4 py-3 font-medium">系统</th>
                      <th className="px-4 py-3 font-medium">更新时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.recentCharts.map((c) => (
                      <tr key={`${c.user_id}-${c.updated_at}`}>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                          {shortId(c.user_id)}
                        </td>
                        <td className="px-4 py-3 text-zinc-700">{c.system ?? "-"}</td>
                        <td className="px-4 py-3 text-zinc-500">{fmtDate(c.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyRow text="还没有保存命盘。" />
            )}
          </Section>
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-950">
          <div className="flex items-center gap-2 font-medium">
            <ShieldCheck size={16} />
            数据边界
          </div>
          <p className="mt-1 text-xs">
            后台不会保存匿名用户的问题正文；产品事件只记录随机匿名 ID、功能类型、耗时和成功状态。登录用户的会话与命盘仍按 Supabase user_id 隔离。
          </p>
        </div>
      </div>
    </main>
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const status = adminConfigStatus();
  if (!status.ready) return <SetupPanel missing={status.missing} />;
  const authed = await isAdminAuthenticated();
  if (!authed) return <LoginPanel error={params?.error} />;
  const data = await loadAdminDashboard();
  return <Dashboard data={data} />;
}
