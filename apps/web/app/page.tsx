"use client";

import { useEffect, useState } from "react";
import { ZiweiWorkbench } from "@/components/ziwei/ZiweiWorkbench";
import { FutureSimulatorApp } from "@/components/FutureSimulatorApp";

type WorkspaceMode = "ziwei" | "future";

export default function Home() {
  const [mode, setMode] = useState<WorkspaceMode>("ziwei");

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode") === "future") {
        setMode("future");
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  if (mode === "future") {
    return <FutureSimulatorApp onSwitchToZiwei={() => setMode("ziwei")} />;
  }

  return <ZiweiWorkbench onSwitchToFuture={() => setMode("future")} />;
}
