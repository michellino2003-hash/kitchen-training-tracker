/* Kitchen Crew Tracker: UI */
(function () {
  "use strict";
  var K = window.KTT;
  var app = document.getElementById("app");
  var overlay = document.getElementById("overlay");

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function normalizeState(s) {
    if (!s || !K.isValidState(s)) return K.blankState();
    s.people = s.people.filter(function (p) { return safeId(p.id); });
    s.people.forEach(function (p) {
      p.history = p.history || [];
      p.notes = p.notes || [];
      p.trainer = p.trainer || "";
      p.shiftFocus = p.shiftFocus || "";
      p.focusStation = p.focusStation || "";
    });
    return s;
  }

  var loadFailed = false;
  var saveFailed = false;
  var state = K.blankState();
  var revision = 0;
  var updatedAt = null;
  var updatedBy = "";
  var activity = [];
  var viewerName = "Kitchen manager";
  var saveChain = Promise.resolve();
  var booted = false;

  function applyDoc(data) {
    state = normalizeState(data.state);
    revision = Number(data.revision) || 1;
    updatedAt = data.updatedAt || null;
    updatedBy = data.updatedBy || "";
    activity = data.activity || [];
  }

  async function fetchJson(url, opts) {
    var res = await fetch(url, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts || {}));
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { res: res, data: data };
  }

  async function reloadFromServer() {
    var got = await fetchJson("/api/state");
    if (got.res.status === 401) throw new Error("signin");
    if (!got.res.ok || !got.data) throw new Error("load");
    applyDoc(got.data);
  }

  function save(action) {
    saveFailed = false;
    var snapshot = clone(state);
    var expected = revision;
    var label = action || "Updated the roster";
    saveChain = saveChain.then(function () { return persist(snapshot, expected, label); }).catch(function () {
      saveFailed = true;
      toast("Could not save. Check the connection and try again.");
    });
    return true;
  }

  async function persist(snapshot, expected, action) {
    var got = await fetchJson("/api/state", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: snapshot, revision: expected, action: action })
    });
    if (got.res.status === 429) {
      saveFailed = true;
      throw new Error("rate");
    }
    if (got.res.status === 409 && got.data) {
      applyDoc(got.data);
      saveFailed = false;
      rerender();
      toast("Someone else updated the roster. Showing the latest.");
      return;
    }
    if (!got.res.ok || !got.data) {
      saveFailed = true;
      throw new Error("save");
    }
    revision = Number(got.data.revision) || revision;
    updatedAt = got.data.updatedAt || updatedAt;
    updatedBy = got.data.updatedBy || updatedBy;
    activity = got.data.activity || activity;
    saveFailed = false;
  }

  var ui = { view: "dashboard", personId: null, filter: "all", editId: null, sheet: null, confirmDelete: false, removeTrainer: null, openItem: null, openCues: null, settingsOpen: false, phrasesOpen: false };
  var form = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeId(id) { return /^[A-Za-z0-9_-]{1,80}$/.test(String(id || "")) ? String(id) : ""; }
  function initials(n) { return n ? n.split(" ").map(function (x) { return x[0]; }).join("").slice(0, 2).toUpperCase() : "?"; }
  function person(id) { return state.people.filter(function (p) { return p.id === id; })[0]; }
  function today() { return K.todayISO(); }
  function S() { return state.settings; }
  function briefUrl(id) { return location.origin + "/?brief=" + encodeURIComponent(id); }
  function briefIdFromUrl() {
    try { return new URLSearchParams(location.search).get("brief"); } catch (e) { return null; }
  }
  function setBriefUrl(id) {
    var next = id ? ("/?brief=" + encodeURIComponent(id)) : "/";
    if (location.pathname + location.search !== next) history.replaceState({}, "", next);
  }
  function fmtWhen(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function authorOf(n) { return n.by || n.trainer || "Kitchen manager"; }

  var toastTimer = null;
  var undoFn = null;
  function toast(msg, undo, ms) {
    var old = document.getElementById("toast"); if (old) old.remove();
    var warn = saveFailed;
    if (warn) msg = "Could not save. Changes may be lost until the connection returns.";
    undoFn = undo || null;
    var t = document.createElement("div"); t.id = "toast"; t.className = "toast" + (warn ? " warn" : ""); t.setAttribute("role", warn ? "alert" : "status");
    var s = document.createElement("span"); s.textContent = msg; t.appendChild(s);
    if (undo && !warn) { var b = document.createElement("button"); b.type = "button"; b.className = "toast-undo"; b.setAttribute("data-action", "undo"); b.textContent = "Undo"; t.appendChild(b); }
    document.body.appendChild(t);
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.remove(); undoFn = null; }, warn ? 7000 : ms ? ms : undo ? 6000 : 2200);
  }

  function progressionPath(p, compact) {
    var phase = K.progressionPhase(p, today(), S());
    var tone = phase.week >= 4 || phase.atCap ? "cap" : phase.week >= 3 || phase.pastTarget ? "warn" : "ok";
    return '<div class="path' + (compact ? " compact" : "") + '" data-testid="progression-path" aria-label="Week 1 to 4 progression">' +
      K.PROGRESSION.map(function (step) {
        var cls = "path-step w" + step.week;
        if (step.week < phase.week) cls += " done";
        if (step.week === phase.week) cls += " on " + tone;
        return '<div class="' + cls + '"><div class="tt">' + esc(step.short) + "</div></div>";
      }).join("") +
      "</div>" + (compact ? "" : '<div class="path-note">' + esc(phase.detail) + (phase.week === 3 ? "" : " Week 3 standard: " + esc(K.SOLO_STANDARD) + ".") + "</div>");
  }

  function handoffLine(p) {
    var h = K.lastHandoff(p);
    var when = h.date ? " on " + K.fmtDate(h.date) : "";
    return '<div class="handoff" data-testid="handoff-line">Last trained by ' + esc(h.trainer) + esc(when) + " · Next: " + esc(h.next) + "</div>";
  }

  function interventionBanner(p, key) {
    if (key ? !K.stationNeedsIntervention(p, key, today(), S()) : !K.needsIntervention(p, today(), S())) return "";
    var gap = K.interventionGap(p, key);
    return '<div class="intervene" data-testid="intervention-banner"><div><b>Intervention: assign trainer · fix: ' + esc(gap) + '</b></div>' +
      '<button type="button" class="btn hot sm" data-action="reassign" data-id="' + esc(p.id) + '">Reassign</button></div>';
  }

  function shiftChecks(p, itemKey) {
    return '<div class="checks" data-testid="shift-checks">' +
      K.SHIFT_CHECKS.map(function (label) {
        return '<button type="button" class="btn quiet sm" data-action="shift-check" data-id="' + esc(p.id) + '" data-item="' + esc(itemKey || "") + '" data-check="' + esc(label) + '">' + esc(label) + "</button>";
      }).join("") +
      '<input class="inp check-note" data-check-note="' + esc(p.id) + '" aria-label="Optional check-off note" placeholder="Optional note">' +
      "</div>";
  }

  function overallBlock(p, compact) {
    var o = K.overall(p, today(), S());
    var pct = Math.min(100, (o.weeks / S().ceilingWeeks) * 100);
    var tpos = (S().targetWeeks / S().ceilingWeeks) * 100;
    return '<div class="ov" data-overall="' + o.key + '"><div class="ovtop"><div class="ovt"><span class="lbl">Assisted to solo</span>' + esc(K.overallLabel(p, today(), S())) + '</div>' +
      '<span class="pill ' + o.tone + '" data-testid="overall-pill"><i></i>' + esc(o.label) + '</span></div>' +
      '<div class="track" role="img" aria-label="Overall progress: ' + esc(K.overallLabel(p, today(), S())) + '"><div class="fill ' + o.tone + '" style="width:' + pct + '%"></div><div class="mk t" style="left:' + tpos + '%"></div><div class="mk c"></div></div>' +
      '<div class="mkl"><span>' + S().targetWeeks + ' wk solo target</span><span class="c">' + S().ceilingWeeks + ' wk hard cap</span></div>' +
      progressionPath(p, compact) +
      '<div class="focusline">' + K.soloCount(p) + " of 6 stations solo</div>" +
      (compact ? "" : interventionBanner(p)) +
      "</div>";
  }

  function cardAlert(p) {
    if (K.isFullyTrained(p)) return "";
    var stalls = K.stallsFor(p, today(), S()).slice().sort(function (a, b) { return (b.tone === "red" ? 1 : 0) - (a.tone === "red" ? 1 : 0) || b.weeks - a.weeks; });
    if (stalls.length) {
      var f = stalls[0];
      var more = stalls.length > 1 ? " · +" + (stalls.length - 1) + " more" : "";
      return '<div class="calert ' + f.tone + '" data-stall="' + f.key + '" data-alert="stall"><span class="pill ' + f.tone + '"><i></i>' + esc(f.label) + '</span><span>' + esc(f.name) + more + '</span></div>';
    }
    if (!p.trainer) return '<div class="calert amber" data-alert="unassigned"><span>No trainer assigned</span></div>';
    return "";
  }

  function personCard(p) {
    var o = K.overall(p, today(), S());
    var flag = o.key === "limit" ? "limit" : o.key === "past" ? "past" : "";
    var newTag = p.role === "New hire" && p.startDate.slice(0, 7) === today().slice(0, 7) ? " · new this month" : "";
    var focus = K.item(K.focusStationKey(p));
    return '<article class="card person ' + flag + '" data-person="' + esc(p.id) + '" data-name="' + esc(p.name) + '">' +
      '<div role="button" tabindex="0" class="p-open" data-action="open" data-id="' + esc(p.id) + '" aria-label="Open profile for ' + esc(p.name) + '">' +
      '<div class="h1"><div class="nm">' + esc(p.name) + '</div><span class="role">' + esc(p.role) + newTag + '</span></div>' +
      overallBlock(p, true) +
      (focus ? '<div class="focusline">Focus station · ' + esc(focus.name) + '</div>' : "") +
      '</div>' +
      cardAlert(p) +
      '<div class="cfoot"><span class="ctr">' + (p.trainer ? '<span class="lbl2">Trainer</span> <span data-testid="trainer-name">' + esc(p.trainer) + '</span>' : '<span class="none" data-testid="trainer-name">No trainer</span>') + '</span>' +
      '<span class="cacts">' +
      (K.isFullyTrained(p) ? "" : '<button type="button" class="btn sm ghost" data-action="reassign" data-id="' + esc(p.id) + '">' + (p.trainer ? "Reassign" : "Assign trainer") + '</button>') +
      '<button type="button" class="btn sm primary" data-action="brief" data-id="' + esc(p.id) + '">Brief</button></span></div></article>';
  }

  function workloadCard() {
    var w = K.workload(state);
    var max = Math.max(S().overloadAt, w.unassigned, w.list.reduce(function (a, t) { return Math.max(a, t.count); }, 0), 1);
    var rows = w.list.map(function (t) {
      return '<div class="wr ' + (t.overloaded ? "over" : "") + '" data-trainer="' + esc(t.name) + '"><div class="t">' + esc(t.name) + '</div><div class="track"><div class="fill ' + (t.overloaded ? "red" : "blue") + '" style="width:' + (t.count / max * 100) + '%"></div></div>' +
        '<span class="cnt ' + (t.overloaded ? "over" : "") + '" data-count="' + t.count + '">' + t.count + (t.overloaded ? " · Overloaded" : t.count === 1 ? " trainee" : " trainees") + '</span></div>';
    }).join("");
    if (!w.list.length) rows = '<div class="empty-note" data-empty="trainers">Add trainers in Settings to see who is training whom. <button type="button" class="linkbtn" data-action="open-trainers">Add trainers</button></div>' + rows;
    if (w.unassigned) rows += '<div class="wr" data-trainer="Unassigned"><div class="t">Unassigned</div><div class="track"><div class="fill amber" style="width:' + (w.unassigned / max * 100) + '%"></div></div><span class="cnt un" data-count="' + w.unassigned + '">' + w.unassigned + (w.unassigned === 1 ? " person" : " people") + '</span></div>';
    if (!rows) rows = '<div class="empty-note">No one is in training yet.</div>';
    return '<div class="card wl" data-testid="workload">' + rows + '</div>';
  }

  function matchesFilter(p) {
    var f = ui.filter;
    if (f === "all") return true;
    if (f === "stalling") return K.isStalling(p, today(), S());
    if (f === "past") return !K.isFullyTrained(p) && K.overall(p, today(), S()).key === "past";
    if (f === "limit") return !K.isFullyTrained(p) && K.overall(p, today(), S()).key === "limit";
    if (f === "new") return p.role === "New hire";
    if (f === "progress") return !K.isFullyTrained(p) && K.overall(p, today(), S()).key === "track";
    if (f === "trained") return K.isFullyTrained(p);
    return true;
  }

  function attentionStrip() {
    var rows = [];
    state.people.forEach(function (p) {
      if (K.isFullyTrained(p)) return;
      var o = K.overall(p, today(), S());
      var stalls = K.stallsFor(p, today(), S());
      var urgent = o.key === "limit" || stalls.some(function (f) { return f.tone === "red"; });
      if (!urgent && o.key !== "past" && !stalls.length && p.trainer) return;
      var bits = [];
      if (o.key === "limit" || o.key === "past") bits.push(o.label);
      stalls.forEach(function (f) { bits.push(f.label + " on " + f.name); });
      if (!p.trainer) bits.push("No trainer assigned");
      rows.push({ p: p, urgent: urgent, bits: bits });
    });
    rows.sort(function (a, b) { return (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0); });
    var over = K.workload(state).list.filter(function (t) { return t.overloaded; });
    if (!rows.length && !over.length) return "";
    return '<div class="sec" style="margin-top:16px"><h2>Needs attention</h2><span class="hint">' + (rows.length + over.length) + '</span></div>' +
      '<div class="card attn" data-testid="attention">' +
      rows.map(function (r) {
        return '<div class="ar"><button type="button" class="ar-open" data-action="open" data-id="' + esc(r.p.id) + '"><span class="dot ' + (r.urgent ? "red" : "amber") + '"></span><span><span class="n">' + esc(r.p.name) + '</span><span class="s">' + esc(r.bits.join(" · ")) + '</span></span></button>' +
          '<button type="button" class="btn sm ' + (r.urgent || !r.p.trainer ? "hot" : "ghost") + '" data-action="reassign" data-id="' + esc(r.p.id) + '">' + (r.p.trainer ? "Reassign" : "Assign") + '</button></div>';
      }).join("") +
      over.map(function (t) { return '<div class="ar"><span class="ar-open" style="cursor:default"><span class="dot red"></span><span><span class="n">' + esc(t.name) + ' is overloaded</span><span class="s">' + t.count + ' trainees · consider moving one</span></span></span></div>'; }).join("") +
      '</div>';
  }

  function getStarted() {
    var noPeople = !state.people.length, noTrainers = !state.trainers.length;
    if (!noPeople && !noTrainers) return "";
    return '<div class="card getstarted" data-testid="get-started"><h2>Welcome to the kitchen roster</h2><div class="small muted" style="margin:3px 0 10px">Add your first trainee and the trainers who will coach them. The roster stays saved for the whole team, on any phone or computer.</div><div class="gs-btns">' +
      (noPeople ? '<button type="button" class="btn primary" data-tab="add">Add your first trainee</button>' : '') +
      (noTrainers ? '<button type="button" class="btn ' + (noPeople ? "ghost" : "primary") + '" data-action="open-trainers">Manage trainers</button>' : '') + '</div></div>';
  }

  function savedFoot() {
    var when = updatedAt ? fmtWhen(updatedAt) : "";
    var who = updatedBy ? " by " + updatedBy : "";
    return '<div class="foot" data-testid="saved-foot">Saved for the team' + (when ? " · Last updated " + esc(when) + esc(who) : "") +
      '<div><button type="button" class="linkbtn" data-action="export-backup" data-testid="export-backup">Download backup</button></div></div>';
  }

  function dashboard() {
    var hc = K.headcount(state, today());
    var order = { limit: 0, past: 1, track: 2, trained: 3 };
    var list = state.people.filter(matchesFilter).slice().sort(function (a, b) {
      var d = order[K.overall(a, today(), S()).key] - order[K.overall(b, today(), S()).key];
      if (d) return d;
      var sa = K.isStalling(a, today(), S()) ? 0 : 1, sb = K.isStalling(b, today(), S()) ? 0 : 1;
      return sa - sb;
    });
    return '<div style="display:flex;justify-content:space-between;align-items:center;margin:0 4px 12px"><div class="small muted">As of ' + esc(K.fmtDate(today())) + '</div></div>' +
      getStarted() +
      '<div class="card head" data-testid="headcount"><div class="big" data-testid="in-training">' + hc.inTraining + '</div><div><div class="t1">in training</div><div class="t2">now, including new hires</div></div><div class="new"><b data-testid="new-month">' + hc.newThisMonth + '</b><span>new this month</span></div></div>' +
      attentionStrip() +
      '<div class="filters"><button type="button" class="btn ghost" id="filter-btn" data-action="open-filter" aria-haspopup="dialog">Filter: ' + esc(filterLabel()) + '</button>' + (ui.filter !== "all" ? '<button type="button" class="linkbtn" data-action="filter" data-filter="all">Clear</button>' : "") + '</div>' +
      '<div class="sec"><h2>Team</h2><span class="hint">' + list.length + ' shown</span></div>' +
      (!state.people.length ? '<div class="card empty-note">No trainees yet. <button type="button" class="linkbtn" data-tab="add">Add your first trainee</button></div>' : list.length ? list.map(personCard).join("") : '<div class="card empty-note">Nobody matches this filter. <button type="button" class="linkbtn" data-action="filter" data-filter="all">Show everyone</button></div>') +
      '<div class="sec"><h2>Trainer workload</h2><span class="hint">Overloaded at ' + S().overloadAt + '+</span></div>' + workloadCard() +
      settingsCard() +
      savedFoot();
  }
  function filterOptions() {
    var hc = K.headcount(state, today());
    var past = state.people.filter(function (p) { return matchesFilterName(p, "past"); }).length;
    var limit = state.people.filter(function (p) { return matchesFilterName(p, "limit"); }).length;
    return [["all", "All", state.people.length], ["stalling", "Stalling", hc.stalling], ["past", "Past target", past], ["limit", "At limit", limit], ["new", "New hires", state.people.filter(function (p) { return p.role === "New hire"; }).length], ["trained", "Fully trained", hc.trained]];
  }
  function filterLabel() { var o = filterOptions().filter(function (c) { return c[0] === ui.filter; })[0]; return o ? o[1] : "All"; }
  function matchesFilterName(p, f) { var saveF = ui.filter; ui.filter = f; var r = matchesFilter(p); ui.filter = saveF; return r; }

  function settingsCard() {
    if (!ui.settingsOpen) return '<div class="foot" style="margin-top:18px"><button type="button" class="linkbtn" data-action="toggle-settings">Settings</button></div>';
    var s = S();
    function f(id, label, val, step) { return '<div class="field"><label for="' + id + '">' + label + '</label><input class="inp" id="' + id + '" type="number" min="1" step="' + step + '" value="' + val + '" data-setting="' + id + '"></div>'; }
    var tl = state.trainers.length ? state.trainers.map(function (t, i) {
      var n = state.people.filter(function (p) { return p.trainer === t; }).length;
      if (ui.removeTrainer === t) return '<div class="trow" data-trainer-row="' + esc(t) + '"><span class="small">Remove <b>' + esc(t) + '</b>?' + (n ? ' ' + n + (n === 1 ? ' person becomes' : ' people become') + ' Unassigned.' : '') + '</span><span><button type="button" class="btn danger sm" data-action="remove-trainer-yes" data-idx="' + i + '">Yes, remove</button> <button type="button" class="btn quiet sm" data-action="remove-trainer-no">Cancel</button></span></div>';
      return '<div class="trow" data-trainer-row="' + esc(t) + '"><span class="tnm">' + esc(t) + '</span><button type="button" class="btn quiet sm" data-action="remove-trainer" data-idx="' + i + '" aria-label="Remove ' + esc(t) + '">Remove</button></div>';
    }).join("") : '<div class="small muted" style="padding:6px 0">No trainers yet. Add the people who train your crew.</div>';
    var trainersCard = '<div class="sec"><h2>Trainers</h2><span class="hint">' + state.trainers.length + '</span></div>' +
      '<div class="card set" data-testid="trainers-card">' + tl + '<div class="trainer-add"><input class="inp" id="new-trainer" aria-label="New trainer name" placeholder="Trainer name" autocomplete="off"><button type="button" class="btn primary sm" data-action="add-trainer">Add</button></div><div class="err-msg" id="trainer-msg" role="alert"></div></div>';
    var act = activity.length ? activity.map(function (a) {
      return '<div class="le"><span>' + esc(a.action) + '</span><span class="muted">' + esc(a.by) + (a.at ? " · " + esc(fmtWhen(a.at)) : "") + '</span></div>';
    }).join("") : '<div class="small muted">No roster updates yet.</div>';
    return trainersCard + '<div class="sec"><h2>Training path</h2><span class="hint">Default path, editable</span></div>' +
      '<div class="card set" data-testid="settings"><span class="tag">3-week solo target · 4-week hard maximum</span><br><b>Path:</b> W1 Guided → W2 Leads → W3 Solo target → W4 Intervention.<br><b>Week 3 standard:</b> Solo through a rush with minimal help.<br><b>Stations:</b> Dishes → Buns → Fryer → Grill → Front close → Closing procedures.<br><b>Levels:</b> 1 Learning · 2 Assisted · 3 Solo · 4 Signed off.<br><b>Solo target:</b> ' + s.targetWeeks + ' weeks. <b>Hard maximum:</b> ' + s.ceilingWeeks + ' weeks, never more than 4.<br><b>Stalling:</b> no level change on an item for ' + s.stallWeeks + '+ weeks.<br><span class="muted">Defaults are a 3-week solo target and a 4-week cap. You can tighten them for this store, but the cap cannot go past 4 weeks.</span>' +
      '<div class="setgrid">' + f("targetWeeks", "Solo target (weeks)", s.targetWeeks, "0.5") + f("ceilingWeeks", "Hard maximum (weeks)", s.ceilingWeeks, "0.5") + f("stallWeeks", "Stalling after (weeks)", s.stallWeeks, "0.5") + f("overloadAt", "Overloaded at (trainees)", s.overloadAt, "1") + '</div>' +
      '<div style="margin-top:12px"><button type="button" class="btn ghost sm" data-action="export-backup">Download backup</button></div>' +
      '<div style="margin-top:10px;text-align:right"><button type="button" class="linkbtn" data-action="toggle-settings">Hide settings</button></div></div>' +
      '<div class="sec"><h2>Recent updates</h2><span class="hint">Who changed the roster</span></div><div class="card track-card hist" data-testid="activity">' + act + '</div>';
  }

  function stationCuesBlock(it) {
    var cues = K.stationCues(it.key);
    if (!cues) return "";
    var open = ui.openCues === it.key;
    return '<button type="button" class="btn quiet sm cues-toggle" data-action="toggle-cues" data-item="' + it.key + '" aria-expanded="' + open + '">' + (open ? "Hide watch for" : "Watch for") + '</button>' +
      (open ? '<div class="cues" data-testid="station-cues" data-item="' + it.key + '"><div class="lbl">' + esc(cues.title) + '</div><ul>' + cues.cues.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></div>" : "");
  }

  function profile() {
    var p = person(ui.personId);
    if (!p) { ui.view = "dashboard"; return dashboard(); }
    var tracks = K.ITEMS.map(function (it) {
      var st = p.items[it.key];
      var status = K.statusOf(st.level);
      var f = K.stall(p, it.key, today(), S());
      var pace = K.stationSoloPace(p, it.key, today(), S());
      var open = ui.openItem === it.key;
      var pct = K.stationPct(st.level);
      var levels = [1, 2, 3, 4].map(function (l) { return '<div class="' + (st.level >= l ? (l === 4 ? "learned" : "done") : "") + '">' + esc(K.levelName(it.key, l)) + '</div>'; }).join("");
      var info = [];
      if (st.level && st.level < 4) info.push(K.fmtWeeks(K.weeksAtLevel(p, it.key, today())) + " wks at this level");
      if (st.level >= 4 && st.signedOff) info.push("Signed off " + K.fmtDate(st.signedOff));
      var pillCls = status === "Learned" ? "green" : status === "Learning" ? "blue" : "slate";
      var itemTr = st.trainer ? '<span class="itr">Trainer: ' + esc(st.trainer) + '</span>' : "";
      var paceCls = pace.tone === "green" ? "on" : "behind";
      return '<div class="card track-card crow" data-item="' + it.key + '" data-status="' + status + '">' +
        '<div class="top"><span class="sn">' + esc(it.name) + '</span><span class="pill ' + pillCls + '">' + (status === "Learned" ? "Learned" : status) + '</span>' +
        '<span class="pace ' + paceCls + '" data-pace="' + esc(pace.label) + '">' + esc(pace.label) + '</span></div>' +
        '<div class="mid"><div class="sbar" role="img" aria-label="' + esc(it.name) + ' progress to signed off ' + pct + '%"><div style="width:' + pct + '%;background:' + (st.level >= 4 ? "#16A34A" : "#1093D1") + '"></div></div><span class="bot">' + pct + '%</span>' +
        '<div class="stepper"><button type="button" class="btn quiet" data-action="level" data-id="' + esc(p.id) + '" data-item="' + it.key + '" data-dir="-1" aria-label="Level down ' + esc(it.name) + '"' + (st.level <= 0 ? " disabled" : "") + '>-</button>' +
        '<button type="button" class="btn quiet" data-action="level" data-id="' + esc(p.id) + '" data-item="' + it.key + '" data-dir="1" aria-label="Level up ' + esc(it.name) + '"' + (st.level >= 4 ? " disabled" : "") + '>+</button>' +
        '<button type="button" class="btn quiet sm notes-toggle" data-action="toggle-item" data-item="' + it.key + '" aria-expanded="' + open + '" aria-label="' + (open ? "Hide" : "Show") + ' notes and levels for ' + esc(it.name) + '">' + (open ? "Hide notes" : (st.note ? "Notes saved" : "Notes")) + '</button></div></div>' +
        progressionPath(p, true) +
        interventionBanner(p, it.key) +
        (st.level < 4 && it.key === K.focusStationKey(p) ? shiftChecks(p, it.key) : "") +
        '<div class="cue-row">' + stationCuesBlock(it) + '</div>' +
        (f ? '<div class="stallrow ' + f.tone + '" data-stall="' + it.key + '"><span class="pill ' + f.tone + '"><i></i>' + esc(f.label) + '</span>' + itemTr + '<button type="button" class="btn ghost sm" data-action="assign-item" data-id="' + esc(p.id) + '" data-item="' + it.key + '">Assign trainer for ' + esc(it.name) + '</button></div>' : (itemTr ? '<div class="stallrow plain">' + itemTr + '</div>' : "")) +
        (open ? '<div class="more"><div class="levels">' + levels + '</div><div class="kv" style="margin-top:8px">Level ' + st.level + ' of 4' + (info.length ? ' · ' + esc(info.join(" · ")) : "") + '</div><div class="small muted def">100% = signed off (Level 4).</div>' +
          '<div class="noterow"><input class="inp" data-note-input="' + it.key + '" aria-label="Struggling-at note for ' + esc(it.name) + '" value="' + esc(st.note) + '"><button type="button" class="btn ghost sm" data-action="save-item-note" data-id="' + esc(p.id) + '" data-item="' + it.key + '">Save note</button></div>' +
          '<div class="lbl" style="margin-top:8px">Struggling at · tap a phrase to add it</div>' + phraseChips(it.key) + '</div>' : "") +
        '</div>';
    }).join("");
    var notes = (p.notes || []).slice().reverse();
    var hist = (p.history || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    return '<div class="back"><button type="button" class="linkbtn" data-action="back">Back to team</button></div>' +
      '<div class="card hero" data-person="' + esc(p.id) + '"><div class="h1"><div class="nm">' + esc(p.name) + '</div><span class="role">' + esc(p.role) + '</span></div>' +
      handoffLine(p) +
      '<div class="meta"><div class="m"><div class="lbl">Start date</div><div class="v">' + esc(K.fmtDate(p.startDate)) + '</div></div><div class="m"><div class="lbl">Weeks in</div><div class="v">' + K.fmtWeeks(K.weeksInTraining(p, today())) + '</div></div><div class="m"><div class="lbl">Learned</div><div class="v">' + K.ITEMS.filter(function (it) { return p.items[it.key].level >= 4; }).length + ' of 6</div></div></div>' +
      overallBlock(p) + '</div>' +
      '<div class="card deleg"><div class="tr"><span class="av ' + (p.trainer ? "has" : "") + '">' + initials(p.trainer) + '</span><div><div class="lbl">Assigned trainer</div><div class="tn ' + (p.trainer ? "" : "none") + '" data-testid="trainer-name">' + esc(p.trainer || "Unassigned") + '</div></div></div><div class="acts"><button type="button" class="btn primary sm" data-action="brief" data-id="' + esc(p.id) + '">Pre-rush brief</button><button type="button" class="btn ghost sm" data-action="reassign" data-id="' + esc(p.id) + '">' + (p.trainer ? "Reassign" : "Assign trainer") + '</button><button type="button" class="btn ghost sm" data-action="edit" data-id="' + esc(p.id) + '">Edit details</button></div></div>' +
      '<div class="sec"><h2>Stations</h2><span class="hint">Bar = progress to signed off</span></div>' + tracks +
      '<div class="sec"><h2>Notes log</h2></div>' +
      '<div class="card track-card"><textarea class="inp" id="log-note" aria-label="New note"></textarea><button type="button" class="linkbtn" data-action="toggle-phrases">Quick phrases</button>' + (ui.phrasesOpen ? phraseChips("log") : "") +
      '<div class="two" style="margin-top:10px"><div class="field"><label for="log-trainer">Trainer</label><select class="inp" id="log-trainer"><option value="">Unassigned</option>' + state.trainers.map(function (t) { return '<option' + (t === p.trainer ? " selected" : "") + '>' + esc(t) + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="log-item">Station</label><select class="inp" id="log-item"><option value="">General</option>' + K.ITEMS.map(function (it) { return '<option value="' + it.key + '">' + esc(it.name) + '</option>'; }).join("") + '</select></div></div>' +
      '<div style="margin-top:10px;display:flex;justify-content:flex-end"><button type="button" class="btn primary sm" data-action="add-note" data-id="' + esc(p.id) + '">Save note</button></div>' +
      '<div class="log" data-testid="notes-log" style="margin-top:8px">' + (notes.length ? notes.map(function (n) { return '<div class="le"><div class="ld">' + esc(K.fmtDate(n.date)) + ' · ' + esc(authorOf(n)) + (n.item ? " · " + esc(K.item(n.item).name) : "") + '</div><div class="lt">' + esc(n.text) + '</div></div>'; }).join("") : '<div class="small muted" style="padding:8px 0">No notes yet.</div>') + '</div></div>' +
      '<div class="sec"><h2>Level history</h2></div><div class="card track-card hist" data-testid="history">' + (hist.length ? hist.map(function (h) { return '<div class="le"><span>' + esc(K.item(h.item).name) + ': ' + esc(h.from ? K.levelName(h.item, h.from) : "Not started") + ' → ' + esc(K.levelName(h.item, h.to)) + (h.by ? " · " + esc(h.by) : "") + '</span><span class="muted">' + esc(K.fmtDate(h.date)) + '</span></div>'; }).join("") : '<div class="small muted">No level changes recorded yet.</div>') + '</div>' +
      '<div style="margin-top:16px;text-align:center">' + (ui.confirmDelete ? '<span class="small">Remove ' + esc(p.name) + ' from the tracker? </span><button type="button" class="btn danger sm" data-action="delete-yes" data-id="' + esc(p.id) + '">Yes, remove</button> <button type="button" class="btn quiet sm" data-action="delete-no">Cancel</button>' : '<button type="button" class="btn danger sm" data-action="delete" data-id="' + esc(p.id) + '">Remove person</button>') + '</div>';
  }

  function coachingLoop() {
    return '<div class="loop" data-testid="coaching-loop" aria-label="Five-step floor coaching loop">' +
      K.COACHING_LOOP.map(function (step, i) {
        return '<div class="loop-step"><b>' + step.n + "</b><span>" + esc(step.label) + "</span></div>" + (i < K.COACHING_LOOP.length - 1 ? '<span class="loop-arrow" aria-hidden="true">→</span>' : "");
      }).join("") + "</div>";
  }

  function briefView() {
    var p = person(ui.personId);
    if (!p) {
      return '<div class="card empty-note" data-testid="brief-missing">That trainee is not on the roster. <button type="button" class="linkbtn" data-action="back">Back to team</button></div>';
    }
    var o = K.overall(p, today(), S());
    var focusKey = K.focusStationKey(p);
    var focus = K.item(focusKey);
    var notes = (p.notes || []).slice().reverse().slice(0, 5);
    return '<div class="brief" data-testid="brief-view" data-person="' + esc(p.id) + '">' +
      '<div class="back brief-back"><button type="button" class="linkbtn" data-action="open" data-id="' + esc(p.id) + '">Full profile</button>' +
      '<span class="brief-copy"><button type="button" class="btn ghost sm" data-action="copy-brief" data-id="' + esc(p.id) + '" data-testid="copy-brief">Copy brief link</button>' +
      '<button type="button" class="btn ghost sm" data-action="copy-brief-text" data-id="' + esc(p.id) + '" data-testid="copy-brief-text">Copy brief text</button></span></div>' +
      '<div class="card hero brief-hero"><div class="eyebrow">Pre-rush brief · 30-second handoff</div>' +
      '<div class="h1"><div class="nm">' + esc(p.name) + '</div><span class="pill ' + o.tone + '"><i></i>' + esc(o.label) + '</span></div>' +
      handoffLine(p) +
      progressionPath(p) +
      interventionBanner(p) +
      '<div class="brief-meta"><div><div class="lbl">Focus station</div><div class="v">' + esc(focus ? focus.name : "Dishes") + '</div></div>' +
      '<div><div class="lbl">Trainer</div><div class="v" data-testid="trainer-name">' + esc(p.trainer || "Unassigned") + '</div></div>' +
      '<div><div class="lbl">Learned</div><div class="v">' + K.ITEMS.filter(function (it) { return p.items[it.key].level >= 4; }).length + ' of 6</div></div></div>' +
      '<div class="field" style="margin-top:12px"><label for="focus-station">Current focus station</label><select class="inp" id="focus-station" data-focus-station="' + esc(p.id) + '">' +
      K.ITEMS.map(function (it) { return '<option value="' + it.key + '"' + (it.key === focusKey ? " selected" : "") + '>' + esc(it.name) + "</option>"; }).join("") +
      "</select></div></div>" +
      '<div class="card brief-focus"><div class="lbl">Shift focus & rush watch-outs</div>' +
      '<textarea class="inp" id="shift-focus" data-testid="shift-focus" aria-label="Shift focus and rush watch-outs" placeholder="Example: Watch ticket times on Grill. Call every plate to Buns.">' + esc(p.shiftFocus || "") + "</textarea>" +
      '<div class="brief-actions"><button type="button" class="btn primary sm" data-action="save-focus" data-id="' + esc(p.id) + '">Save shift focus</button></div></div>' +
      '<div class="sec"><h2>Floor coaching loop</h2></div><div class="card brief-loop">' + coachingLoop() + "</div>" +
      '<div class="sec"><h2>Latest trainer handoff notes</h2><span class="hint">Last ' + Math.max(notes.length, 0) + "</span></div>" +
      '<div class="card track-card" data-testid="handoff-notes">' + (notes.length ? notes.map(function (n) {
        return '<div class="le"><div class="ld">' + esc(K.fmtDate(n.date)) + " · " + esc(authorOf(n)) + (n.item && K.item(n.item) ? " · " + esc(K.item(n.item).name) : "") + '</div><div class="lt">' + esc(n.text) + "</div></div>";
      }).join("") : '<div class="small muted">No handoff notes yet. Log a rush check after the next rep.</div>') + "</div>" +
      '<div class="sec"><h2>Shift check-off</h2></div>' +
      '<div class="card track-card"><div class="small muted">One tap after a rush rep. Week 3 standard: ' + esc(K.SOLO_STANDARD) + ".</div>" +
      shiftChecks(p, focusKey) + "</div>" +
      "</div>";
  }

  function phraseChips(target) {
    return '<div class="phrases">' + K.PHRASES.map(function (ph) { return '<button type="button" class="phrase" data-action="phrase" data-target="' + target + '" data-phrase="' + esc(ph) + '">' + esc(ph) + '</button>'; }).join("") + '</div>';
  }

  function analysis() {
    var avg = K.avgWeeksToTrained(state, today());
    var ms = K.mostStalled(state, today());
    var hc = K.headcount(state, today());
    var rows = state.people.map(function (p) {
      return '<tr data-person="' + esc(p.id) + '"><td><button type="button" class="linkbtn" style="padding:0;color:#0f172a;font-weight:700" data-action="open" data-id="' + esc(p.id) + '">' + esc(p.name.split(" ")[0] + " " + (p.name.split(" ").slice(-1)[0][0] || "") + ".") + '</button></td>' +
        K.ITEMS.map(function (it) {
          var st = p.items[it.key], status = K.statusOf(st.level), f = K.stall(p, it.key, today(), S());
          var c = status === "Learned" ? "learned" : status === "Learning" ? "learning" : "";
          if (f) c += f.tone === "red" ? " sr" : " sa";
          return '<td><span class="cell" data-item="' + it.key + '" data-status="' + status + '"><span class="c ' + c + '">' + (status === "Learned" ? "OK" : st.level ? st.level : "-") + '</span><small>' + (status === "Learned" ? "Learned" : status === "Learning" ? "Learning" : "Not started") + '</small></span></td>';
        }).join("") + '</tr>';
    }).join("");
    var cards = state.people.map(function (p) {
      return '<div class="ready-card" data-person="' + esc(p.id) + '"><button type="button" class="linkbtn ready-name" data-action="open" data-id="' + esc(p.id) + '">' + esc(p.name) + "</button><div class=\"ready-grid\">" +
        K.ITEMS.map(function (it) {
          var st = p.items[it.key], status = K.statusOf(st.level), f = K.stall(p, it.key, today(), S());
          var c = status === "Learned" ? "learned" : status === "Learning" ? "learning" : "";
          if (f) c += f.tone === "red" ? " sr" : " sa";
          return '<div class="ready-cell"><span class="c ' + c + '">' + (status === "Learned" ? "OK" : st.level ? st.level : "-") + "</span><small>" + esc(it.short) + "</small></div>";
        }).join("") + "</div></div>";
    }).join("");
    var perItem = K.ITEMS.map(function (it) {
      var vals = state.people.filter(K.isFullyTrained).map(function (p) {
        var so = p.items[it.key].signedOff;
        return so ? K.daysBetween(p.startDate, so) / 7 : null;
      }).filter(function (v) { return v != null; });
      var learned = state.people.filter(function (p) { return p.items[it.key].level >= 4; }).length;
      var a = vals.length ? vals.reduce(function (x, y) { return x + y; }, 0) / vals.length : null;
      return '<div class="avrow" data-item="' + it.key + '"><div class="t">' + esc(it.name) + '</div><div class="track"><div class="fill blue" style="width:' + (a == null ? 0 : Math.min(100, a / S().ceilingWeeks * 100)) + '%"></div></div><div class="v">' + (a == null ? learned + " learned" : K.fmtWeeks(a) + " wks") + '</div></div>';
    }).join("");
    return '<div class="akpis">' +
      '<div class="card akpi"><div class="n" data-testid="avg-trained">' + (avg == null ? "–" : K.fmtWeeks(avg) + " wks") + '</div><div class="l">Average weeks to fully trained · target ' + S().targetWeeks + ' wks' + (avg != null ? (avg <= S().targetWeeks ? " · within target" : " · " + K.fmtWeeks(avg - S().targetWeeks) + " wks over target") : "") + '</div></div>' +
      '<div class="card akpi"><div class="n" data-testid="most-stalled">' + (ms ? esc(ms.name) : "None") + '</div><div class="l">' + (ms ? "Most-stalled item · " + ms.count + (ms.count === 1 ? " person" : " people") + " stalling" : "No one is stalling right now") + '</div></div>' +
      '<div class="card akpi"><div class="n">' + hc.inTraining + '</div><div class="l">In training · ' + hc.newThisMonth + ' new this month</div></div>' +
      '<div class="card akpi"><div class="n">' + hc.stalling + '</div><div class="l">Stalling on at least one item</div></div>' +
      '</div>' +
      '<div class="sec"><h2>Station readiness</h2><span class="hint">Tap a name for details</span></div>' +
      (!state.people.length ? '<div class="card empty-note" data-testid="readiness">No one to show yet. <button type="button" class="linkbtn" data-tab="add">Add your first trainee</button></div>' : '<div class="card gridwrap" data-testid="readiness"><table class="ready-table"><thead><tr><th>Person</th>' + K.ITEMS.map(function (it) { return '<th>' + esc(it.short === "FC" ? "Front close" : it.short === "CP" ? "Closing proc." : it.name) + '</th>'; }).join("") + '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="ready-cards">' + cards + "</div>" +
      '<div class="legend"><span>OK Learned (solo sign-off)</span><span>1-3 Learning</span><span>- Not started</span><span>Amber / red ring = stalling</span></div></div>') +
      '<div class="sec"><h2>Average weeks to sign-off by item</h2><span class="hint">Fully trained people</span></div><div class="card avg">' + (state.people.length ? perItem : '<div class="empty-note">Averages show up once people are in training.</div>') + '</div>' +
      '<div class="sec"><h2>Trainer workload</h2><span class="hint">Overloaded at ' + S().overloadAt + '+</span></div>' + workloadCard();
  }

  function week() {
    var d = K.digest(state, today());
    return '<div class="small muted" style="margin:0 4px 12px">Last 7 days · ' + esc(K.fmtDate(d.weekStart)) + ' – ' + esc(K.fmtDate(today())) + ' · weekly snapshot for the kitchen manager</div>' +
      '<div class="card head" data-testid="headcount"><div class="big">' + d.headcount.inTraining + '</div><div><div class="t1">in training</div><div class="t2">' + d.headcount.trained + ' fully trained · ' + d.headcount.stalling + ' stalling</div></div><div class="new"><b>' + d.headcount.newThisMonth + '</b><span>new this month</span></div></div>' +
      '<div class="sec"><h2>Milestones · last 7 days</h2><span class="hint">' + d.milestones.length + '</span></div>' +
      '<div class="card dg-list" data-testid="milestones">' + (d.milestones.length ? d.milestones.map(function (m) {
        var txt = m.fullyTrained ? "Fully trained · all six signed off" : m.signoff ? "Signed off on " + m.item : "Leveled up on " + m.item + " to " + m.level;
        return '<button type="button" class="dg-item" data-action="open" data-id="' + esc(m.personId) + '"><span><span class="n">' + esc(m.name) + '</span><span class="s" style="display:block">' + esc(txt) + '</span></span><span class="pill green">' + esc(K.fmtDate(m.date)) + '</span></button>';
      }).join("") : '<div class="empty-note">No level-ups or sign-offs recorded yet this week.</div>') + '</div>' +
      '<div class="sec"><h2>At risk</h2><span class="hint">' + d.risk.length + '</span></div>' +
      '<div class="card dg-list" data-testid="at-risk">' + (d.risk.length ? d.risk.map(function (r) {
        var bits = [];
        if (r.overall.key !== "track") bits.push(r.overall.label + " (week " + K.fmtWeeks(r.overall.weeks) + ")");
        r.stalls.forEach(function (f) { bits.push(f.label + " on " + f.name); });
        var tone = r.overall.key === "limit" || r.stalls.some(function (f) { return f.tone === "red"; }) ? "red" : "amber";
        return '<div class="dg-item" style="flex-wrap:wrap"><button type="button" class="linkbtn" style="padding:0;text-align:left" data-action="open" data-id="' + esc(r.personId) + '"><span class="n" style="color:#0f172a">' + esc(r.name) + '</span><span class="s" style="display:block">' + esc(bits.join(" · ")) + ' · ' + esc(r.trainer || "Unassigned") + '</span></button><span style="display:flex;gap:6px;align-items:center"><span class="pill ' + tone + '"><i></i>' + (tone === "red" ? "Urgent" : "Watch") + '</span><button type="button" class="btn hot sm" data-action="reassign" data-id="' + esc(r.personId) + '">Reassign</button></span></div>';
      }).join("") : '<div class="empty-note">No one is at risk this week.</div>') + '</div>' +
      '<div class="sec"><h2>Trainer load</h2><span class="hint">Overloaded at ' + S().overloadAt + '+</span></div>' + workloadCard();
  }

  function blankForm() {
    return { name: "", role: "New hire", startDate: today(), trainer: "", startItem: "dishes", levels: { dishes: 0, buns: 0, fryer: 0, grill: 0, frontClose: 0, closing: 0 }, picked: {}, errors: {} };
  }
  function formFromPerson(p) {
    var lv = {}; K.ITEMS.forEach(function (it) { lv[it.key] = p.items[it.key].level; });
    return { name: p.name, role: p.role, startDate: p.startDate, trainer: p.trainer || "", startItem: p.startItem || "dishes", levels: lv, errors: {} };
  }
  function personForm() {
    if (!form) form = ui.editId && person(ui.editId) ? formFromPerson(person(ui.editId)) : blankForm();
    var e = form.errors || {};
    var editing = !!ui.editId;
    return '<div class="card form" data-testid="person-form"><h2>' + (editing ? "Edit " + esc(person(ui.editId).name) : "Add a trainee") + '</h2><div class="small muted" style="margin-top:3px">' + (editing ? "Update their details, start date and station levels." : "Add a new hire or a regular worker who is still developing stations.") + '</div>' +
      '<div class="f field"><label for="f-name">Name</label><input class="inp ' + (e.name ? "err" : "") + '" id="f-name" data-field="name" value="' + esc(form.name) + '" autocomplete="off">' + (e.name ? '<div class="err-msg" data-err="name">' + esc(e.name) + '</div>' : "") + '</div>' +
      '<div class="f field"><label>Role</label><div class="seg" role="group" aria-label="Role"><button type="button" data-action="role" data-role="New hire" class="' + (form.role === "New hire" ? "on" : "") + '">New hire</button><button type="button" data-action="role" data-role="Regular worker" class="' + (form.role === "Regular worker" ? "on" : "") + '">Regular worker</button></div></div>' +
      '<div class="f field"><label for="f-start">Start date</label><input class="inp ' + (e.startDate ? "err" : "") + '" id="f-start" type="date" data-field="startDate" value="' + esc(form.startDate) + '">' + (e.startDate ? '<div class="err-msg" data-err="startDate">' + esc(e.startDate) + '</div>' : "") + '</div>' +
      '<div class="f field"><label for="f-trainer">Assigned trainer</label><select class="inp" id="f-trainer" data-field="trainer"><option value="">Unassigned</option>' + state.trainers.map(function (t) { return '<option' + (t === form.trainer ? " selected" : "") + '>' + esc(t) + '</option>'; }).join("") + '</select></div>' +
      '<div class="f field"><label for="f-startitem">Starting station</label><select class="inp" id="f-startitem" data-field="startItem">' + K.ITEMS.map(function (it) { return '<option value="' + it.key + '"' + (it.key === form.startItem ? " selected" : "") + '>' + esc(it.name) + '</option>'; }).join("") + '</select></div>' +
      '<div class="f"><div class="lbl">Starting level per station</div>' + K.ITEMS.map(function (it) {
        return '<div class="lvl-row"><div style="font-size:14px;font-weight:600">' + esc(it.name) + '</div><div class="seg" role="group" aria-label="' + esc(it.name) + ' level">' + [0, 1, 2, 3, 4].map(function (l) { return '<button type="button" data-action="level-pick" data-item="' + it.key + '" data-level="' + l + '" class="' + (form.levels[it.key] === l ? "on" : "") + '" aria-label="' + esc(it.name) + ': ' + esc(l ? K.levelName(it.key, l) : "Not started") + '">' + (l ? l : "–") + '</button>'; }).join("") + '</div></div>';
      }).join("") + '<div class="small muted" style="margin-top:8px">– Not started · 1 Learning · 2 Assisted · 3 Solo · 4 Rush-ready / Signed off</div></div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-action="cancel-form">Cancel</button><button type="button" class="btn primary" data-action="save-form">' + (editing ? "Save changes" : "Save trainee") + '</button></div>' +
      '<div class="formmsg" id="form-msg" role="alert"></div></div>';
  }

  var sheetOpener = null;
  var sheetWasOpen = false;
  function renderSheet() {
    if (!ui.sheet) {
      overlay.innerHTML = "";
      if (sheetWasOpen) { sheetWasOpen = false; if (sheetOpener && document.contains(sheetOpener)) sheetOpener.focus({ preventScroll: true }); sheetOpener = null; }
      return;
    }
    if (ui.sheet.signoff) {
      var sp = person(ui.sheet.id);
      if (!sp) { ui.sheet = null; overlay.innerHTML = ""; return; }
      overlay.innerHTML = '<div class="scrim" data-action="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="Confirm sign-off" data-testid="signoff-sheet"><h3>Confirm sign-off</h3><div class="small muted">' + esc(sp.name) + " marked Solo through rush on " + esc(K.item(ui.sheet.item).name) + ". Sign off this station at Level 4?</div><div class=\"actions\"><button type=\"button\" class=\"btn ghost\" data-action=\"signoff-no\">Keep current level</button><button type=\"button\" class=\"btn primary\" data-action=\"signoff-yes\" data-id=\"" + esc(sp.id) + "\" data-item=\"" + ui.sheet.item + "\">Sign off</button></div></div></div>";
      return;
    }
    if (ui.sheet.filter) {
      if (!sheetWasOpen) { sheetOpener = document.activeElement; sheetWasOpen = true; }
      var fo = filterOptions().map(function (c) {
        return '<button type="button" class="opt ' + (c[0] === ui.filter ? "cur" : "") + '" data-action="pick-filter" data-filter="' + c[0] + '"><span class="on">' + esc(c[1]) + '</span><span class="cnt">' + c[2] + '</span></button>';
      }).join("");
      var hadF = overlay.contains(document.activeElement);
      overlay.innerHTML = '<div class="scrim" data-action="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="Filter team" data-testid="filter-sheet"><h3>Filter team</h3><div class="small muted">Show only…</div>' + fo + '<div style="margin-top:12px;text-align:right"><button type="button" class="btn quiet sm" data-action="close-sheet">Close</button></div></div></div>';
      if (!hadF) { var ff = overlay.querySelector(".opt.cur") || overlay.querySelector(".opt"); if (ff) ff.focus({ preventScroll: true }); }
      return;
    }
    var p = person(ui.sheet.id); if (!p) { ui.sheet = null; overlay.innerHTML = ""; return; }
    var w = K.workload(state);
    var it = ui.sheet.item ? K.item(ui.sheet.item) : null;
    var current = it ? (p.items[it.key].trainer || p.trainer) : p.trainer;
    var opts = w.list.map(function (t) {
      return '<button type="button" class="opt ' + (t.name === current ? "cur" : "") + '" data-action="pick-trainer" data-trainer="' + esc(t.name) + '"><span><span class="on">' + esc(t.name) + '</span><span class="s small muted" style="display:block">' + (t.name === current ? "Current trainer" : "Tap to assign") + '</span></span><span class="cnt ' + (t.overloaded ? "over" : "") + '">' + t.count + (t.overloaded ? " · Overloaded" : t.count === 1 ? " trainee" : " trainees") + '</span></button>';
    }).join("");
    if (!w.list.length) opts = '<div class="small muted" style="padding:8px 2px">No trainers yet. Add trainers in Settings.</div>' + opts;
    opts += '<button type="button" class="opt ' + (!current ? "cur" : "") + '" data-action="pick-trainer" data-trainer=""><span class="on">Unassigned</span><span class="cnt un">' + w.unassigned + '</span></button>';
    if (!sheetWasOpen) { sheetOpener = document.activeElement; sheetWasOpen = true; }
    var hadFocusInside = overlay.contains(document.activeElement);
    overlay.innerHTML = '<div class="scrim" data-action="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="Assign trainer" data-testid="assign-sheet"><h3>' + (it ? "Assign trainer for " + esc(it.name) : "Reassign trainer") + '</h3><div class="small muted">' + esc(p.name) + ' · pick a trainer, one tap assigns</div>' + opts + '<div style="margin-top:12px;text-align:right"><button type="button" class="btn quiet sm" data-action="close-sheet">Close</button></div></div></div>';
    if (!hadFocusInside) { var first = overlay.querySelector(".opt.cur") || overlay.querySelector(".opt"); if (first) first.focus({ preventScroll: true }); }
  }
  function trapSheetTab(ev) {
    if (ev.key !== "Tab" || !ui.sheet) return;
    var f = Array.prototype.slice.call(overlay.querySelectorAll("button"));
    if (!f.length) return;
    var i = f.indexOf(document.activeElement);
    ev.preventDefault();
    var n = ev.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 || i < 0 ? 0 : i + 1);
    f[n].focus({ preventScroll: true });
  }

  function captureDrafts() {
    var d = { scroll: window.scrollY, fields: {} };
    app.querySelectorAll("textarea, input[data-note-input]").forEach(function (el) {
      var k = el.id || ("note:" + el.getAttribute("data-note-input"));
      d.fields[k] = el.value;
    });
    ["log-trainer", "log-item", "focus-station"].forEach(function (id) { var el = document.getElementById(id); if (el) d.fields[id] = el.value; });
    return d;
  }
  function restoreDrafts(d) {
    Object.keys(d.fields).forEach(function (k) {
      var el = k.indexOf("note:") === 0 ? app.querySelector('[data-note-input="' + k.slice(5) + '"]') : document.getElementById(k);
      if (el) el.value = d.fields[k];
    });
    window.scrollTo(0, d.scroll);
  }
  var keepDrafts = false;
  function rerender() { keepDrafts = true; render(); keepDrafts = false; }

  function render() {
    if (!app) return;
    var drafts = keepDrafts ? captureDrafts() : null;
    var html;
    if (ui.view === "profile") html = profile();
    else if (ui.view === "brief") html = briefView();
    else if (ui.view === "analysis") html = analysis();
    else if (ui.view === "week") html = week();
    else if (ui.view === "add") html = personForm();
    else html = dashboard();
    app.innerHTML = html;
    var titles = { dashboard: "Kitchen Crew Tracker", profile: "Trainee profile", brief: "Pre-Rush Brief", analysis: "Training Analysis", week: "This Week", add: ui.editId ? "Edit trainee" : "Add a trainee" };
    var titleEl = document.getElementById("hdr-title");
    if (titleEl) titleEl.textContent = titles[ui.view] || "Kitchen Crew Tracker";
    var tabFor = ui.view === "profile" || ui.view === "brief" ? "dashboard" : ui.view;
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === tabFor); });
    if (ui.view === "brief" && ui.personId) setBriefUrl(ui.personId);
    else if (ui.view !== "brief") setBriefUrl(null);
    renderSheet();
    if (drafts) restoreDrafts(drafts);
  }
  function go(view) { ui.openItem = null; ui.openCues = null; ui.view = view; ui.confirmDelete = false; ui.removeTrainer = null; render(); window.scrollTo(0, 0); }

  function setLevel(p, key, lvl) {
    var st = p.items[key];
    lvl = Math.max(0, Math.min(4, lvl));
    if (lvl === st.level) return;
    var wasTrained = K.isFullyTrained(p);
    p.history = p.history || [];
    p.history.push({ date: today(), item: key, from: st.level, to: lvl, by: viewerName });
    st.level = lvl;
    st.levelSince = lvl && lvl < 4 ? today() : null;
    st.signedOff = lvl >= 4 ? today() : null;
    st.note = "";
    if (K.isFullyTrained(p) && !wasTrained) p.completedDate = today();
    if (!K.isFullyTrained(p)) p.completedDate = null;
  }

  function saveForm() {
    var v = K.validatePerson(form, { people: state.people, today: today() }, ui.editId);
    form.name = v.name;
    form.errors = v.errors;
    if (!v.ok) { render(); var m = document.getElementById("form-msg"); if (m) m.textContent = "Please fix the highlighted fields."; return; }
    if (ui.editId) {
      var p = person(ui.editId);
      p.name = v.name; p.role = form.role; p.startDate = form.startDate; p.trainer = form.trainer; p.startItem = form.startItem;
      K.ITEMS.forEach(function (it) { setLevel(p, it.key, form.levels[it.key]); });
      save("Updated " + p.name);
      ui.personId = p.id; ui.editId = null; form = null; go("profile"); toast("Changes saved");
    } else {
      var np = { id: "p" + Date.now(), name: v.name, role: form.role, startDate: form.startDate, trainer: form.trainer, startItem: form.startItem, focusStation: form.startItem, shiftFocus: "", items: {}, history: [], notes: [] };
      K.ITEMS.forEach(function (it) {
        var l = form.levels[it.key] || 0;
        if (!l && it.key === form.startItem && !(form.picked && form.picked[it.key])) l = 1;
        np.items[it.key] = { level: l, levelSince: l && l < 4 ? form.startDate : null, signedOff: l >= 4 ? today() : null, note: "", trainer: "" };
        if (l) np.history.push({ date: today(), item: it.key, from: 0, to: l, baseline: true, by: viewerName });
      });
      if (K.isFullyTrained(np)) np.completedDate = today();
      state.people.push(np);
      save("Added trainee " + np.name);
      form = null; ui.filter = "all"; go("dashboard"); toast(np.name + " added");
    }
  }

  function addTrainer() {
    var inp = document.getElementById("new-trainer"); var msg = document.getElementById("trainer-msg");
    var name = inp ? inp.value.trim().replace(/\s+/g, " ") : "";
    function bad(m) { if (msg) msg.textContent = m; if (inp) inp.focus(); }
    if (!name) return bad("Enter the trainer's name.");
    if (name.length < 2) return bad("Name is too short.");
    if (state.trainers.some(function (x) { return x.toLowerCase() === name.toLowerCase(); })) return bad("That trainer is already on the list.");
    state.trainers.push(name); save("Added trainer " + name); rerender(); toast(name + " added");
    var again = document.getElementById("new-trainer"); if (again) again.focus({ preventScroll: true });
  }

  async function downloadBackup() {
    try {
      var res = await fetch("/api/export", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error("export");
      var blob = await res.blob();
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "kitchen-crew-backup-" + today() + ".json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      toast("Backup downloaded");
    } catch (e) { toast("Could not download the backup"); }
  }

  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else window.prompt("Copy this text", text);
      toast(okMsg);
    } catch (e) {
      window.prompt("Copy this text", text);
    }
  }
  async function copyBrief(id) { await copyText(briefUrl(id), "Brief link copied"); }
  async function copyBriefText(id) {
    var p = person(id); if (!p) return;
    await copyText(K.briefText(p, today(), S()), "Brief text copied");
  }

  function logShiftCheck(id, itemKey, check) {
    var p = person(id); if (!p) return;
    var key = itemKey && K.item(itemKey) ? itemKey : K.focusStationKey(p);
    var extra = "";
    var noteEl = document.querySelector('[data-check-note="' + safeId(id) + '"]');
    if (noteEl && noteEl.value.trim()) extra = " · " + noteEl.value.trim();
    p.notes = p.notes || [];
    p.notes.push({ date: today(), trainer: p.trainer || "Unassigned", item: key, text: check + extra, by: viewerName });
    save("Logged " + check + " for " + p.name);
    if (check === "Solo through rush" && K.trainingWeek(p, today(), S()) >= 3 && p.items[key].level < 4) {
      ui.sheet = { signoff: true, id: id, item: key };
      rerender();
      return;
    }
    rerender();
    toast("Shift check saved");
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-action],[data-tab]");
    if (!t) return;
    if (t.hasAttribute("data-tab")) { var tb = t.getAttribute("data-tab"); if (tb === "add") { ui.editId = null; form = null; } go(tb); return; }
    var a = t.getAttribute("data-action");
    var id = t.getAttribute("data-id");
    if (a === "undo") { var fn = undoFn; undoFn = null; var tt = document.getElementById("toast"); if (tt) tt.remove(); if (fn) fn(); return; }
    if (a === "close-sheet") { if (ev.target.closest(".sheet") && !t.classList.contains("btn")) return; ui.sheet = null; renderSheet(); return; }
    if (a === "open") { ui.personId = id; go("profile"); }
    else if (a === "brief") { ui.personId = id; go("brief"); }
    else if (a === "back") { go("dashboard"); }
    else if (a === "open-filter") { ui.sheet = { filter: true }; renderSheet(); }
    else if (a === "pick-filter") { ui.filter = t.getAttribute("data-filter"); ui.sheet = null; render(); toast("Showing: " + filterLabel()); }
    else if (a === "toggle-item") { var ki = t.getAttribute("data-item"); ui.openItem = ui.openItem === ki ? null : ki; rerender(); }
    else if (a === "toggle-cues") { var ck = t.getAttribute("data-item"); ui.openCues = ui.openCues === ck ? null : ck; rerender(); }
    else if (a === "filter") { ui.filter = t.getAttribute("data-filter"); render(); }
    else if (a === "reassign") { ui.sheet = { id: id, item: null }; renderSheet(); }
    else if (a === "assign-item") { ui.sheet = { id: id, item: t.getAttribute("data-item") }; renderSheet(); }
    else if (a === "pick-trainer") {
      var p = person(ui.sheet.id); var tr = t.getAttribute("data-trainer");
      if (ui.sheet.item) {
        p.items[ui.sheet.item].trainer = tr;
        var itemName = K.item(ui.sheet.item).name;
        save("Assigned " + itemName + " trainer for " + p.name);
        ui.sheet = null; rerender(); toast(tr ? itemName + " trainer for " + p.name + ": " + tr : itemName + " trainer cleared");
      } else {
        p.trainer = tr;
        save("Reassigned trainer for " + p.name);
        ui.sheet = null; render(); toast(tr ? p.name + " assigned to " + tr : p.name + " set to unassigned");
      }
    }
    else if (a === "level") {
      var pp = person(id); var key = t.getAttribute("data-item"); var dir = Number(t.getAttribute("data-dir"));
      var before = clone(pp);
      setLevel(pp, key, pp.items[key].level + dir); save("Updated " + K.item(key).name + " for " + pp.name); rerender();
      var nl = pp.items[key].level;
      toast(K.item(key).name + ": " + (nl ? K.levelName(key, nl) : "Not started"), function () {
        state.people = state.people.map(function (x) { return x.id === before.id ? before : x; });
        save("Undid a station level change"); rerender(); toast("Undone");
      });
    }
    else if (a === "edit") { ui.editId = id; form = formFromPerson(person(id)); go("add"); }
    else if (a === "role") { form.role = t.getAttribute("data-role"); render(); }
    else if (a === "level-pick") { form.levels[t.getAttribute("data-item")] = Number(t.getAttribute("data-level")); form.picked = form.picked || {}; form.picked[t.getAttribute("data-item")] = true; rerender(); }
    else if (a === "save-form") { saveForm(); }
    else if (a === "cancel-form") { var back = ui.editId ? "profile" : "dashboard"; ui.editId = null; form = null; go(back); }
    else if (a === "phrase") {
      var target = t.getAttribute("data-target");
      var input = target === "log" ? document.getElementById("log-note") : document.querySelector('[data-note-input="' + target + '"]');
      if (input) { var cur = input.value.trim(); var ph = t.getAttribute("data-phrase"); input.value = cur ? (/[.!?]$/.test(cur) ? cur + " " : cur + ". ") + ph : ph; input.focus(); }
    }
    else if (a === "save-item-note") {
      var pi = person(id); var ik = t.getAttribute("data-item");
      var inp = document.querySelector('[data-note-input="' + ik + '"]');
      var newNote = inp.value.trim();
      var changed = newNote !== (pi.items[ik].note || "");
      pi.items[ik].note = newNote;
      if (newNote && changed) { pi.notes = pi.notes || []; pi.notes.push({ date: today(), trainer: pi.items[ik].trainer || pi.trainer || "Unassigned", item: ik, text: pi.items[ik].note, by: viewerName }); }
      save("Saved a station note for " + pi.name); rerender(); toast("Note saved");
    }
    else if (a === "add-note") {
      var pn = person(id); var ta = document.getElementById("log-note");
      if (!ta.value.trim()) { toast("Write a note or tap a phrase first"); return; }
      pn.notes = pn.notes || [];
      pn.notes.push({ date: today(), trainer: document.getElementById("log-trainer").value || "Unassigned", item: document.getElementById("log-item").value, text: ta.value.trim(), by: viewerName });
      save("Added a note for " + pn.name); rerender(); toast("Note saved");
    }
    else if (a === "save-focus") {
      var pf = person(id); var taF = document.getElementById("shift-focus");
      pf.shiftFocus = taF ? taF.value.trim() : "";
      save("Updated shift focus for " + pf.name); rerender(); toast("Shift focus saved");
    }
    else if (a === "shift-check") { logShiftCheck(id, t.getAttribute("data-item"), t.getAttribute("data-check")); }
    else if (a === "signoff-yes") {
      var so = person(id); var sk = t.getAttribute("data-item");
      if (so && sk) { setLevel(so, sk, 4); save("Signed off " + K.item(sk).name + " for " + so.name); }
      ui.sheet = null; rerender(); toast("Station signed off");
    }
    else if (a === "signoff-no") { ui.sheet = null; renderSheet(); toast("Shift check saved"); }
    else if (a === "toggle-phrases") { ui.phrasesOpen = !ui.phrasesOpen; rerender(); }
    else if (a === "copy-brief") { copyBrief(id); }
    else if (a === "copy-brief-text") { copyBriefText(id); }
    else if (a === "export-backup") { downloadBackup(); }
    else if (a === "delete") { ui.confirmDelete = true; render(); }
    else if (a === "delete-no") { ui.confirmDelete = false; render(); }
    else if (a === "delete-yes") { var gone = person(id); state.people = state.people.filter(function (x) { return x.id !== id; }); save("Removed " + (gone ? gone.name : "a trainee")); ui.confirmDelete = false; go("dashboard"); toast("Trainee removed"); }
    else if (a === "toggle-settings") { ui.settingsOpen = !ui.settingsOpen; rerender(); }
    else if (a === "open-trainers") { ui.sheet = null; ui.settingsOpen = true; if (ui.view !== "dashboard") { ui.view = "dashboard"; } render(); var nt = document.getElementById("new-trainer"); if (nt) { nt.scrollIntoView({ block: "center" }); nt.focus({ preventScroll: true }); } }
    else if (a === "add-trainer") { addTrainer(); }
    else if (a === "remove-trainer") { ui.removeTrainer = state.trainers[Number(t.getAttribute("data-idx"))]; rerender(); }
    else if (a === "remove-trainer-no") { ui.removeTrainer = null; rerender(); }
    else if (a === "remove-trainer-yes") {
      var rn = state.trainers[Number(t.getAttribute("data-idx"))];
      state.trainers = state.trainers.filter(function (x) { return x !== rn; });
      state.people.forEach(function (pp2) {
        if (pp2.trainer === rn) pp2.trainer = "";
        K.ITEMS.forEach(function (it2) { if (pp2.items[it2.key].trainer === rn) pp2.items[it2.key].trainer = ""; });
      });
      ui.removeTrainer = null; save("Removed trainer " + rn); rerender(); toast(rn + " removed");
    }
  });

  var hdrAdd = document.getElementById("hdr-add");
  if (hdrAdd) hdrAdd.addEventListener("click", function () { ui.editId = null; form = null; go("add"); });

  if (app) {
    app.addEventListener("input", function (ev) {
      var f = ev.target.getAttribute("data-field");
      if (f && form) form[f] = ev.target.value;
    });
    app.addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-field");
      if (f && form) form[f] = ev.target.value;
      var fs = ev.target.getAttribute("data-focus-station");
      if (fs) {
        var p = person(fs);
        if (p) { p.focusStation = ev.target.value; save("Updated focus station for " + p.name); rerender(); toast("Focus station updated"); }
      }
      var sk = ev.target.getAttribute("data-setting");
      if (sk) {
        var v = Number(ev.target.value);
        if (v > 0) {
          var next = Object.assign({}, state.settings); next[sk] = v;
          if (next.ceilingWeeks < next.targetWeeks) { rerender(); toast("The hard limit can't be lower than the target"); }
          else if (next.ceilingWeeks > 4) { rerender(); toast("Training cannot go past the 4-week hard maximum"); }
          else if (next.stallWeeks > next.stallRedWeeks) { rerender(); toast("Stalling threshold can't be above " + next.stallRedWeeks + " weeks"); }
          else { state.settings = next; save("Updated training settings"); rerender(); toast("Settings updated"); }
        }
        else render();
      }
    });
  }
  document.addEventListener("keydown", function (ev) {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.classList && ev.target.classList.contains("p-open")) { ev.preventDefault(); ev.target.click(); }
    trapSheetTab(ev);
    if (ev.key === "Escape" && ui.sheet) { ui.sheet = null; renderSheet(); }
    if (ev.key === "Enter" && ev.target.id === "f-name") { ev.preventDefault(); saveForm(); }
    if (ev.key === "Enter" && ev.target.id === "new-trainer") { ev.preventDefault(); addTrainer(); }
  });

  async function boot() {
    if (!window.KTT) {
      if (app) app.innerHTML = '<div class="card empty-note">The tracker could not start. Refresh the page.</div>';
      return;
    }
    try {
      var me = await fetchJson("/api/me");
      if (me.res.status === 401) {
        if (app) app.innerHTML = '<div class="card empty-note" data-testid="signin">Sign in to open the crew roster.</div>';
        return;
      }
      if (me.data && me.data.name) viewerName = me.data.name;
      await reloadFromServer();
      var bid = briefIdFromUrl();
      if (bid && safeId(bid)) { ui.personId = bid; ui.view = "brief"; }
      booted = true;
      render();
    } catch (e) {
      loadFailed = true;
      if (app) app.innerHTML = '<div class="card empty-note" data-testid="load-error">The roster could not be loaded. <button type="button" class="linkbtn" onclick="location.reload()">Try again</button></div>';
    }
  }

  setInterval(function () {
    if (!booted || document.hidden || ui.sheet || ui.view === "add") return;
    fetchJson("/api/state").then(function (got) {
      if (!got.res.ok || !got.data) return;
      if (Number(got.data.revision) !== revision) {
        applyDoc(got.data);
        rerender();
      }
    }).catch(function () {});
  }, 15000);

  boot();
  window.KTTApp = { getState: function () { return clone(state); }, getRevision: function () { return revision; } };
})();
