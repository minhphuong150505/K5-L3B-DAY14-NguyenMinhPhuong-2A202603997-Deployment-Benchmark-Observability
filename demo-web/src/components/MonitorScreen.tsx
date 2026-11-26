import { useMemo, useState } from "react";
import {
  Activity,
  Check,
  Coins,
  Copy,
  Database,
  Download,
  FileJson,
  Filter,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Trash2,
  X,
} from "lucide-react";
import type { LogEntry, LogFilters, MonitorResponse } from "../types";
import {
  exportLogsToCsv,
  filterLogs,
  formatLocalTime,
  formatUptime,
  formatUsd,
} from "../lib/format";

interface MonitorScreenProps {
  data: MonitorResponse | null;
  loading: boolean;
  error: string | null;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  onRefresh: () => Promise<void>;
  onClearLogs: () => Promise<void>;
  onResetLimits: (opts: { reset_rate_limit: boolean; reset_budget: boolean }) => Promise<void>;
}

function levelBadge(lvl?: string) {
  const up = String(lvl || "INFO").toUpperCase();
  if (up === "ERROR" || up === "CRITICAL") {
    return "bg-rose-500/15 text-rose-300 border-rose-500/30";
  }
  if (up === "WARNING" || up === "WARN") {
    return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  }
  return "bg-sky-500/15 text-sky-300 border-sky-500/30";
}

function statusPill(status?: number) {
  if (typeof status !== "number") return null;
  let cls = "bg-slate-800 text-slate-300 border-slate-700";
  if (status >= 200 && status < 300) cls = "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  else if (status === 401 || status === 403) cls = "bg-amber-500/15 text-amber-300 border-amber-500/30";
  else if (status === 429) cls = "bg-orange-500/15 text-orange-300 border-orange-500/30";
  else if (status === 402) cls = "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30";
  else if (status >= 500) cls = "bg-rose-500/15 text-rose-300 border-rose-500/30";

  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${cls}`}>
      {status}
    </span>
  );
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function MonitorScreen({
  data,
  loading,
  error,
  autoRefresh,
  onToggleAutoRefresh,
  onRefresh,
  onClearLogs,
  onResetLimits,
}: MonitorScreenProps) {
  const [filters, setFilters] = useState<LogFilters>({
    event: "ALL",
    level: "ALL",
    status: "ALL",
    query: "",
  });
  const [selectedLog, setSelectedLog] = useState<LogEntry | null>(null);
  const [copied, setCopied] = useState(false);

  const logs = data?.logs ?? [];
  const stats = data?.stats ?? null;

  const filteredLogs = useMemo(() => filterLogs(logs, filters), [logs, filters]);

  const uniqueEvents = useMemo(() => {
    const set = new Set<string>();
    logs.forEach((l) => {
      if (l.event) set.add(l.event);
    });
    return Array.from(set).sort();
  }, [logs]);

  const latencies = stats?.recent_latencies ?? [];
  const maxLat = Math.max(10, ...latencies.map((l) => l.ms));

  function handleCopyJson(log: LogEntry) {
    navigator.clipboard.writeText(JSON.stringify(log, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Observability &amp; Structured JSON Log Monitor</h2>
            <p className="text-xs text-slate-400">
              Dữ liệu trực tiếp từ Redis (<code>logs:recent</code>, sliding window &amp; daily cost) · Cập nhật lần cuối:{" "}
              <span className="font-mono text-slate-300">{formatLocalTime(data?.fetched_at)}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              autoRefresh
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-slate-700 bg-slate-800 text-slate-300"
            }`}
          >
            {autoRefresh ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {autoRefresh ? "Live 3s" : "Tạm dừng"}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={() => onResetLimits({ reset_rate_limit: true, reset_budget: false })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Rate Limit
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                JSON.stringify(filteredLogs, null, 2),
                `agent-logs-${Date.now()}.json`,
                "application/json"
              )
            }
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
          >
            <FileJson className="h-3.5 w-3.5" />
            JSON
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                exportLogsToCsv(filteredLogs),
                `agent-logs-${Date.now()}.csv`,
                "text/csv;charset=utf-8"
              )
            }
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => onClearLogs()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xoá Logs
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <strong>Lỗi kết nối Monitor:</strong> {error}
        </div>
      )}

      {/* 4 Golden Signals & LLM KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Service & Redis */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Server className="h-3.5 w-3.5 text-emerald-400" />
              Service &amp; Redis
            </span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-300">
              {stats?.environment ?? "—"}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={`text-xl font-bold ${stats?.ready ? "text-emerald-400" : "text-rose-400"}`}>
              {stats ? (stats.ready ? "HEALTHY" : "DEGRADED") : "—"}
            </span>
            <span className="font-mono text-xs text-slate-400">
              uptime {stats ? formatUptime(stats.uptime_seconds) : "—"}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-400">
            <Database className="h-3.5 w-3.5 text-sky-400" />
            Redis: <strong className={stats?.ready ? "text-emerald-300" : "text-rose-300"}>{stats?.ready ? "Connected" : "Disconnected"}</strong>
          </div>
        </div>

        {/* Card 2: Traffic & Status */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Traffic &amp; Error Rate</span>
            <span
              className={`font-mono font-semibold ${
                (stats?.summary.error_rate_pct ?? 0) > 10 ? "text-rose-400" : "text-emerald-400"
              }`}
            >
              {stats ? `${stats.summary.error_rate_pct}% non-2xx` : "—"}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{stats?.summary.total_requests ?? 0}</span>
            <span className="text-xs text-slate-400">
              HTTP reqs ({stats?.summary.total_ask_calls ?? 0} /ask ok)
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px]">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
              2xx: {stats?.summary.status_counts["2xx"] ?? 0}
            </span>
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
              401: {stats?.summary.status_counts["401"] ?? 0}
            </span>
            <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-orange-300">
              429: {stats?.summary.status_counts["429"] ?? 0}
            </span>
            <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-300">
              402: {stats?.summary.status_counts["402"] ?? 0}
            </span>
            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
              5xx: {stats?.summary.status_counts["5xx"] ?? 0}
            </span>
          </div>
        </div>

        {/* Card 3: Latency Percentiles */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Latency (Recent Window)</span>
            <span className="font-mono text-[11px] text-slate-400">
              avg {stats?.summary.latency_ms.avg ?? 0}ms
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-3">
            <div>
              <span className="text-2xl font-bold text-sky-300">{stats?.summary.latency_ms.p95 ?? 0}</span>
              <span className="ml-1 text-xs text-slate-400">ms p95</span>
            </div>
            <div className="font-mono text-xs text-slate-400">
              p50: {stats?.summary.latency_ms.p50 ?? 0}ms · max: {stats?.summary.latency_ms.max ?? 0}ms
            </div>
          </div>
          {/* Mini Latency Sparkline */}
          <div className="mt-3 flex h-8 items-end gap-0.5">
            {latencies.length === 0 ? (
              <span className="text-[11px] text-slate-600">Chưa có dữ liệu latency</span>
            ) : (
              latencies.map((pt, idx) => {
                const h = Math.max(12, Math.round((pt.ms / maxLat) * 100));
                const color =
                  pt.status >= 500
                    ? "bg-rose-500"
                    : pt.status >= 400
                    ? "bg-amber-400"
                    : "bg-sky-400/80";
                return (
                  <div
                    key={`${pt.ts}-${idx}`}
                    title={`${pt.path} · HTTP ${pt.status} · ${pt.ms}ms`}
                    className={`flex-1 rounded-t-sm ${color}`}
                    style={{ height: `${h}%` }}
                  />
                );
              })
            )}
          </div>
        </div>

        {/* Card 4: Rate Limit + Cost Guard */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              Cost &amp; Rate Quota
            </span>
            <span className="font-mono text-[11px] text-slate-300">
              RL: {stats?.rate_limit.used_in_window ?? 0}/{stats?.rate_limit.limit_per_minute ?? 10}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-xl font-bold text-amber-300">
              {formatUsd(stats?.budget.spent_usd ?? 0)}
            </span>
            <span className="text-xs text-slate-400">
              / ${(stats?.budget.daily_budget_usd ?? 1).toFixed(2)}
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              In: <strong className="text-slate-200">{stats?.summary.total_input_tokens ?? 0}</strong> tok
            </span>
            <span>
              Out: <strong className="text-slate-200">{stats?.summary.total_output_tokens ?? 0}</strong> tok
            </span>
          </div>
        </div>
      </div>

      {/* Filter Bar + Log Table + JSON Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div
          className={`flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 ${
            selectedLog ? "lg:col-span-7 xl:col-span-8" : "lg:col-span-12"
          }`}
        >
          {/* Filter Controls */}
          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-800 p-4">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={filters.query}
                onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
                placeholder="Tìm kiếm trong log JSON (path, user_id, question, status...)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-slate-500" />
              <select
                value={filters.event}
                onChange={(e) => setFilters((f) => ({ ...f, event: e.target.value }))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="ALL">Event: Tất cả</option>
                {uniqueEvents.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>

              <select
                value={filters.level}
                onChange={(e) => setFilters((f) => ({ ...f, level: e.target.value }))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="ALL">Level: Tất cả</option>
                <option value="INFO">INFO</option>
                <option value="WARNING">WARNING</option>
                <option value="ERROR">ERROR</option>
              </select>

              <select
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="ALL">Status: Tất cả</option>
                <option value="2xx">2xx</option>
                <option value="401">401</option>
                <option value="402">402</option>
                <option value="429">429</option>
                <option value="5xx">5xx</option>
              </select>

              <span className="rounded-lg bg-slate-800 px-2.5 py-2 font-mono text-[11px] text-slate-300">
                {filteredLogs.length} / {logs.length}
              </span>
            </div>
          </div>

          {/* Log Table */}
          <div className="overflow-x-auto" style={{ maxHeight: "520px" }}>
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-950 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="border-b border-slate-800 px-4 py-2.5">Thời gian</th>
                  <th className="border-b border-slate-800 px-3 py-2.5">Level</th>
                  <th className="border-b border-slate-800 px-3 py-2.5">Event</th>
                  <th className="border-b border-slate-800 px-3 py-2.5">Status</th>
                  <th className="border-b border-slate-800 px-3 py-2.5">Latency</th>
                  <th className="border-b border-slate-800 px-4 py-2.5">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      Không có bản ghi log nào khớp bộ lọc. Hãy gửi thử request bên tab <strong>Live Demo</strong>!
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log, i) => {
                    const active = selectedLog === log;
                    const summary =
                      log.event === "http_request"
                        ? `${log.method ?? ""} ${log.path ?? ""}`
                        : log.event === "agent_ask"
                        ? `@${log.user_id ?? "anon"} · "${log.question_preview ?? ""}" (${log.input_tokens ?? 0}/${log.output_tokens ?? 0} tok · ${formatUsd(Number(log.cost_usd ?? 0))})`
                        : JSON.stringify(log).slice(0, 90);
                    return (
                      <tr
                        key={`${log.ts}-${i}`}
                        onClick={() => setSelectedLog(log)}
                        className={`cursor-pointer transition ${
                          active ? "bg-indigo-500/15" : "hover:bg-slate-800/50"
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-400">
                          {formatLocalTime(log.ts)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span
                            className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${levelBadge(log.lvl)}`}
                          >
                            {log.lvl}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-indigo-300">
                          {log.event ?? "log"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">{statusPill(log.status) ?? "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-300">
                          {typeof log.ms === "number" ? `${log.ms} ms` : "—"}
                        </td>
                        <td className="max-w-md truncate px-4 py-2.5 text-slate-300">{summary}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* JSON Inspector Panel */}
        {selectedLog && (
          <div className="flex flex-col rounded-2xl border border-indigo-500/30 bg-slate-900/90 lg:col-span-5 xl:col-span-4">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  JSON Log Inspector
                </h3>
                <p className="font-mono text-[11px] text-slate-400">{selectedLog.ts}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopyJson(selectedLog)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Đã copy" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="Close inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs leading-relaxed text-emerald-200">
                {JSON.stringify(selectedLog, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
