import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getBackendConfig, safeJson } from "./_backend.js";

async function probePath(baseUrl: string, path: string) {
  const started = Date.now();
  try {
    const res = await fetch(`${baseUrl}${path}`, { method: "GET" });
    return {
      path,
      status: res.status,
      ok: res.ok,
      rtt_ms: Date.now() - started,
      body: await safeJson(res),
    };
  } catch (err) {
    return {
      path,
      status: 0,
      ok: false,
      rtt_ms: Date.now() - started,
      body: { detail: err instanceof Error ? err.message : "Network error" },
    };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { baseUrl, apiKey } = getBackendConfig();
  const target = String(req.query.target || "all");

  if (target === "health") {
    return res.status(200).json({ backend_url: baseUrl, api_key_configured: Boolean(apiKey), health: await probePath(baseUrl, "/health") });
  }
  if (target === "ready") {
    return res.status(200).json({ backend_url: baseUrl, api_key_configured: Boolean(apiKey), ready: await probePath(baseUrl, "/ready") });
  }

  const [health, ready] = await Promise.all([
    probePath(baseUrl, "/health"),
    probePath(baseUrl, "/ready"),
  ]);

  return res.status(200).json({
    backend_url: baseUrl,
    api_key_configured: Boolean(apiKey),
    health,
    ready,
    checked_at: new Date().toISOString(),
  });
}
