import { requireIdentity } from "../cursor/identity.js";

export async function requireViewer(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return identity;
}

export function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

export async function readJson(request, maxBytes = 500000) {
  const raw = await request.text();
  if (raw.length > maxBytes) {
    return { ok: false, response: json({ error: "That save was too large." }, 413) };
  }
  if (!raw) return { ok: false, response: json({ error: "Nothing to save." }, 400) };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, response: json({ error: "The save could not be read." }, 400) };
  }
}
