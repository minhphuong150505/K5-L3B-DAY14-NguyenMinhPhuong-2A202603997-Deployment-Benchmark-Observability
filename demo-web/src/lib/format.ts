import type { LogEntry, LogFilters } from "../types";

export function getStatusCategory(status?: number): string {
  if (typeof status !== "number") return "none";
  if (status >= 200 && status < 300) return "2xx";
  if (status === 401) return "401";
  if (status === 402) return "402";
  if (status === 429) return "429";
  if (status >= 400 && status < 500) return "4xx";
  if (status >= 500) return "5xx";
  return "other";
}

export function filterLogs(logs: LogEntry[], filters: LogFilters): LogEntry[] {
  const q = filters.query.trim().toLowerCase();
  return logs.filter((item) => {
    if (filters.event !== "ALL" && item.event !== filters.event) {
      return false;
    }
    if (filters.level !== "ALL" && String(item.lvl || "").toUpperCase() !== filters.level) {
      return false;
    }
    if (filters.status !== "ALL") {
      const cat = getStatusCategory(item.status);
      if (cat !== filters.status) return false;
    }
    if (q) {
      const hay = JSON.stringify(item).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "$0.000000";
  return `$${amount.toFixed(6)}`;
}

export function formatLocalTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("vi-VN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0s";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function csvEscape(value: unknown): string {
  const str = value === undefined || value === null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportLogsToCsv(logs: LogEntry[]): string {
  const header = "ts,lvl,event,method,path,status,ms,user_id,input_tokens,output_tokens,cost_usd,raw_json";
  const rows = logs.map((l) =>
    [
      l.ts,
      l.lvl,
      l.event,
      l.method,
      l.path,
      l.status,
      l.ms,
      l.user_id,
      l.input_tokens,
      l.output_tokens,
      l.cost_usd,
      JSON.stringify(l),
    ]
      .map(csvEscape)
      .join(",")
  );
  return [header, ...rows].join("\n");
}
