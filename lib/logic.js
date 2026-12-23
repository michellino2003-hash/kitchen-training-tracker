/* Kitchen Training Tracker: pure logic (shared by the browser and Node tests). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KTT = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ITEMS = [
    { key: "dishes", name: "Dishes", short: "D", close: false },
    { key: "buns", name: "Buns", short: "B", close: false },
    { key: "fryer", name: "Fryer", short: "F", close: false },
    { key: "grill", name: "Grill", short: "G", close: false },
    { key: "frontClose", name: "Front close", short: "FC", close: true },
    { key: "closing", name: "Closing procedures", short: "CP", close: true }
  ];
  var TRAINERS = [];
  var PHRASES = [
    "Needs speed during rush", "Ticket times slow", "Food safety reminder given",
    "Station setup incomplete", "Great hustle today", "Ready for sign-off",
    "Needs another shift on this station", "Close checklist missed steps", "Coached on portioning"
  ];
  var DEFAULT_SETTINGS = { targetWeeks: 3, ceilingWeeks: 4, stallWeeks: 2, stallRedWeeks: 4, overloadAt: 4 };
  var DAY = 86400000;
  var COACHING_LOOP = [
    { n: 1, label: "Explain" },
    { n: 2, label: "Demo" },
    { n: 3, label: "Watch" },
    { n: 4, label: "Specific fix" },
    { n: 5, label: "Verify solo" }
  ];
  var RUSH_PHRASES = [
    "Rush rep observed",
    "Applied the shift focus",
    "Needed a reminder on the watch-out",
    "Ready for another rush rep",
    "Keep the same focus next shift"
  ];
  var STATION_CUES = {
    dishes: { title: "Watch for", cues: ["Rinse first", "Keep the machine running", "Clear high-turn trays before rush"] },
    buns: { title: "Watch for", cues: ["One order at a time", "Accuracy first", "Restock early"] },
    fryer: { title: "Watch for", cues: ["Stock freezer/cod cart before rush", "Drop cod/longest items first", "Stagger fries so oil stays hot"] },
    grill: { title: "Watch for", cues: ["Watch patty counts on screen", "Stay ahead before rush hits", "Clean flip/reset rhythm"] },
    frontClose: { title: "Watch for", cues: ["Clean/wipe/sanitize in sequence", "Don't skip detail checks", "Verify handoff stock"] },
    closing: { title: "Watch for", cues: ["Finish in order", "Equipment shutdown checks", "Leave everything stocked for openers"] }
  };
  var SHIFT_CHECKS = ["Needed help", "Some help", "Solo through rush"];
  var SOLO_STANDARD = "Solo through a rush with minimal help";

  function parseDate(s) { var p = String(s).split("-").map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
  function toISO(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(s, n) { return toISO(parseDate(s) + n * DAY); }
  function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / DAY); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function fmtDate(s) {
    if (!s) return "";
    var m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    var p = String(s).split("-").map(Number);
    return m[p[1] - 1] + " " + p[2];
  }
  function fmtWeeks(w) { var r = Math.round(w * 10) / 10; return (Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1)); }

  function item(key) { for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].key === key) return ITEMS[i]; return null; }
  function stationCues(key) { return STATION_CUES[key] || null; }
  function focusStationKey(p) {
    if (!p || !p.items) return ITEMS[0].key;
    if (p.focusStation && item(p.focusStation)) return p.focusStation;
    if (p.startItem && item(p.startItem) && p.items[p.startItem] && p.items[p.startItem].level < 4) return p.startItem;
    for (var i = 0; i < ITEMS.length; i++) {
      var st = p.items[ITEMS[i].key];
      if (st && st.level < 4) return ITEMS[i].key;
    }
    return p.startItem && item(p.startItem) ? p.startItem : ITEMS[0].key;
  }
  function levelName(key, lvl) {
    var it = item(key);
    if (!lvl) return "Not started";
    if (lvl === 1) return "Learning";
    if (lvl === 2) return "Assisted";
    if (lvl === 3) return it && it.close ? "Solo close" : "Solo on slow shifts";
    return it && it.close ? "Signed off" : "Rush-ready";
  }
  function statusOf(lvl) { return lvl >= 4 ? "Learned" : lvl >= 1 ? "Learning" : "Not started"; }
  function stationPct(lvl) { return (lvl || 0) * 25; }

  function weeksInTraining(p, today) {
    var end = today;
    if (isFullyTrained(p) && p.completedDate) end = p.completedDate;
    return Math.max(0, daysBetween(p.startDate, end) / 7);
  }
  function isFullyTrained(p) { return ITEMS.every(function (it) { return p.items[it.key] && p.items[it.key].level >= 4; }); }

  var PROGRESSION = [
    { week: 1, key: "guided", short: "W1 Guided", title: "Guided", detail: "Trainer-assisted. Watch, then work the station with help." },
    { week: 2, key: "leads", short: "W2 Leads", title: "Leads", detail: "Trainee leads the station with live coaching." },
    { week: 3, key: "solo", short: "W3 Solo target", title: "Solo target", detail: "Solo through a rush with minimal help." },
    { week: 4, key: "intervention", short: "W4 Intervention", title: "Intervention", detail: "Hard 4-week cap. A manager must decide the next step." }
  ];

  function trainingWeek(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var w = weeksInTraining(p, today);
    if (w >= s.ceilingWeeks) return 4;
    return Math.min(4, Math.floor(w) + 1);
  }
  function progressionPhase(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var week = trainingWeek(p, today, s);
    var phase = PROGRESSION[week - 1];
    var w = weeksInTraining(p, today);
    return {
      week: week,
      key: phase.key,
      short: phase.short,
      title: phase.title,
      detail: phase.detail,
      weeks: w,
      atCap: w >= s.ceilingWeeks,
      pastTarget: w >= s.targetWeeks && w < s.ceilingWeeks
    };
  }
  function soloCount(p) {
    return ITEMS.filter(function (it) { return p.items[it.key] && p.items[it.key].level >= 3; }).length;
  }
  function stationSoloPace(p, key, today, s) {
    s = s || DEFAULT_SETTINGS;
    var st = p.items[key];
    var w = weeksInTraining(p, today);
    var lvl = st ? st.level : 0;
    if (lvl >= 4) return { key: "signed", label: "Signed off", tone: "green" };
    if (lvl >= 3) return { key: "solo", label: "Solo", tone: "green" };
    if (w >= s.ceilingWeeks) return { key: "cap", label: "At 4-wk cap", tone: "red" };
    if (w >= s.targetWeeks) return { key: "late", label: "Past solo target", tone: "amber" };
    var expected = w < 1 ? 1 : w < 2 ? 2 : 3;
    if (lvl >= expected) return { key: "pace", label: "Pacing to solo", tone: "green" };
    if (!lvl) return { key: "none", label: "Not started", tone: "slate" };
    return { key: "behind", label: "Behind solo pace", tone: "amber" };
  }

  /* Overall status against the 3-week target and 4-week ceiling. */
  function overall(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var w = weeksInTraining(p, today);
    if (isFullyTrained(p)) return { key: "trained", label: "Fully trained", tone: "green", weeks: w };
    if (w >= s.ceilingWeeks) return { key: "limit", label: "At 4-wk cap", tone: "red", weeks: w };
    if (w >= s.targetWeeks) return { key: "past", label: "Past 3-wk target", tone: "amber", weeks: w };
    return { key: "track", label: "On track", tone: "green", weeks: w };
  }
  function overallLabel(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var o = overall(p, today, s);
    var phase = progressionPhase(p, today, s);
    if (o.key === "trained") return "Fully trained · finished in " + fmtWeeks(o.weeks) + " wks";
    if (o.key === "limit") return "Week " + fmtWeeks(o.weeks) + " · 4-week hard cap · intervention";
    if (o.key === "past") return "Week " + fmtWeeks(o.weeks) + " · past 3-week solo target";
    return "Week " + phase.week + " · " + phase.title + " · solo by week " + s.targetWeeks;
  }

  function lastHandoff(p) {
    var notes = (p.notes || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var last = notes.length ? notes[notes.length - 1] : null;
    var trainer = (last && (last.by || last.trainer)) || p.trainer || "Unassigned";
    var date = last && last.date ? last.date : "";
    var next = String(p.shiftFocus || "").trim();
    if (!next) {
      var focus = item(focusStationKey(p));
      next = focus ? focus.name : "current station";
    }
    return { trainer: trainer, date: date, next: next };
  }
  function interventionGap(p, key) {
    if (key && p.items[key]) {
      if (p.items[key].note) return p.items[key].note;
      return "not signed off on " + item(key).name;
    }
    var unsigned = ITEMS.filter(function (it) { return p.items[it.key] && p.items[it.key].level < 4; });
    if (!unsigned.length) return "";
    var focusKeyName = focusStationKey(p);
    var focus = unsigned.filter(function (it) { return it.key === focusKeyName; })[0] || unsigned[0];
    if (p.items[focus.key].note) return p.items[focus.key].note;
    return "not signed off on " + focus.name;
  }
  function needsIntervention(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    return !isFullyTrained(p) && weeksInTraining(p, today) >= s.ceilingWeeks;
  }
  function stationNeedsIntervention(p, key, today, s) {
    var st = p.items[key];
    if (!st || st.level >= 4) return false;
    return needsIntervention(p, today, s);
  }
  function briefText(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var o = overall(p, today, s);
    var phase = progressionPhase(p, today, s);
    var handoff = lastHandoff(p);
    var focus = item(focusStationKey(p));
    var notes = (p.notes || []).slice().reverse().slice(0, 3);
    var lines = [
      p.name + " · Pre-rush brief",
      o.label + " · " + phase.short,
      "Focus: " + (focus ? focus.name : "Dishes") + " · Trainer: " + (p.trainer || "Unassigned"),
      "Last trained by " + handoff.trainer + (handoff.date ? " on " + fmtDate(handoff.date) : "") + " · Next: " + handoff.next
    ];
    if (p.shiftFocus) lines.push("Shift focus: " + p.shiftFocus);
    notes.forEach(function (n) { lines.push((n.date ? fmtDate(n.date) + " · " : "") + (n.by || n.trainer || "Trainer") + ": " + n.text); });
    lines.push("Week 3 standard: " + SOLO_STANDARD);
    return lines.join("\n");
  }

  function weeksAtLevel(p, key, today) {
    var st = p.items[key];
    if (!st || !st.level || st.level >= 4) return 0;
    return Math.max(0, daysBetween(st.levelSince || p.startDate, today) / 7);
  }
  function stall(p, key, today, s) {
    s = s || DEFAULT_SETTINGS;
    var st = p.items[key];
    if (isFullyTrained(p)) return null;
    if (!st || !st.level || st.level >= 4) return null;
    var w = weeksAtLevel(p, key, today);
    if (w >= s.stallRedWeeks) return { tone: "red", weeks: w, label: "Stalling " + fmtWeeks(Math.floor(w)) + " wks" };
    if (w >= s.stallWeeks) return { tone: "amber", weeks: w, label: "Stalling " + fmtWeeks(Math.floor(w)) + " wks" };
    return null;
  }
  function stallsFor(p, today, s) {
    return ITEMS.map(function (it) { var f = stall(p, it.key, today, s); return f ? Object.assign({ key: it.key, name: it.name }, f) : null; }).filter(Boolean);
  }
  function isStalling(p, today, s) { return stallsFor(p, today, s).length > 0; }
  function isAtRisk(p, today, s) {
    if (isFullyTrained(p)) return false;
    var o = overall(p, today, s);
    return o.key === "past" || o.key === "limit" || isStalling(p, today, s);
  }

  /* Pace tag per station: expected progress = weeks in training / 3-week target. */
  function pace(p, key, today, s) {
    s = s || DEFAULT_SETTINGS;
    var st = p.items[key];
    if (st && st.level >= 4) return "On pace";
    if (isFullyTrained(p)) return "On pace";
    if (!st || !st.level) return ""; // not started yet: no pace tag
    var expected = Math.min(1, weeksInTraining(p, today) / s.targetWeeks) * 100;
    return stationPct(st ? st.level : 0) + 1e-9 >= expected ? "On pace" : "Behind pace";
  }

  function workload(state) {
    var counts = {};
    state.trainers.forEach(function (t) { counts[t] = 0; });
    var unassigned = 0;
    state.people.forEach(function (p) {
      if (isFullyTrained(p)) return;
      var mine = {};
      if (p.trainer && counts[p.trainer] !== undefined) mine[p.trainer] = true;
      ITEMS.forEach(function (it) { var t = p.items[it.key] && p.items[it.key].trainer; if (t && counts[t] !== undefined && p.items[it.key].level < 4) mine[t] = true; });
      var keys = Object.keys(mine);
      if (!keys.length) unassigned++;
      keys.forEach(function (t) { counts[t]++; });
    });
    var list = state.trainers.map(function (t) { return { name: t, count: counts[t], overloaded: counts[t] >= state.settings.overloadAt }; });
    return { list: list, unassigned: unassigned };
  }

  function headcount(state, today) {
    var inTraining = 0, newThisMonth = 0, trained = 0, stalling = 0;
    var ym = today.slice(0, 7);
    state.people.forEach(function (p) {
      if (isFullyTrained(p)) trained++; else inTraining++;
      if (p.role === "New hire" && p.startDate.slice(0, 7) === ym) newThisMonth++;
      if (isStalling(p, today, state.settings)) stalling++;
    });
    return { inTraining: inTraining, newThisMonth: newThisMonth, trained: trained, stalling: stalling };
  }

  function avgWeeksToTrained(state, today) {
    var done = state.people.filter(isFullyTrained);
    if (!done.length) return null;
    var sum = done.reduce(function (a, p) { return a + weeksInTraining(p, today); }, 0);
    return sum / done.length;
  }
  function mostStalled(state, today) {
    var counts = {};
    state.people.forEach(function (p) { stallsFor(p, today, state.settings).forEach(function (f) { counts[f.key] = (counts[f.key] || 0) + 1; }); });
    var best = null;
    ITEMS.forEach(function (it) { if (counts[it.key] && (!best || counts[it.key] > best.count)) best = { key: it.key, name: it.name, count: counts[it.key] }; });
    return best;
  }

  /* Weekly digest from per-person history of level changes. Week = Monday..Sunday containing today. */
  function weekStart(today) {
    var d = new Date(parseDate(today));
    var dow = (d.getUTCDay() + 6) % 7;
    return toISO(parseDate(today) - dow * DAY);
  }
  function digest(state, today) {
    // Rolling last 7 days (today and the 6 days before), so a Monday still shows the past week's progress.
    var ws = addDays(today, -6);
    var milestones = [];
    state.people.forEach(function (p) {
      (p.history || []).forEach(function (h) {
        if (h.baseline) return;
        if (h.to >= 4 && isFullyTrained(p) && p.completedDate === h.date) return;
        if (h.date >= ws && h.date <= today && h.to > h.from) {
          milestones.push({ personId: p.id, name: p.name, item: item(h.item).name, from: h.from, to: h.to, date: h.date, signoff: h.to >= 4, level: levelName(h.item, h.to) });
        }
      });
      if (isFullyTrained(p) && p.completedDate && p.completedDate >= ws && p.completedDate <= today) {
        milestones.push({ personId: p.id, name: p.name, item: "All six", date: p.completedDate, fullyTrained: true });
      }
    });
    milestones.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var risk = state.people.filter(function (p) { return isAtRisk(p, today, state.settings); }).map(function (p) {
      return { personId: p.id, name: p.name, overall: overall(p, today, state.settings), stalls: stallsFor(p, today, state.settings), trainer: p.trainer };
    });
    return { weekStart: ws, milestones: milestones, risk: risk, headcount: headcount(state, today), workload: workload(state) };
  }

  function validatePerson(d, state, editingId) {
    var errors = {};
    var name = String(d.name || "").trim();
    if (!name) errors.name = "Enter the person's name.";
    else if (name.length < 2) errors.name = "Name is too short.";
    else if (state.people.some(function (p) { return p.id !== editingId && p.name.toLowerCase() === name.toLowerCase(); })) errors.name = "Someone with this name is already on the list.";
    if (!d.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(d.startDate)) errors.startDate = "Pick a start date.";
    else if (d.startDate > state.today) errors.startDate = "Start date can't be in the future.";
    if (d.role !== "New hire" && d.role !== "Regular worker") errors.role = "Choose new hire or regular worker.";
    return { ok: Object.keys(errors).length === 0, errors: errors, name: name };
  }

  function blankState() {
    return { version: 1, trainers: [], settings: Object.assign({}, DEFAULT_SETTINGS), people: [] };
  }

  function isValidState(s) {
    if (!s || typeof s !== "object" || !Array.isArray(s.people) || !Array.isArray(s.trainers)) return false;
    var st = s.settings;
    if (!st || typeof st !== "object") return false;
    var keys = ["targetWeeks", "ceilingWeeks", "stallWeeks", "stallRedWeeks", "overloadAt"];
    for (var i = 0; i < keys.length; i++) if (!(typeof st[keys[i]] === "number" && st[keys[i]] > 0)) return false;
    if (st.ceilingWeeks < st.targetWeeks) return false;
    if (st.ceilingWeeks > 4) return false;
    return s.people.every(function (p) {
      if (!p || typeof p.name !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.startDate || "") || !p.items) return false;
      return ITEMS.every(function (it) { var x = p.items[it.key]; return x && typeof x.level === "number" && x.level >= 0 && x.level <= 4; });
    });
  }

  return {
    isValidState: isValidState,
    ITEMS: ITEMS, TRAINERS: TRAINERS, PHRASES: PHRASES, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    parseDate: parseDate, toISO: toISO, addDays: addDays, daysBetween: daysBetween, todayISO: todayISO, fmtDate: fmtDate, fmtWeeks: fmtWeeks,
    item: item, stationCues: stationCues, focusStationKey: focusStationKey, levelName: levelName, statusOf: statusOf, stationPct: stationPct,
    COACHING_LOOP: COACHING_LOOP, RUSH_PHRASES: RUSH_PHRASES, STATION_CUES: STATION_CUES, SHIFT_CHECKS: SHIFT_CHECKS, SOLO_STANDARD: SOLO_STANDARD,
    PROGRESSION: PROGRESSION, trainingWeek: trainingWeek, progressionPhase: progressionPhase, soloCount: soloCount, stationSoloPace: stationSoloPace,
    lastHandoff: lastHandoff, interventionGap: interventionGap, needsIntervention: needsIntervention, stationNeedsIntervention: stationNeedsIntervention, briefText: briefText,
    weeksInTraining: weeksInTraining, isFullyTrained: isFullyTrained, overall: overall, overallLabel: overallLabel,
    weeksAtLevel: weeksAtLevel, stall: stall, stallsFor: stallsFor, isStalling: isStalling, isAtRisk: isAtRisk, pace: pace,
    workload: workload, headcount: headcount, avgWeeksToTrained: avgWeeksToTrained, mostStalled: mostStalled,
    weekStart: weekStart, digest: digest, validatePerson: validatePerson, blankState: blankState
  };
});
