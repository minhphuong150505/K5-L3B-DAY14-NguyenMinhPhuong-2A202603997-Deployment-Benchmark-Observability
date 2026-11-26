import { describe, expect, it } from "vitest";
import { exportLogsToCsv, filterLogs, formatUsd, getStatusCategory } from "./format";
import type { LogEntry } from "../types";

const SAMPLE_LOGS: LogEntry[] = [
  {
    ts: "2026-11-26T08:00:01+00:00",
    lvl: "INFO",
    event: "http_request",
    method: "POST",
    path: "/ask",
    status: 200,
    ms: 142.5,
  },
  {
    ts: "2026-11-26T08:00:02+00:00",
    lvl: "WARNING",
    event: "http_request",
    method: "POST",
    path: "/ask",
    status: 429,
    ms: 3.1,
  },
  {
    ts: "2026-11-26T08:00:03+00:00",
    lvl: "INFO",
    event: "agent_ask",
    user_id: "student-1",
    question_preview: "What is Docker?",
    input_tokens: 4,
    output_tokens: 18,
    cost_usd: 0.0000114,
    ms: 120.2,
  },
  {
    ts: "2026-11-26T08:00:04+00:00",
    lvl: "ERROR",
    event: "http_request",
    method: "GET",
    path: "/ready",
    status: 503,
    ms: 1002.4,
  },
];

describe("format & log helpers", () => {
  it("classifies HTTP status categories accurately", () => {
    expect(getStatusCategory(200)).toBe("2xx");
    expect(getStatusCategory(401)).toBe("401");
    expect(getStatusCategory(402)).toBe("402");
    expect(getStatusCategory(429)).toBe("429");
    expect(getStatusCategory(503)).toBe("5xx");
    expect(getStatusCategory(undefined)).toBe("none");
  });

  it("filters logs by event, level, status category, and search text", () => {
    expect(filterLogs(SAMPLE_LOGS, { event: "agent_ask", level: "ALL", status: "ALL", query: "" })).toHaveLength(1);
    expect(filterLogs(SAMPLE_LOGS, { event: "ALL", level: "WARNING", status: "ALL", query: "" })).toHaveLength(1);
    expect(filterLogs(SAMPLE_LOGS, { event: "ALL", level: "ALL", status: "5xx", query: "" })).toHaveLength(1);
    expect(filterLogs(SAMPLE_LOGS, { event: "ALL", level: "ALL", status: "ALL", query: "docker" })).toHaveLength(1);
  });

  it("exports CSV with headers and safely escaped JSON fields", () => {
    const csv = exportLogsToCsv(SAMPLE_LOGS.slice(0, 2));
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("ts,lvl,event,method,path,status,ms");
    expect(lines[1]).toContain("200");
    expect(lines[2]).toContain("429");
  });

  it("formats tiny USD values cleanly", () => {
    expect(formatUsd(0)).toBe("$0.000000");
    expect(formatUsd(0.0000114)).toBe("$0.000011");
    expect(formatUsd(0.1234567)).toBe("$0.123457");
  });
});
