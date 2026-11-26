export const DEFAULT_BACKEND_URL =
  "https://lab14-production-ff72153b.up.railway.app";

export function getBackendConfig() {
  const baseUrl = (process.env.BACKEND_URL || DEFAULT_BACKEND_URL).replace(/\/+$/, "");
  const apiKey = process.env.AGENT_API_KEY || "";
  return { baseUrl, apiKey };
}

export async function safeJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}
