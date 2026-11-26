import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getBackendConfig, safeJson } from "./_backend.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ detail: "Method not allowed" });
  }

  const { baseUrl, apiKey } = getBackendConfig();
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const question = typeof body.question === "string" ? body.question : "";
  const user_id = typeof body.user_id === "string" && body.user_id.trim() ? body.user_id.trim() : "demo-web-user";
  const authMode: string = body.authMode || "valid";
  const customKey = typeof body.customKey === "string" ? body.customKey : "";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (authMode === "valid") {
    if (apiKey) headers["X-API-Key"] = apiKey;
  } else if (authMode === "invalid") {
    headers["X-API-Key"] = "invalid-demo-key-401";
  } else if (authMode === "custom" && customKey) {
    headers["X-API-Key"] = customKey;
  }
  // authMode === "missing" intentionally omits X-API-Key

  const started = Date.now();
  try {
    const upstream = await fetch(`${baseUrl}/ask`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question, user_id }),
    });
    const rtt_ms = Date.now() - started;
    const data = await safeJson(upstream);
    return res.status(200).json({
      status: upstream.status,
      ok: upstream.ok,
      rtt_ms,
      retry_after: upstream.headers.get("retry-after"),
      auth_mode: authMode,
      body: data,
    });
  } catch (err) {
    return res.status(502).json({
      status: 502,
      ok: false,
      rtt_ms: Date.now() - started,
      body: { detail: err instanceof Error ? err.message : "Backend unreachable" },
    });
  }
}
