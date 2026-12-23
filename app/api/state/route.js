import { docIdFor, loadDoc, recentActivity, saveDoc } from "../../../lib/store.js";
import { json, readJson, requireViewer } from "../../../lib/guard.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const docId = docIdFor(identity);
  const doc = await loadDoc(docId);
  const activity = await recentActivity(docId);
  return json({
    state: doc.state,
    revision: doc.revision,
    updatedAt: doc.updatedAt,
    updatedBy: doc.updatedBy,
    activity,
  });
}

export async function PUT(request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body || {};
  const result = await saveDoc(
    docIdFor(identity),
    body.state,
    body.revision,
    identity,
    body.action,
  );
  if (!result.ok) {
    if (result.status === 409) {
      return json({
        error: result.error,
        state: result.current.state,
        revision: result.current.revision,
        updatedAt: result.current.updatedAt,
        updatedBy: result.current.updatedBy,
      }, 409);
    }
    return json({ error: result.error }, result.status || 400);
  }
  const activity = await recentActivity(docIdFor(identity));
  return json({
    state: result.state,
    revision: result.revision,
    updatedAt: result.updatedAt,
    updatedBy: result.updatedBy,
    activity,
  });
}
