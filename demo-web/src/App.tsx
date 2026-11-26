import { useCallback, useEffect, useState } from "react";
import { Activity, ExternalLink, Sparkles } from "lucide-react";
import { DemoScreen } from "./components/DemoScreen";
import { MonitorScreen } from "./components/MonitorScreen";
import type { MonitorResponse, ProbeResponse } from "./types";

type Tab = "demo" | "monitor";

export default function App() {
  const [tab, setTab] = useState<Tab>("demo");
  const [probe, setProbe] = useState<ProbeResponse | null>(null);
  const [monitor, setMonitor] = useState<MonitorResponse | null>(null);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const refreshProbe = useCallback(async () => {
    try {
      const res = await fetch("/api/probe?target=all");
      if (res.ok) {
        setProbe((await res.json()) as ProbeResponse);
      }
    } catch {
      // ignore transient network errors on poll
    }
  }, []);

  const refreshMonitor = useCallback(async () => {
    setMonitorLoading(true);
    try {
      const res = await fetch("/api/monitor?limit=200");
      const json = (await res.json()) as MonitorResponse;
      if (!res.ok) {
        setMonitorError(json.error || `HTTP ${res.status}`);
      } else {
        setMonitor(json);
        setMonitorError(null);
      }
    } catch (err) {
      setMonitorError(err instanceof Error ? err.message : "Network error");
    } finally {
      setMonitorLoading(false);
    }
  }, []);

  const handleClearLogs = useCallback(async () => {
    await fetch("/api/monitor", { method: "DELETE" });
    await refreshMonitor();
  }, [refreshMonitor]);

  const handleResetLimits = useCallback(
    async (opts: { reset_rate_limit: boolean; reset_budget: boolean }) => {
      await fetch("/api/monitor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      });
      await refreshMonitor();
    },
    [refreshMonitor]
  );

  useEffect(() => {
    refreshProbe();
    refreshMonitor();
  }, [refreshProbe, refreshMonitor]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      refreshMonitor();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, refreshMonitor]);

  const isHealthy = Boolean(probe?.health?.ok && probe?.ready?.ok);
  const backendUrl =
    monitor?.backend_url ||
    probe?.backend_url ||
    "https://lab14-production-ff72153b.up.railway.app";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 font-bold text-white shadow-lg shadow-indigo-500/20">
              D14
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                AI Agent Production Console
              </h1>
              <a
                href={backendUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-300"
              >
                {backendUrl.replace(/^https?:\/\//, "")}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Primary Screen Tabs */}
          <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setTab("demo")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                tab === "demo"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Màn hình Demo
            </button>
            <button
              type="button"
              onClick={() => setTab("monitor")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                tab === "monitor"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Màn hình Monitor &amp; Logs
              {monitor && (
                <span className="rounded-full bg-slate-950/70 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                  {monitor.logs.length}
                </span>
              )}
            </button>
          </nav>

          {/* Live Health Pill */}
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                isHealthy
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isHealthy ? "animate-pulse bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {isHealthy ? "Railway Online · Redis OK" : "Checking Backend..."}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {tab === "demo" ? (
          <DemoScreen
            stats={monitor?.stats ?? null}
            probe={probe}
            onRefreshProbe={refreshProbe}
            onRefreshMonitor={refreshMonitor}
            onResetLimits={handleResetLimits}
            onGoToMonitor={() => setTab("monitor")}
          />
        ) : (
          <MonitorScreen
            data={monitor}
            loading={monitorLoading}
            error={monitorError}
            autoRefresh={autoRefresh}
            onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
            onRefresh={refreshMonitor}
            onClearLogs={handleClearLogs}
            onResetLimits={handleResetLimits}
          />
        )}
      </main>
    </div>
  );
}
