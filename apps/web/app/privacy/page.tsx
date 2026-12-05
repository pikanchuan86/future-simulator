import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "隐私政策 · 未来模拟器",
  description: "未来模拟器如何收集、使用与保护你的数据。",
};

const UPDATED = "2026 年 10 月 26 日";

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <Link
        href="/"
        className="text-sm text-brand transition-colors hover:text-brand-hover"
      >
        ← 返回未来模拟器
      </Link>

      <h1 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">
        隐私政策
      </h1>
      <p className="mt-2 text-sm text-zinc-500">最后更新:{UPDATED}</p>

      <div className="prose prose-zinc mt-8 max-w-none prose-sm dark:prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-h2:mt-8 prose-h2:text-lg prose-a:text-brand dark:prose-a:text-brand">
        <p>
          未来模拟器(jianlian.site,下称「本服务」)帮助你把一个未来问题变成可复盘的预测。
          我们认真对待你的隐私。本政策说明我们收集哪些信息、如何使用、与谁共享,以及你拥有哪些权利。
          使用本服务即表示你已阅读并理解本政策。
        </p>

        <h2>一、我们收集的信息</h2>
        <ul>
          <li>
            <strong>账号信息</strong>:当你注册/登录时,收集邮箱地址(及登录所需的认证信息)。
          </li>
          <li>
            <strong>使用数据</strong>:你的提问内容、推演结果、对话历史,以及你保存在当前浏览器或登录后云同步的「预测记录」。
          </li>
          <li>
            <strong>本地偏好</strong>:语言、所选模型、所选视角等,保存在你浏览器本地(localStorage)。
          </li>
          <li>
            <strong>基础技术信息</strong>:为保障服务与防滥用,可能记录访问时间、粗略的请求来源等最少必要的技术日志。
          </li>
        </ul>

        <h2>二、我们如何使用这些信息</h2>
        <ul>
          <li>生成与流式返回你的推演结果;</li>
          <li>跨设备保存与同步你的对话历史;预测记录登录后可云同步,未登录时保存在当前浏览器;</li>
          <li>统计命中率、改进推演质量;</li>
          <li>保障服务安全、防止滥用。</li>
        </ul>

        <h2>三、第三方处理(重要)</h2>
        <p>
          <strong>回答由部署在运营方本机服务器上的模型生成</strong>,处理完成回答所需的提问、相关对话上下文和检索材料,
          不再发送给 MiniMax 生成回答。本服务并非完全离线,以下环节仍使用第三方服务。
          问题分流使用 TypeSafe 的 Jev 服务,仅提交当前问题及紧邻上一条用户问题的受限长度文本,
          不附带账号标识或完整对话历史。分流前会遮盖识别到的邮箱和手机号,含明显密钥的输入会跳过该服务。
          当推演需要最新事实时,相关检索关键词会发送给联网检索服务(Tavily)。
          这些服务商按其各自的隐私政策处理数据。请不要在提问中输入你不希望被第三方处理的高度敏感信息。
        </p>
        <p>
          账号、登录会话、对话历史等数据存储在我们使用的云数据库(Supabase)中。登录态会保存在你的浏览器中,直到你退出登录或浏览器清除相关数据。
        </p>

        <h2>四、我们不做什么</h2>
        <ul>
          <li>不出售你的个人信息;</li>
          <li>除为提供上述服务所必需外,不向第三方共享你的个人数据;</li>
          <li>不收集出生日期、时辰、性别等命理资料,也不提供排盘或选股服务。</li>
        </ul>

        <h2>五、数据隔离与安全</h2>
        <p>
          每位用户的数据通过行级安全(Row-Level Security)隔离——<strong>你只能访问属于你自己的数据,他人无法读取</strong>。
          数据传输全程加密(HTTPS)。但请理解:互联网传输与存储没有绝对安全,我们尽合理努力保护你的信息。
        </p>

        <h2>六、数据保留与删除</h2>
        <p>
          你可以在产品内删除自己的对话;预测记录可在当前浏览器或登录后的记录页删除。若需删除整个账号,请通过下方邮箱联系我们;我们会在合理期限内清除与你关联的个人数据(法律法规要求保留的除外)。
        </p>

        <h2>七、你的权利</h2>
        <p>你有权访问、更正、导出或删除你的个人数据。如需行使,请通过下方邮箱联系我们。</p>

        <h2>八、未成年人</h2>
        <p>本服务不面向未满 14 周岁的未成年人;若你是未成年人,请在监护人同意与指导下使用。</p>

        <h2>九、政策更新</h2>
        <p>我们可能不时更新本政策。重大变更会在本页更新「最后更新」日期并以适当方式提示。</p>

        <h2>十、免责与定位</h2>
        <p>
          本服务只做一件事:把未来问题拆成路径、概率、依据、反证信号和复盘时间。
          推演基于历史类比与当前信息,<strong>仅供参考与启发,看方向与机制,不预测精确结果,不构成投资、医疗、法律或任何决策建议</strong>。
        </p>

        <h2>十一、联系我们</h2>
        <p>
          如对本政策有任何疑问,或希望行使你的数据权利,请联系:
          <br />
          <strong>{process.env.NEXT_PUBLIC_CONTACT_EMAIL || "privacy@example.com"}</strong>
        </p>
      </div>

      <div className="mt-10 border-t border-black/[0.06] pt-6 dark:border-white/[0.08]">
        <Link
          href="/"
          className="text-sm text-brand transition-colors hover:text-brand-hover"
        >
          ← 返回未来模拟器
        </Link>
      </div>
    </main>
  );
}
