"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

const task = (overrides = {}) => ({
  id: "t1", name: "Aspirateur", room: "Salon", frequency: 1, frequencyUnit: "weeks",
  durationMinutes: 20, lastDone: null, lastSkipped: null, ...overrides,
});
const state = (tasks = [task()]) => ({ version: 1, tasks, vacations: [], completions: [] });

test("legacy data recovers only the known last completion, without inventing skipped or older dates", () => {
  const { frequencyUnit, durationMinutes, lastSkipped, ...legacyTask } = task({ lastDone: "2026-10-01", frequency: 7 });
  const legacy = {
    version: 1,
    tasks: [legacyTask, task({ id: "t2", lastSkipped: "2026-10-10" })],
    vacations: [],
  };
  const before = JSON.stringify(legacy);
  const migrated = core.validateState(legacy);
  assert.deepEqual(migrated.completions, [{
    taskId: "t1", date: "2026-10-01", name: "Aspirateur", room: "Salon",
    frequency: 7, frequencyUnit: "days", durationMinutes: 15,
  }]);
  assert.deepEqual(core.validateState(migrated), migrated);
  assert.equal(JSON.stringify(legacy), before);
});

test("successive completions retain snapshots, update counters and do not duplicate a date", () => {
  const original = state([task({ lastSkipped: "2026-10-01" })]);
  const before = JSON.stringify(original);
  const first = core.completeTask(original, "t1", "2026-10-02");
  assert.equal(first.tasks[0].lastDone, "2026-10-02");
  assert.equal(first.tasks[0].lastSkipped, null);
  const edited = core.saveTask(first, { ...first.tasks[0], name: "Nouvel aspirateur", room: "Chambre", durationMinutes: 45, frequency: 2 });
  assert.deepEqual(edited.completions, first.completions);
  const duplicate = core.completeTask(edited, "t1", "2026-10-02");
  assert.deepEqual(duplicate.completions, first.completions);
  const second = core.completeTask(edited, "t1", "2026-10-16");
  assert.equal(second.completions.length, 2);
  assert.equal(second.completions[0].name, "Aspirateur");
  assert.equal(second.completions[0].durationMinutes, 20);
  assert.equal(second.completions[1].name, "Nouvel aspirateur");
  assert.equal(second.completions[1].room, "Chambre");
  assert.equal(second.completions[1].frequency, 2);
  assert.equal(second.completions[1].durationMinutes, 45);
  assert.equal(core.taskStatus(second.tasks[0], "2026-10-16", []).remaining, 14);
  assert.equal(JSON.stringify(original), before);
});

test("deleting a task keeps all its completions, including in backups", () => {
  const completed = core.completeTask(state(), "t1", "2026-10-24");
  const deleted = core.validateState({ ...completed, tasks: [] });
  assert.equal(deleted.completions.length, 1);
  const restored = core.parseBackup(core.serializeBackup(deleted)).data;
  assert.deepEqual(restored, deleted);
  assert.equal(restored.completions[0].name, "Aspirateur");
  restored.completions[0].name = "Changed";
  assert.equal(deleted.completions[0].name, "Aspirateur");
});

test("completion authors use the manually configured first name without changing its spelling", () => {
  for (const [prenom, name] of [
    ["Marco", "Marco"],
    ["  Ana  ", "Ana"],
    ["marco", "marco"],
    ["MARCO", "MARCO"],
    ["Jean-Pierre", "Jean-Pierre"],
    ["Élodie", "Élodie"],
  ]) {
    const completed = core.completeTask(state(), "t1", "2026-10-24", prenom);
    assert.equal(completed.completions[0].completedBy, name);
    assert.ok(!core.serializeBackup(completed).includes("@"));
  }
  for (const prenom of [null, undefined]) {
    assert.equal(core.completeTask(state(), "t1", "2026-10-24", prenom).completions[0].completedBy, undefined);
  }
  for (const prenom of ["", " ", 42, {}, "a".repeat(255)]) {
    assert.throws(() => core.completeTask(state(), "t1", "2026-10-24", prenom), /Personne ayant réalisé la tâche invalide/);
  }
});

test("completion authors survive duplicates, date corrections, deletion and backup restoration", () => {
  const original = state();
  const first = core.completeTask(original, "t1", "2026-10-01", "Marco");
  const duplicate = core.completeTask(first, "t1", "2026-10-01", "Ana");
  assert.deepEqual(duplicate.completions, first.completions);
  const second = core.completeTask(first, "t1", "2026-10-08", "Ana");
  const corrected = core.saveTask(second, { ...second.tasks[0], lastDone: "2026-10-09" });
  assert.deepEqual(corrected.completions.map(({ date, completedBy }) => [date, completedBy]), [
    ["2026-10-01", "Marco"], ["2026-10-09", "Ana"],
  ]);
  const deleted = { ...corrected, tasks: [] };
  assert.deepEqual(core.parseBackup(core.serializeBackup(deleted)).data, deleted);
  assert.deepEqual(original.completions, []);
  for (const completedBy of ["", " ", 42, {}, "a".repeat(255)]) {
    const invalid = { ...first, completions: [{ ...first.completions[0], completedBy }] };
    assert.throws(() => core.validateState(invalid));
    assert.throws(() => core.serializeBackup(invalid));
  }
});

test("manual last-date corrections affect only that occurrence and clearing removes it", () => {
  let current = core.completeTask(state(), "t1", "2026-10-01");
  current = core.completeTask(current, "t1", "2026-10-08");
  const corrected = core.saveTask(current, { ...current.tasks[0], name: "Nouveau nom", durationMinutes: 40, lastDone: "2026-10-09" });
  assert.deepEqual(corrected.completions.map((entry) => entry.date), ["2026-10-01", "2026-10-09"]);
  assert.deepEqual(current.completions.map((entry) => entry.date), ["2026-10-01", "2026-10-08"]);
  assert.equal(corrected.completions[1].name, "Aspirateur");
  assert.equal(corrected.completions[1].durationMinutes, 20);
  const cleared = core.saveTask(corrected, { ...corrected.tasks[0], lastDone: null });
  assert.deepEqual(cleared.completions.map((entry) => entry.date), ["2026-10-01"]);
  const overlap = core.saveTask(current, { ...current.tasks[0], lastDone: "2026-10-01" });
  assert.deepEqual(overlap.completions.map((entry) => entry.date), ["2026-10-01"]);
  const created = core.saveTask(state([]), task({ lastDone: "2026-09-30" }));
  assert.deepEqual(created.completions.map((entry) => entry.date), ["2026-09-30"]);
});

test("skipping is not a completion, and invalid completion actions fail without changing data", () => {
  const skipped = state([task({ lastSkipped: "2026-10-24" })]);
  assert.deepEqual(core.validateState(skipped).completions, []);
  const before = JSON.stringify(skipped);
  assert.throws(() => core.completeTask(skipped, "missing", "2026-10-24"), /introuvable/);
  assert.throws(() => core.completeTask(skipped, "t1", "2026-02-30"), /Date invalide/);
  const away = { ...skipped, vacations: [{ id: "v1", start: "2026-10-01", end: null }] };
  assert.throws(() => core.completeTask(away, "t1", "2026-10-24"), /pause/);
  assert.throws(() => core.saveTask(skipped, task({ durationMinutes: 0 })));
  assert.equal(JSON.stringify(skipped), before);
});

test("history validates full snapshots and rejects duplicate or damaged entries", () => {
  const valid = core.completeTask(state(), "t1", "2026-10-24");
  const entry = valid.completions[0];
  for (const completions of [
    null, {}, "history", [null], [{}], [entry, entry],
    [{ ...entry, taskId: "" }], [{ ...entry, taskId: 42 }],
    [{ ...entry, date: "2026-02-30" }], [{ ...entry, date: null }],
    [{ ...entry, name: "" }], [{ ...entry, room: "" }],
    [{ ...entry, frequency: 0 }], [{ ...entry, frequencyUnit: "years" }],
    [{ ...entry, frequencyUnit: undefined }],
    [{ ...entry, durationMinutes: undefined }], [{ ...entry, durationMinutes: null }],
    [{ ...entry, durationMinutes: 1441 }],
  ]) {
    const invalid = { ...valid, completions };
    assert.throws(() => core.validateState(invalid));
    assert.throws(() => core.serializeBackup(invalid));
  }
  const otherTask = { ...entry, taskId: "deleted-task" };
  assert.equal(core.validateState({ ...valid, completions: [entry, otherTask] }).completions.length, 2);
});

test("v4 backups preserve history and strip unknown snapshot fields; v1-v3 migrate known dates", () => {
  const completed = core.completeTask(state(), "t1", "2026-10-24");
  const backup = JSON.parse(core.serializeBackup(completed));
  assert.equal(backup.version, 4);
  backup.data.completions[0].unknown = "ignored";
  assert.deepEqual(core.parseBackup(JSON.stringify(backup)).data, completed);
  delete backup.data.completions;
  assert.throws(() => core.parseBackup(JSON.stringify(backup)));
  for (const version of [1, 2, 3]) {
    const legacy = {
      format: "casa-backup", version, exportedAt: "2026-10-24T08:00:00Z",
      data: { version: 1, tasks: [task({ lastDone: "2026-10-01" })], vacations: [] },
    };
    const restored = core.parseBackup(JSON.stringify(legacy)).data;
    assert.equal(restored.completions.length, 1);
    assert.equal(restored.completions[0].date, "2026-10-01");
  }
});

test("monthly calendars include the full month and complete Monday-to-Sunday rows", () => {
  for (const [date, length, first, last] of [
    ["2021-02-15", 28, "2021-02-01", "2021-02-28"],
    ["2024-02-29", 35, "2024-01-29", "2024-03-03"],
    ["2026-03-31", 42, "2026-02-23", "2026-04-05"],
    ["2026-10-24", 35, "2026-09-28", "2026-11-01"],
    ["2026-12-31", 35, "2026-11-30", "2027-01-03"],
  ]) {
    const days = core.calendarDays(date, "month");
    assert.equal(days.length, length);
    assert.equal(days[0], first);
    assert.equal(days.at(-1), last);
    assert.equal(new Set(days).size, length);
    assert.ok(days.includes(date));
    assert.equal(new Date(`${first}T12:00:00Z`).getUTCDay(), 1);
    assert.equal(new Date(`${last}T12:00:00Z`).getUTCDay(), 0);
  }
});

test("weekly calendars cross months, leap days, years and DST using calendar dates", () => {
  for (const [date, first, last] of [
    ["2026-10-25", "2026-10-19", "2026-10-25"],
    ["2026-03-29", "2026-03-23", "2026-03-29"],
    ["2027-01-01", "2026-12-28", "2027-01-03"],
    ["2024-02-29", "2024-02-26", "2024-03-03"],
  ]) {
    const days = core.calendarDays(date, "week");
    assert.equal(days.length, 7);
    assert.equal(days[0], first);
    assert.equal(days.at(-1), last);
    assert.ok(days.includes(date));
    for (let index = 1; index < days.length; index++) {
      assert.equal(core.dayNumber(days[index]) - core.dayNumber(days[index - 1]), 1);
    }
  }
});

test("calendar navigation preserves weekdays and clamps month ends without skipping months", () => {
  assert.equal(core.moveCalendar("2026-01-31", "month", 1), "2026-02-28");
  assert.equal(core.moveCalendar("2024-01-31", "month", 1), "2024-02-29");
  assert.equal(core.moveCalendar("2026-03-31", "month", -1), "2026-02-28");
  assert.equal(core.moveCalendar("2026-12-31", "month", 1), "2027-01-31");
  assert.equal(core.moveCalendar("2026-03-29", "week", 1), "2026-04-05");
  assert.equal(core.moveCalendar("2026-10-25", "week", -1), "2026-10-18");
  assert.equal(core.addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(core.addDays("2026-03-01", -1), "2026-02-28");
  assert.throws(() => core.calendarDays("2026-02-30", "month"));
  assert.throws(() => core.calendarDays("2026-10-24", "year"));
  assert.throws(() => core.moveCalendar("2026-10-24", "month", 0));
  assert.throws(() => core.moveCalendar("2026-10-24", "year", 1));
  assert.throws(() => core.addDays("2026-10-24", 1.5));
});
