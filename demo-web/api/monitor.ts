import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getBackendConfig, safeJson } from "./_backend.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { baseUrl, apiKey } = getBackendConfig();
  if (!apiKey) {
    return res.status(500).json({
      error: "AGENT_API_KEY chưa được cấu hình trong Vercel Environment Variables.",
      backend_url: baseUrl,
      configured: false,
    });
  }

  const headers = {
    "X-API-Key": apiKey,
    "Content-Type": "application/json",
  };

  try {
    if (req.method === "DELETE") {
      const r = await fetch(`${baseUrl}/admin/logs`, { method: "DELETE", headers });
      return res.status(r.status).json(await safeJson(r));
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const r = await fetch(`${baseUrl}/admin/reset-limits`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          reset_rate_limit: body.reset_rate_limit !== false,
          reset_budget: Boolean(body.reset_budget),
        }),
      });
      return res.status(r.status).json(await safeJson(r));
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 200)));
    const [statsRes, logsRes] = await Promise.all([
      fetch(`${baseUrl}/admin/stats`, { headers }),
      fetch(`${baseUrl}/admin/logs?limit=${limit}`, { headers }),
    ]);

    if (!statsRes.ok || !logsRes.ok) {
      return res.status(statsRes.ok ? logsRes.status : statsRes.status).json({
        error: "Không thể đọc /admin/stats hoặc /admin/logs từ backend Railway.",
        stats_status: statsRes.status,
        logs_status: logsRes.status,
        backend_url: baseUrl,
      });
    }

    const [stats, logsData] = await Promise.all([safeJson(statsRes), safeJson(logsRes)]);
    return res.status(200).json({
      backend_url: baseUrl,
      configured: true,
      stats,
      logs: (logsData as { logs?: unknown[] }).logs || [],
      total_logs: (logsData as { total?: number }).total || 0,
      fetched_at: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : "Backend unreachable",
      backend_url: baseUrl,
    });
  }
}
