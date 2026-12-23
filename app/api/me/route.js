import { actorName, docIdFor } from "../../../lib/store.js";
import { json, requireViewer } from "../../../lib/guard.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  return json({
    name: actorName(identity),
    docId: docIdFor(identity),
  });
}
