const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const K = require("../lib/logic.js");

function person(overrides) {
  const items = {};
  K.ITEMS.forEach((it) => {
    items[it.key] = { level: 0, levelSince: null, signedOff: null, note: "", trainer: "" };
  });
  return Object.assign({
    id: "p1",
    name: "Alex Rivera",
    role: "New hire",
    startDate: "2026-12-01",
    trainer: "",
    startItem: "dishes",
    items,
    history: [],
    notes: [],
  }, overrides || {});
}

describe("stations and defaults", () => {
  it("has exactly the six kitchen stations", () => {
    assert.deepEqual(K.ITEMS.map((it) => it.name), [
      "Dishes", "Buns", "Fryer", "Grill", "Front close", "Closing procedures",
    ]);
  });

  it("starts with a blank roster and 3-week / 4-week defaults", () => {
    const s = K.blankState();
    assert.equal(s.people.length, 0);
    assert.equal(s.trainers.length, 0);
    assert.equal(s.settings.targetWeeks, 3);
    assert.equal(s.settings.ceilingWeeks, 4);
    assert.equal(K.isValidState(s), true);
  });

  it("rejects a hard cap above 4 weeks", () => {
    const s = K.blankState();
    s.settings.ceilingWeeks = 5;
    assert.equal(K.isValidState(s), false);
  });
});

describe("overall timing", () => {
  it("marks under 3 weeks as on track", () => {
    const p = person({ startDate: "2026-12-10" });
    const o = K.overall(p, "2026-12-23", K.DEFAULT_SETTINGS);
    assert.equal(o.key, "track");
    assert.equal(o.label, "On track");
  });

  it("marks 3 to under 4 weeks as past the 3-week target", () => {
    const p = person({ startDate: "2026-12-01" });
    const o = K.overall(p, "2026-12-23", K.DEFAULT_SETTINGS);
    assert.equal(o.key, "past");
    assert.equal(o.label, "Past 3-wk target");
  });

  it("marks 4 or more weeks as the hard cap", () => {
    const p = person({ startDate: "2026-11-20" });
    const o = K.overall(p, "2026-12-23", K.DEFAULT_SETTINGS);
    assert.equal(o.key, "limit");
    assert.equal(o.label, "At 4-wk cap");
  });
});

describe("assisted-to-solo progression", () => {
  it("maps training weeks onto the four-week path", () => {
    const p = person({ startDate: "2026-12-20" });
    assert.equal(K.trainingWeek(p, "2026-12-20"), 1);
    assert.equal(K.progressionPhase(p, "2026-12-20").short, "W1 Guided");
    assert.equal(K.progressionPhase(p, "2026-12-28").short, "W2 Leads");
    assert.equal(K.progressionPhase(p, "2027-01-04").short, "W3 Solo target");
    assert.equal(K.progressionPhase(p, "2027-01-04").detail, "Solo through a rush with minimal help.");
    assert.equal(K.progressionPhase(p, "2027-01-12").short, "W4 Intervention");
  });

  it("treats level 3 as solo and flags stations past the solo target", () => {
    const p = person({ startDate: "2026-12-01" });
    p.items.grill.level = 3;
    p.items.dishes.level = 1;
    assert.equal(K.stationSoloPace(p, "grill", "2026-12-10").label, "Solo");
    assert.equal(K.stationSoloPace(p, "dishes", "2026-12-23").label, "Past solo target");
    assert.equal(K.soloCount(p), 1);
  });
});

describe("stalls, workload, and cues", () => {
  it("flags stalling after 2 weeks and 4 weeks", () => {
    const p = person({ startDate: "2026-11-01" });
    p.items.fryer = { level: 2, levelSince: "2026-12-08", signedOff: null, note: "", trainer: "" };
    assert.equal(K.stall(p, "fryer", "2026-12-23").tone, "amber");
    p.items.fryer.levelSince = "2026-11-20";
    assert.equal(K.stall(p, "fryer", "2026-12-23").tone, "red");
  });

  it("marks a trainer overloaded at 4 trainees", () => {
    const state = K.blankState();
    state.trainers = ["Jordan"];
    for (let i = 0; i < 4; i++) {
      const p = person({ id: "p" + i, name: "Trainee " + i, trainer: "Jordan" });
      state.people.push(p);
    }
    const w = K.workload(state);
    assert.equal(w.list[0].count, 4);
    assert.equal(w.list[0].overloaded, true);
  });

  it("includes three watch-for cues for every station", () => {
    K.ITEMS.forEach((it) => {
      const cues = K.stationCues(it.key);
      assert.equal(cues.cues.length, 3);
    });
    assert.deepEqual(K.stationCues("buns").cues, ["One order at a time", "Accuracy first", "Restock early"]);
    assert.deepEqual(K.stationCues("grill").cues, ["Watch patty counts on screen", "Stay ahead before rush hits", "Clean flip/reset rhythm"]);
  });

  it("builds a handoff line and week-4 intervention gap", () => {
    const p = person({ startDate: "2026-11-20", trainer: "Jordan Lee", shiftFocus: "Call every plate to Buns" });
    p.notes = [{ date: "2026-12-22", trainer: "Jordan Lee", by: "Jordan Lee", item: "grill", text: "Needed help" }];
    const handoff = K.lastHandoff(p);
    assert.equal(handoff.trainer, "Jordan Lee");
    assert.equal(handoff.next, "Call every plate to Buns");
    assert.equal(K.needsIntervention(p, "2026-12-23"), true);
    assert.match(K.interventionGap(p), /not signed off/);
    assert.match(K.briefText(p, "2026-12-23"), /Pre-rush brief/);
  });
});
