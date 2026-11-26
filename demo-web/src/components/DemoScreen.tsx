import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  KeyRound,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  AskApiResult,
  AuthMode,
  ChatTurn,
  MonitorStats,
  ProbeResponse,
} from "../types";
import { formatLocalTime, formatUsd } from "../lib/format";

interface DemoScreenProps {
  stats: MonitorStats | null;
  probe: ProbeResponse | null;
  onRefreshProbe: () => Promise<void>;
  onRefreshMonitor: () => Promise<void>;
  onResetLimits: (opts: { reset_rate_limit: boolean; reset_budget: boolean }) => Promise<void>;
  onGoToMonitor: () => void;
}

interface BurstResult {
  index: number;
  status: number;
  rtt_ms: number;
  retry_after: string | null;
}

const QUICK_PROMPTS = [
  "What is Docker and why use multi-stage builds?",
  "Explain cloud deployment on Railway",
  "How is agent health check working?",
  "Hello Production AI Agent!",
];

function statusBadgeStyle(status: number) {
  if (status >= 200 && status < 300) {
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  }
  if (status === 401 || status === 403) {
    return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  }
  if (status === 429) {
    return "bg-orange-500/15 text-orange-300 border-orange-500/30";
  }
  if (status === 402) {
    return "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30";
  }
  return "bg-rose-500/15 text-rose-300 border-rose-500/30";
}

function statusLabel(status: number) {
  switch (status) {
    case 200:
      return "200 OK";
    case 401:
      return "401 Unauthorized";
    case 402:
      return "402 Budget Exceeded";
    case 422:
      return "422 Validation Error";
    case 429:
      return "429 Rate Limited";
    case 503:
      return "503 Unavailable";
    default:
      return `HTTP ${status}`;
  }
}

export function DemoScreen({
  stats,
  probe,
  onRefreshProbe,
  onRefreshMonitor,
  onResetLimits,
  onGoToMonitor,
}: DemoScreenProps) {
  const [question, setQuestion] = useState("");
  const [userId, setUserId] = useState("demo-presenter");
  const [authMode, setAuthMode] = useState<AuthMode>("valid");
  const [customKey, setCustomKey] = useState("");
  const [sending, setSending] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [expandedTurn, setExpandedTurn] = useState<string | null>(null);

  const [burstCount, setBurstCount] = useState(12);
  const [burstRunning, setBurstRunning] = useState(false);
  const [burstResults, setBurstResults] = useState<BurstResult[]>([]);
  const [resetting, setResetting] = useState(false);
  const [probing, setProbing] = useState(false);

  async function callAsk(q: string, overrideMode?: AuthMode): Promise<AskApiResult> {
    const mode = overrideMode ?? authMode;
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: q,
        user_id: userId,
        authMode: mode,
        customKey: mode === "custom" ? customKey : undefined,
      }),
    });
    return (await res.json()) as AskApiResult;
  }

  async function handleSend(customQuestion?: string, overrideMode?: AuthMode) {
    const q = customQuestion !== undefined ? customQuestion : question;
    if (sending) return;
    setSending(true);
    try {
      const result = await callAsk(q, overrideMode);
      const turn: ChatTurn = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ts: new Date().toISOString(),
        question: q || "(empty string — test 422)",
        userId,
        authMode: overrideMode ?? authMode,
        result,
      };
      setTurns((prev) => [turn, ...prev]);
      if (customQuestion === undefined) setQuestion("");
      await onRefreshMonitor();
    } finally {
      setSending(false);
    }
  }

  async function handleBurstTest() {
    if (burstRunning) return;
    setBurstRunning(true);
    setBurstResults([]);
    try {
      for (let i = 1; i <= burstCount; i++) {
        const res = await callAsk(`Burst test request #${i}`, "valid");
        setBurstResults((prev) => [
          ...prev,
          {
            index: i,
            status: res.status,
            rtt_ms: res.rtt_ms,
            retry_after: res.retry_after,
          },
        ]);
      }
      await onRefreshMonitor();
    } finally {
      setBurstRunning(false);
    }
  }

  async function handleReset(resetRate: boolean, resetBudget: boolean) {
    setResetting(true);
    try {
      await onResetLimits({ reset_rate_limit: resetRate, reset_budget: resetBudget });
      if (resetRate) setBurstResults([]);
    } finally {
      setResetting(false);
    }
  }

  async function handleProbe() {
    setProbing(true);
    try {
      await onRefreshProbe();
    } finally {
      setProbing(false);
    }
  }

  const rlUsed = stats?.rate_limit.used_in_window ?? 0;
  const rlLimit = stats?.rate_limit.limit_per_minute ?? 10;
  const rlPct = Math.min(100, Math.round((rlUsed / Math.max(1, rlLimit)) * 100));

  const budgetSpent = stats?.budget.spent_usd ?? 0;
  const budgetTotal = stats?.budget.daily_budget_usd ?? 1;
  const budgetPct = Math.min(100, stats?.budget.used_pct ?? 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* LEFT: Interactive Chat & Request Playground */}
      <section className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-7 xl:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Live AI Agent Playground</h2>
              <p className="text-xs text-slate-400">
                Gửi request thật tới <code className="text-indigo-300">POST /ask</code> trên Railway kèm auth, rate limit &amp; cost guard
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => setTurns([])}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xoá phiên chat
              </button>
            )}
            <button
              type="button"
              onClick={onGoToMonitor}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/20"
            >
              <Activity className="h-3.5 w-3.5" />
              Xem Logs Live
            </button>
          </div>
        </div>

        {/* Input Form */}
        <div className="space-y-3 border-b border-slate-800 bg-slate-950/40 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Gợi ý nhanh:
            </span>
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => handleSend(prompt)}
                className="rounded-full border border-slate-700/80 bg-slate-800/70 px-3 py-1 text-xs text-slate-300 transition hover:border-indigo-500/50 hover:bg-indigo-500/15 hover:text-indigo-200 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
            <button
              type="button"
              disabled={sending}
              onClick={() => handleSend("", "valid")}
              className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              Test 422 (Input rỗng)
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) handleSend();
            }}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="user_id"
              aria-label="User ID"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none sm:w-36"
            />
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Nhập câu hỏi cho Production AI Agent..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sending ? "Đang gửi..." : "Gửi /ask"}
            </button>
          </form>
        </div>

        {/* Conversation & Response Feed */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5" style={{ maxHeight: "620px" }}>
          {turns.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-16 text-center">
              <Terminal className="mb-3 h-10 w-10 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">Chưa có request nào trong phiên demo</p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Chọn một câu hỏi gợi ý ở trên, thử chế độ <strong>Missing/Wrong API Key</strong> bên phải để trình diễn HTTP 401, hoặc bấm <strong>Run Burst Test</strong> để kích hoạt HTTP 429 Rate Limit.
              </p>
            </div>
          ) : (
            turns.map((turn) => {
              const { result } = turn;
              const isOpen = expandedTurn === turn.id;
              return (
                <article
                  key={turn.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 transition hover:border-slate-700"
                >
                  {/* Request header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        @{turn.userId}
                      </span>
                      <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-400">
                        auth: {turn.authMode}
                      </span>
                      <span className="text-[11px] text-slate-500">{formatLocalTime(turn.ts)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${statusBadgeStyle(result.status)}`}
                      >
                        {statusLabel(result.status)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-800/80 px-2 py-0.5 text-xs text-slate-300">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {result.rtt_ms} ms
                      </span>
                    </div>
                  </div>

                  {/* Question */}
                  <p className="mb-3 rounded-lg bg-slate-900/90 px-3 py-2 text-sm text-slate-200">
                    <span className="mr-2 font-semibold text-indigo-400">Q:</span>
                    {turn.question}
                  </p>

                  {/* Answer or Error */}
                  {result.ok ? (
                    <div className="space-y-3">
                      <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 text-sm leading-relaxed text-emerald-100">
                        <span className="mr-2 font-semibold text-emerald-400">A:</span>
                        {result.body.answer}
                      </p>
                      {result.body.usage && (
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Zap className="h-3.5 w-3.5 text-sky-400" />
                            Tokens: <strong className="text-slate-200">{result.body.usage.input_tokens}</strong> in /{" "}
                            <strong className="text-slate-200">{result.body.usage.output_tokens}</strong> out
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Coins className="h-3.5 w-3.5 text-amber-400" />
                            Cost: <strong className="text-slate-200">{formatUsd(result.body.usage.cost_usd)}</strong>
                          </span>
                          {typeof result.body.latency_ms === "number" && (
                            <span>
                              Server LLM: <strong className="text-slate-200">{result.body.latency_ms} ms</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      <div>
                        <p className="font-semibold">
                          Backend từ chối request ({statusLabel(result.status)})
                          {result.retry_after ? ` · Retry-After: ${result.retry_after}s` : ""}
                        </p>
                        <p className="mt-0.5 text-rose-300/90">
                          {typeof result.body.detail === "string"
                            ? result.body.detail
                            : JSON.stringify(result.body.detail ?? result.body)}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Raw JSON toggle */}
                  <div className="mt-3 border-t border-slate-800/80 pt-2">
                    <button
                      type="button"
                      onClick={() => setExpandedTurn(isOpen ? null : turn.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200"
                    >
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      Raw JSON Response
                    </button>
                    {isOpen && (
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-300">
                        {JSON.stringify(result, null, 2)}
                      </pre>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* RIGHT: Production Controls (Auth, Burst 429, Quota, Probes) */}
      <aside className="space-y-5 lg:col-span-5 xl:col-span-4">
        {/* 1. Auth Mode Card */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="h-4 w-4 text-amber-400" />
              API Key Authentication Demo
            </h3>
            <span className="text-[11px] text-slate-400">Header X-API-Key</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "valid", label: "Valid Key (Server)", desc: "→ 200 OK" },
                { id: "missing", label: "Không gửi Key", desc: "→ 401" },
                { id: "invalid", label: "Sai API Key", desc: "→ 401" },
                { id: "custom", label: "Nhập Key tay", desc: "Tùy chỉnh" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAuthMode(opt.id)}
                className={`rounded-xl border px-3 py-2 text-left transition ${
                  authMode === opt.id
                    ? "border-indigo-500 bg-indigo-500/15 text-white"
                    : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[11px] opacity-75">{opt.desc}</div>
              </button>
            ))}
          </div>

          {authMode === "custom" && (
            <input
              type="password"
              value={customKey}
              onChange={(e) => setCustomKey(e.target.value)}
              placeholder="Nhập X-API-Key tuỳ chỉnh..."
              className="mt-2.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          )}

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={() => handleSend("Test missing API key", "missing")}
              className="flex-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              Test nhanh 401
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => handleSend("What is deployment?", "valid")}
              className="flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
            >
              Test nhanh 200
            </button>
          </div>
        </div>

        {/* 2. Live Quota & Rate Limit Burst Simulator */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 text-orange-400" />
              Rate Limit &amp; Cost Guard (Redis)
            </h3>
            <button
              type="button"
              disabled={resetting}
              onClick={() => handleReset(true, false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              Reset 429
            </button>
          </div>

          {/* Progress bars */}
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-400">Sliding Window (60s)</span>
                <span className="font-mono font-semibold text-slate-200">
                  {rlUsed} / {rlLimit} req
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all ${
                    rlPct >= 100 ? "bg-rose-500" : rlPct >= 70 ? "bg-amber-400" : "bg-emerald-400"
                  }`}
                  style={{ width: `${rlPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-400">Daily Budget Guard</span>
                <span className="font-mono font-semibold text-slate-200">
                  {formatUsd(budgetSpent)} / ${budgetTotal.toFixed(2)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-400 transition-all"
                  style={{ width: `${Math.max(budgetSpent > 0 ? 2 : 0, budgetPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Burst test */}
          <div className="mt-4 border-t border-slate-800 pt-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-slate-300">
                Burst test:
                <select
                  value={burstCount}
                  onChange={(e) => setBurstCount(Number(e.target.value))}
                  className="ml-2 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                >
                  <option value={5}>5 requests</option>
                  <option value={12}>12 requests (chạm 429)</option>
                  <option value={15}>15 requests</option>
                </select>
              </label>
              <button
                type="button"
                disabled={burstRunning}
                onClick={handleBurstTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-500 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {burstRunning ? "Đang bắn..." : "Bắn Burst"}
              </button>
            </div>

            {burstResults.length > 0 && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {burstResults.map((b) => (
                    <span
                      key={b.index}
                      title={`#${b.index} · HTTP ${b.status} · ${b.rtt_ms}ms`}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadgeStyle(b.status)}`}
                    >
                      #{b.index}: {b.status}
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  Thành công: <strong className="text-emerald-300">{burstResults.filter((b) => b.status === 200).length}</strong> · Chặn 429:{" "}
                  <strong className="text-orange-300">{burstResults.filter((b) => b.status === 429).length}</strong>
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 3. Live Health & Readiness Probe Card */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Liveness &amp; Readiness Probes
            </h3>
            <button
              type="button"
              disabled={probing}
              onClick={handleProbe}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
            >
              {probing ? "Đang ping..." : "Ping lại"}
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            {[
              { title: "GET /health (Liveness)", item: probe?.health },
              { title: "GET /ready (Readiness + Redis)", item: probe?.ready },
            ].map(({ title, item }) => (
              <div key={title} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-300">{title}</span>
                  {item ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                          item.ok
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {item.status}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">{item.rtt_ms}ms</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">Chưa kiểm tra</span>
                  )}
                </div>
                {item && (
                  <pre className="mt-2 overflow-x-auto text-[11px] text-slate-400">
                    {JSON.stringify(item.body)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
