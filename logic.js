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
  var TRAINERS = ["Michael Reyes", "Dana Keller", "Chris Palmer"];
  var PHRASES = [
    "Needs speed during rush", "Ticket times slow", "Food safety reminder given",
    "Station setup incomplete", "Great hustle today", "Ready for sign-off",
    "Needs another shift on this station", "Close checklist missed steps", "Coached on portioning"
  ];
  var DEFAULT_SETTINGS = { targetWeeks: 3, ceilingWeeks: 4, stallWeeks: 2, stallRedWeeks: 4, overloadAt: 4 };
  var DAY = 86400000;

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

  /* Overall status against the 3-week target and 4-week ceiling. */
  function overall(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var w = weeksInTraining(p, today);
    if (isFullyTrained(p)) return { key: "trained", label: "Fully trained", tone: "green", weeks: w };
    if (w >= s.ceilingWeeks) return { key: "limit", label: "At " + s.ceilingWeeks + "-week limit", tone: "red", weeks: w };
    if (w >= s.targetWeeks) return { key: "past", label: "Past target", tone: "amber", weeks: w };
    return { key: "track", label: "On track", tone: "green", weeks: w };
  }
  function overallLabel(p, today, s) {
    s = s || DEFAULT_SETTINGS;
    var o = overall(p, today, s);
    if (o.key === "trained") return "Fully trained · finished in " + fmtWeeks(o.weeks) + " wks";
    if (o.key === "limit") return "Week " + fmtWeeks(o.weeks) + " · " + s.ceilingWeeks + "-week limit";
    if (o.key === "past") return "Week " + fmtWeeks(o.weeks) + " · past " + s.targetWeeks + "-week target";
    return "Week " + fmtWeeks(o.weeks) + " of " + s.targetWeeks + " target";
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

  /* ---- Sample data (fictional people) ---- */
  function mk(levels, sinces, notes) {
    var o = {};
    ITEMS.forEach(function (it, i) {
      o[it.key] = { level: levels[i], levelSince: sinces[i] || null, signedOff: null, note: (notes && notes[i]) || "", trainer: "" };
    });
    return o;
  }
  function hist(entries) { return entries.map(function (e) { return { date: e[0], item: e[1], from: e[2], to: e[3] }; }); }

  function sampleState() {
    var people = [
      { id: "p1", name: "Liam Brooks", role: "New hire", startDate: "2026-11-16", trainer: "Michael Reyes",
        items: mk([4,3,2,1,0,0], [null,"2026-12-02","2026-11-16","2026-12-07"], ["","Needs speed during rush","Ticket times slow",""]),
        history: hist([["2026-11-20","dishes",0,1],["2026-11-27","dishes",1,2],["2026-12-02","dishes",2,4],["2026-12-02","buns",2,3],["2026-12-07","grill",0,1]]) },
      { id: "p2", name: "Sofia Reyes", role: "Regular worker", startDate: "2026-11-19", trainer: "Dana Keller",
        items: mk([4,4,4,3,2,1], [null,null,null,"2026-12-01","2026-11-30","2026-12-08"]),
        history: hist([["2026-12-01","grill",2,3],["2026-12-08","closing",0,1],["2026-11-30","frontClose",1,2]]) },
      { id: "p3", name: "Tyler Grant", role: "Regular worker", startDate: "2026-11-28", trainer: "Michael Reyes",
        items: mk([4,4,3,2,1,0], [null,null,"2026-12-05","2026-11-28","2026-12-09"], ["","","","Needs speed during rush"]),
        history: hist([["2026-12-05","fryer",2,3],["2026-12-09","frontClose",0,1]]) },
      { id: "p4", name: "Jordan Ellis", role: "New hire", startDate: "2026-11-30", trainer: "Michael Reyes",
        items: mk([4,3,2,1,0,0], [null,"2026-12-14","2026-12-04","2026-12-10"]),
        history: hist([["2026-12-08","buns",1,2],["2026-12-14","buns",2,3],["2026-12-04","fryer",1,2],["2026-12-10","grill",0,1]]) },
      { id: "p5", name: "Marcus Hale", role: "New hire", startDate: "2026-11-29", trainer: "",
        items: mk([4,3,2,1,0,0], [null,"2026-12-09","2026-12-06","2026-12-11"]),
        history: hist([["2026-12-09","buns",2,3],["2026-12-11","grill",0,1]]) },
      { id: "p6", name: "Owen Carter", role: "New hire", startDate: "2026-12-08", trainer: "Chris Palmer",
        items: mk([2,1,0,0,0,0], ["2026-12-11","2026-12-14"]),
        history: hist([["2026-12-08","dishes",0,1],["2026-12-11","dishes",1,2],["2026-12-14","buns",0,1]]) },
      { id: "p7", name: "Priya Nair", role: "New hire", startDate: "2026-12-10", trainer: "Michael Reyes",
        items: mk([1,0,0,0,0,0], ["2026-12-10"]),
        history: hist([["2026-12-10","dishes",0,1]]) },
      { id: "p8", name: "Ava Martinez", role: "Regular worker", startDate: "2026-11-24", completedDate: "2026-12-14", trainer: "Dana Keller",
        items: mk([4,4,4,4,4,4], []),
        history: hist([["2026-12-08","frontClose",3,4],["2026-12-14","closing",3,4]]) }
    ];
    people.forEach(function (p) {
      ITEMS.forEach(function (it) { if (p.items[it.key].level >= 4) p.items[it.key].signedOff = p.completedDate || null; });
      p.items.frontClose.signedOff = p.id === "p8" ? "2026-12-08" : null;
      p.items.closing.signedOff = p.id === "p8" ? "2026-12-14" : null;
      p.notes = [];
    });
    people[0].notes = [{ date: "2026-12-11", trainer: "Michael Reyes", item: "fryer", text: "Ticket times slow on breaded items." }];
    people[3].notes = [{ date: "2026-12-10", trainer: "Michael Reyes", item: "buns", text: "Great hustle today, moving to solo on slow shifts." }];
    people[7].items.dishes.signedOff = "2026-11-30"; people[7].items.buns.signedOff = "2026-12-03"; people[7].items.fryer.signedOff = "2026-12-05"; people[7].items.grill.signedOff = "2026-12-07";
    return { version: 1, today: "2026-12-14", trainers: TRAINERS.slice(), settings: Object.assign({}, DEFAULT_SETTINGS), people: people };
  }

  function isValidState(s) {
    if (!s || typeof s !== "object" || !Array.isArray(s.people) || !Array.isArray(s.trainers)) return false;
    var st = s.settings;
    if (!st || typeof st !== "object") return false;
    var keys = ["targetWeeks", "ceilingWeeks", "stallWeeks", "stallRedWeeks", "overloadAt"];
    for (var i = 0; i < keys.length; i++) if (!(typeof st[keys[i]] === "number" && st[keys[i]] > 0)) return false;
    if (st.ceilingWeeks < st.targetWeeks) return false;
    return s.people.every(function (p) {
      if (!p || typeof p.name !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.startDate || "") || !p.items) return false;
      return ITEMS.every(function (it) { var x = p.items[it.key]; return x && typeof x.level === "number" && x.level >= 0 && x.level <= 4; });
    });
  }

  return {
    isValidState: isValidState,
    ITEMS: ITEMS, TRAINERS: TRAINERS, PHRASES: PHRASES, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    parseDate: parseDate, toISO: toISO, addDays: addDays, daysBetween: daysBetween, todayISO: todayISO, fmtDate: fmtDate, fmtWeeks: fmtWeeks,
    item: item, levelName: levelName, statusOf: statusOf, stationPct: stationPct,
    weeksInTraining: weeksInTraining, isFullyTrained: isFullyTrained, overall: overall, overallLabel: overallLabel,
    weeksAtLevel: weeksAtLevel, stall: stall, stallsFor: stallsFor, isStalling: isStalling, isAtRisk: isAtRisk, pace: pace,
    workload: workload, headcount: headcount, avgWeeksToTrained: avgWeeksToTrained, mostStalled: mostStalled,
    weekStart: weekStart, digest: digest, validatePerson: validatePerson, sampleState: sampleState
  };
});
