export type AuthMode = "valid" | "missing" | "invalid" | "custom";

export interface AskUsage {
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface AskApiResult {
  status: number;
  ok: boolean;
  rtt_ms: number;
  retry_after: string | null;
  auth_mode: AuthMode;
  body: {
    question?: string;
    answer?: string;
    latency_ms?: number;
    usage?: AskUsage;
    detail?: unknown;
    raw?: string;
  };
}

export interface ChatTurn {
  id: string;
  ts: string;
  question: string;
  userId: string;
  authMode: AuthMode;
  result: AskApiResult;
}

export interface ProbeItem {
  path: string;
  status: number;
  ok: boolean;
  rtt_ms: number;
  body: Record<string, unknown>;
}

export interface ProbeResponse {
  backend_url: string;
  api_key_configured: boolean;
  health?: ProbeItem;
  ready?: ProbeItem;
  checked_at?: string;
}

export interface LogEntry {
  ts: string;
  lvl: string;
  logger?: string;
  event?: string;
  method?: string;
  path?: string;
  status?: number;
  ms?: number;
  environment?: string;
  user_id?: string;
  question_preview?: string;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd?: number;
  error_type?: string;
  [key: string]: unknown;
}

export interface MonitorStats {
  health: string;
  ready: boolean;
  environment: string;
  uptime_seconds: number;
  rate_limit: {
    limit_per_minute: number;
    used_in_window: number;
    remaining: number;
    window_seconds: number;
  };
  budget: {
    daily_budget_usd: number;
    spent_usd: number;
    remaining_usd: number;
    used_pct: number;
  };
  summary: {
    total_requests: number;
    total_ask_calls: number;
    status_counts: {
      "2xx": number;
      "401": number;
      "402": number;
      "429": number;
      "4xx_other": number;
      "5xx": number;
    };
    error_rate_pct: number;
    latency_ms: {
      avg: number;
      p50: number;
      p95: number;
      max: number;
    };
    total_input_tokens: number;
    total_output_tokens: number;
  };
  recent_latencies: Array<{
    ts: string;
    ms: number;
    status: number;
    path: string;
  }>;
}

export interface MonitorResponse {
  backend_url: string;
  configured: boolean;
  stats: MonitorStats;
  logs: LogEntry[];
  total_logs: number;
  fetched_at: string;
  error?: string;
}

export interface LogFilters {
  event: string;
  level: string;
  status: string;
  query: string;
}
