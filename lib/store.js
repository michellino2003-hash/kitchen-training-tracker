import { createRequire } from "node:module";
import { sql } from "./db.js";

const require = createRequire(import.meta.url);
const KTT = require("./logic.js");

const MAX_PEOPLE = 200;
const MAX_TRAINERS = 40;
const MAX_NOTE = 2000;
const MAX_ACTION = 180;
const MAX_SAVES_PER_MINUTE = 40;
const MAX_AUDIT_ROWS = 200;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function isSafeId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

export function docIdFor(identity) {
  return identity && identity.stage === "preview" ? "roster-preview" : "roster";
}

export function actorName(identity) {
  if (!identity || !identity.verified) return "Kitchen manager";
  if (identity.kind === "key") return String(identity.name || "Team access").slice(0, 80);
  const name = String(identity.name || "").trim();
  if (name) return name.slice(0, 80);
  const email = String(identity.email || "").trim();
  if (email) return email.slice(0, 80);
  return "Kitchen manager";
}

export function blankPayload() {
  return KTT.blankState();
}

function clip(s, n) {
  return String(s == null ? "" : s).slice(0, n);
}

export function sanitizeState(raw) {
  if (!KTT.isValidState(raw)) return { ok: false, error: "The roster could not be saved because it was incomplete." };
  if (raw.people.length > MAX_PEOPLE) return { ok: false, error: "The roster is too large to save." };
  if (raw.trainers.length > MAX_TRAINERS) return { ok: false, error: "There are too many trainers to save." };

  const trainers = [];
  const seen = new Set();
  for (const t of raw.trainers) {
    const name = clip(t, 80).trim().replace(/\s+/g, " ");
    if (name.length < 2) return { ok: false, error: "Each trainer needs a name." };
    const key = name.toLowerCase();
    if (seen.has(key)) return { ok: false, error: "Trainer names must be unique." };
    seen.add(key);
    trainers.push(name);
  }

  const people = [];
  const ids = new Set();
  for (const p of raw.people) {
    const id = clip(p.id, 80).trim();
    if (!isSafeId(id) || ids.has(id)) return { ok: false, error: "Each person needs a unique record." };
    ids.add(id);
    const items = {};
    for (const it of KTT.ITEMS) {
      const st = p.items[it.key] || {};
      const level = Math.max(0, Math.min(4, Number(st.level) || 0));
      items[it.key] = {
        level,
        levelSince: st.levelSince && /^\d{4}-\d{2}-\d{2}$/.test(st.levelSince) ? st.levelSince : null,
        signedOff: st.signedOff && /^\d{4}-\d{2}-\d{2}$/.test(st.signedOff) ? st.signedOff : null,
        note: clip(st.note, MAX_NOTE),
        trainer: clip(st.trainer, 80),
      };
    }
    const history = Array.isArray(p.history) ? p.history.slice(-400).map((h) => ({
      date: /^\d{4}-\d{2}-\d{2}$/.test(h.date || "") ? h.date : KTT.todayISO(),
      item: KTT.item(h.item) ? h.item : "dishes",
      from: Math.max(0, Math.min(4, Number(h.from) || 0)),
      to: Math.max(0, Math.min(4, Number(h.to) || 0)),
      baseline: !!h.baseline,
      by: clip(h.by, 80),
    })) : [];
    const notes = Array.isArray(p.notes) ? p.notes.slice(-400).map((n) => ({
      date: /^\d{4}-\d{2}-\d{2}$/.test(n.date || "") ? n.date : KTT.todayISO(),
      trainer: clip(n.trainer, 80) || "Unassigned",
      item: n.item && KTT.item(n.item) ? n.item : "",
      text: clip(n.text, MAX_NOTE),
      by: clip(n.by, 80),
    })).filter((n) => n.text) : [];
    people.push({
      id,
      name: clip(p.name, 80).trim(),
      role: p.role === "Regular worker" ? "Regular worker" : "New hire",
      startDate: p.startDate,
      trainer: clip(p.trainer, 80),
      startItem: KTT.item(p.startItem) ? p.startItem : "dishes",
      completedDate: p.completedDate && /^\d{4}-\d{2}-\d{2}$/.test(p.completedDate) ? p.completedDate : null,
      focusStation: KTT.item(p.focusStation) ? p.focusStation : "",
      shiftFocus: clip(p.shiftFocus, MAX_NOTE),
      items,
      history,
      notes,
    });
  }

  const settings = Object.assign({}, KTT.DEFAULT_SETTINGS, raw.settings);
  const ceilingWeeks = Math.min(4, Number(settings.ceilingWeeks) || 4);
  const targetWeeks = Math.min(ceilingWeeks, Number(settings.targetWeeks) || 3);
  return {
    ok: true,
    state: {
      version: 1,
      trainers,
      settings: {
        targetWeeks: targetWeeks,
        ceilingWeeks: ceilingWeeks,
        stallWeeks: Number(settings.stallWeeks),
        stallRedWeeks: Number(settings.stallRedWeeks),
        overloadAt: Number(settings.overloadAt),
      },
      people,
    },
  };
}

function parsePayload(payload) {
  if (!payload) return blankPayload();
  if (typeof payload === "string") {
    try { return JSON.parse(payload); } catch { return blankPayload(); }
  }
  return payload;
}

export async function loadDoc(docId) {
  const rows = await sql(
    "select revision, payload, updated_at, updated_by_name from tracker_docs where id = $1",
    [docId],
  );
  if (!rows.length) {
    const payload = blankPayload();
    await sql(
      "insert into tracker_docs (id, revision, payload, updated_by_name) values ($1, 1, $2::jsonb, $3) on conflict (id) do nothing",
      [docId, JSON.stringify(payload), "Kitchen Crew Tracker"],
    );
    return { revision: 1, state: payload, updatedAt: new Date().toISOString(), updatedBy: "Kitchen Crew Tracker" };
  }
  const row = rows[0];
  const state = parsePayload(row.payload);
  if (state && Array.isArray(state.people)) {
    state.people = state.people.filter((p) => p && isSafeId(String(p.id || "").trim()));
  }
  const clean = sanitizeState(state);
  return {
    revision: Number(row.revision) || 1,
    state: clean.ok ? clean.state : blankPayload(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    updatedBy: row.updated_by_name || "",
  };
}

export async function saveDoc(docId, nextState, expectedRevision, identity, action) {
  const clean = sanitizeState(nextState);
  if (!clean.ok) return { ok: false, status: 400, error: clean.error };

  const current = await loadDoc(docId);
  if (expectedRevision != null && Number(expectedRevision) !== current.revision) {
    return { ok: false, status: 409, error: "Someone else updated the roster.", current };
  }

  const name = actorName(identity);
  const sub = identity && identity.sub ? String(identity.sub) : "";
  const recent = await sql(
    "select count(*)::int as n from audit_events where doc_id = $1 and actor_sub = $2 and at > now() - interval '1 minute'",
    [docId, sub],
  );
  if ((recent[0] && Number(recent[0].n)) >= MAX_SAVES_PER_MINUTE) {
    return { ok: false, status: 429, error: "Too many saves just now. Wait a moment and try again." };
  }
  const actionText = clip(action || "Updated the roster", MAX_ACTION);
  const nextRevision = current.revision + 1;

  const updated = await sql(
    `update tracker_docs
        set payload = $2::jsonb,
            revision = $3,
            updated_at = now(),
            updated_by_sub = $4,
            updated_by_name = $5
      where id = $1 and revision = $6
      returning revision, updated_at, updated_by_name`,
    [docId, JSON.stringify(clean.state), nextRevision, sub, name, current.revision],
  );

  if (!updated.length) {
    const latest = await loadDoc(docId);
    return { ok: false, status: 409, error: "Someone else updated the roster.", current: latest };
  }

  await sql(
    "insert into audit_events (doc_id, actor_sub, actor_name, action, detail) values ($1, $2, $3, $4, $5::jsonb)",
    [docId, sub, name, actionText, JSON.stringify({ revision: nextRevision })],
  );
  await sql(
    `delete from audit_events
      where doc_id = $1
        and id < (
          select min(id) from (
            select id from audit_events where doc_id = $1 order by id desc limit $2
          ) keep_rows
        )`,
    [docId, MAX_AUDIT_ROWS],
  );

  return {
    ok: true,
    revision: Number(updated[0].revision),
    state: clean.state,
    updatedAt: new Date(updated[0].updated_at).toISOString(),
    updatedBy: updated[0].updated_by_name || name,
  };
}

export async function recentActivity(docId, limit = 12) {
  const rows = await sql(
    "select at, actor_name, action from audit_events where doc_id = $1 order by at desc, id desc limit $2",
    [docId, limit],
  );
  return rows.map((r) => ({
    at: r.at ? new Date(r.at).toISOString() : null,
    by: r.actor_name || "Kitchen manager",
    action: r.action,
  }));
}
