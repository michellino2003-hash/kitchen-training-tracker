const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

function attachGuards(page) {
  const errors = [];
  const missing = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("response", (res) => {
    if (res.status() === 404) missing.push(res.url());
  });
  return { errors, missing };
}

async function waitForApp(page) {
  await page.goto("/");
  await expect(page.getByTestId("loading")).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator("#hdr-title")).toHaveText("Kitchen Crew Tracker");
}

async function resetRoster(page) {
  const current = await page.request.get("/api/state");
  const data = await current.json();
  const blank = {
    version: 1,
    trainers: [],
    settings: { targetWeeks: 3, ceilingWeeks: 4, stallWeeks: 2, stallRedWeeks: 4, overloadAt: 4 },
    people: [],
  };
  const saved = await page.request.put("/api/state", {
    data: { state: blank, revision: data.revision, action: "Reset roster for testing" },
  });
  expect(saved.ok()).toBeTruthy();
}

async function addTrainer(page, name) {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("New trainer name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("trainers-card")).toContainText(name);
}

async function addTrainee(page, name) {
  await page.locator("#hdr-add").click();
  await page.locator("#f-name").fill(name);
  await page.getByRole("button", { name: "Save trainee" }).click();
  await expect(page.locator("[data-name='" + name + "']")).toBeVisible();
}

test("core roster flows persist and stay clean", async ({ page }, testInfo) => {
  const guards = attachGuards(page);
  const suffix = testInfo.project.name;
  const trainee = "Alex " + suffix;
  const trainer = "Jordan " + suffix;

  await waitForApp(page);
  await resetRoster(page);
  await waitForApp(page);
  await expect(page.getByTestId("get-started")).toContainText("Add your first trainee");

  await addTrainer(page, trainer);
  await addTrainee(page, trainee);

  await page.locator("[data-name='" + trainee + "']").getByRole("button", { name: "Brief" }).click();
  await expect(page.getByTestId("brief-view")).toBeVisible();
  await expect(page.getByTestId("progression-path")).toContainText("W1 Guided");
  await expect(page.getByTestId("handoff-line")).toBeVisible();
  await expect(page.getByTestId("copy-brief-text")).toBeVisible();
  await page.getByTestId("shift-focus").fill("Watch ticket times on Grill. Call every plate to Buns.");
  await page.getByRole("button", { name: "Save shift focus" }).click();
  await expect(page.getByTestId("shift-focus")).toHaveValue("Watch ticket times on Grill. Call every plate to Buns.");
  await page.getByRole("button", { name: "Needed help" }).click();
  await expect(page.getByTestId("handoff-notes")).toContainText("Needed help");

  const personId = await page.getByTestId("brief-view").getAttribute("data-person");
  await page.goto("/?brief=" + personId);
  await expect(page.getByTestId("brief-view")).toBeVisible();
  await expect(page.getByTestId("shift-focus")).toHaveValue("Watch ticket times on Grill. Call every plate to Buns.");

  await page.getByRole("button", { name: "Full profile" }).click();
  await expect(page.getByTestId("progression-path").first()).toBeVisible();
  await page.locator(".crow[data-item='grill']").getByRole("button", { name: "Watch for" }).click();
  await expect(page.getByTestId("station-cues")).toContainText("Watch patty counts on screen");
  await page.locator("[data-item='grill']").getByRole("button", { name: "Level up Grill" }).click();
  await expect(page.locator(".crow[data-item='grill']")).toHaveAttribute("data-status", "Learning");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".crow[data-item='grill']")).toHaveAttribute("data-status", "Not started");
  await page.locator("[data-item='grill']").getByRole("button", { name: "Level up Grill" }).click();

  await page.locator("[data-item='grill']").getByRole("button", { name: /notes/i }).click();
  await page.getByLabel("Struggling-at note for Grill").fill("Needs another coached rush rep");
  await page.locator("[data-item='grill']").getByRole("button", { name: "Save note" }).click();
  await page.locator("#log-note").fill("Great hustle today");
  await page.getByRole("button", { name: "Save note" }).last().click();
  await expect(page.getByTestId("notes-log")).toContainText("Great hustle today");

  await page.getByRole("button", { name: /Assign trainer|Reassign/ }).click();
  await page.getByTestId("assign-sheet").getByRole("button", { name: new RegExp(trainer) }).click();
  await expect(page.getByTestId("trainer-name").first()).toHaveText(trainer);

  await page.reload();
  await expect(page.locator("#hdr-title")).toBeVisible();
  await page.goto("/?brief=" + personId);
  await expect(page.getByTestId("shift-focus")).toHaveValue("Watch ticket times on Grill. Call every plate to Buns.");
  await page.getByRole("button", { name: "Full profile" }).click();
  await expect(page.locator(".crow[data-item='grill']")).toHaveAttribute("data-status", "Learning");
  await expect(page.getByTestId("notes-log")).toContainText("Great hustle today");

  await page.getByRole("button", { name: "Back to team" }).click();
  await page.getByRole("button", { name: /Filter:/ }).click();
  await page.getByTestId("filter-sheet").getByRole("button", { name: /New hires/ }).click();
  await expect(page.locator("[data-name='" + trainee + "']")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();

  await page.getByRole("button", { name: "This week" }).click();
  await expect(page.getByRole("heading", { name: /Milestones/ })).toBeVisible();
  await page.getByRole("button", { name: "Analysis" }).click();
  await expect(page.getByTestId("readiness")).toBeVisible();
  await expect(page.getByTestId("avg-trained")).toBeVisible();

  await page.getByRole("button", { name: "Team" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-backup").click();
  const download = await downloadPromise;
  const dest = path.join(testInfo.outputDir, "backup.json");
  await download.saveAs(dest);
  const backup = JSON.parse(fs.readFileSync(dest, "utf8"));
  expect(backup.state.people.some((p) => p.name === trainee)).toBeTruthy();
  expect(backup.state.people.find((p) => p.name === trainee).shiftFocus).toContain("Watch ticket times");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBeFalsy();

  expect(guards.missing, "404s: " + guards.missing.join(", ")).toEqual([]);
  expect(guards.errors, "console errors: " + guards.errors.join(" | ")).toEqual([]);
});
