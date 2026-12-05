"use client";

import { useEffect } from "react";
import { RefreshCw, House } from "lucide-react";
import Link from "next/link";
import { trackProductEvent } from "@/lib/product-analytics";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    trackProductEvent("question_error", { reason: "page_error" });
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--background)] px-5 py-12 text-[var(--foreground)]">
      <section className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-lg font-semibold">页面遇到一点问题</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">刚才的内容没有丢失，可以重新加载继续。</p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
          >
            <RefreshCw size={15} />
            重新加载
          </button>
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-zinc-200 px-4 text-sm text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <House size={15} />
            回到首页
          </Link>
        </div>
      </section>
    </main>
  );
}
