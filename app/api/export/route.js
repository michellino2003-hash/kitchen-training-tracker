import { actorName, docIdFor, loadDoc, recentActivity } from "../../../lib/store.js";
import { requireViewer } from "../../../lib/guard.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const docId = docIdFor(identity);
  const doc = await loadDoc(docId);
  const activity = await recentActivity(docId, 50);
  const stamp = new Date().toISOString().slice(0, 10);
  const body = {
    exportedAt: new Date().toISOString(),
    exportedBy: actorName(identity),
    revision: doc.revision,
    updatedAt: doc.updatedAt,
    updatedBy: doc.updatedBy,
    state: doc.state,
    activity,
  };
  return new Response(JSON.stringify(body, null, 2), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kitchen-crew-backup-${stamp}.json"`,
      "cache-control": "private, no-store",
    },
  });
}
