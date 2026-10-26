"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");
const sharing = require("../sharing.js");

const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const empty = () => ({ version: 1, tasks: [], vacations: [], completions: [] });
const task = (number, name = `Task ${number}`) => ({
  id: id(number), name, room: "Salon", frequency: 1, frequencyUnit: "weeks",
  durationMinutes: 15, lastDone: null, lastSkipped: null,
});
const stateWith = (...tasks) => ({ ...empty(), tasks });
const changeName = (state, number, name) => ({
  ...state, tasks: state.tasks.map((item) => item.id === id(number) ? { ...item, name } : item),
});
const error = (code) => Object.assign(new Error(code), { code });

class Storage {
  constructor() { this.values = new Map(); this.fail = false; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) {
    if (this.fail) throw error("STORAGE_DENIED");
    this.values.set(key, value);
  }
}

class Locks {
  constructor() { this.active = new Set(); }
  async request(key, options, callback) {
    if (this.active.has(key)) return callback(null);
    this.active.add(key);
    try { return await callback({ name: key }); }
    finally { this.active.delete(key); }
  }
}

function server(initial) {
  const remote = {
    state: sharing.normalize(initial), revision: 0, reads: 0, writes: 0, prenom: "Marco",
    readFailure: null, writeFailure: null, afterWrite: null, beforeWrite: null,
  };
  remote.read = async () => {
    remote.reads += 1;
    if (remote.readFailure) throw remote.readFailure;
    return structuredClone({ revision: remote.revision, state: remote.state, prenom: remote.prenom });
  };
  remote.write = async (houseId, revision, next) => {
    remote.writes += 1;
    if (remote.beforeWrite) await remote.beforeWrite();
    if (remote.writeFailure) throw remote.writeFailure;
    if (revision !== remote.revision) throw error("40001");
    remote.state = sharing.normalize(next);
    remote.revision += 1;
    if (remote.afterWrite) await remote.afterWrite();
    return remote.revision;
  };
  return remote;
}

function fixture(t, initial = stateWith(task(1), task(2))) {
  const storage = new Storage();
  const locks = new Locks();
  const remote = server(initial);
  const stores = [];
  const events = [];
  const create = (options = {}) => {
    const store = new sharing.SharedStore({
      storage, locks, transport: remote, userId: id(101), houseId: id(201),
      onChange: (event) => events.push(event), ...options,
    });
    stores.push(store);
    return store;
  };
  t.after(async () => { for (const store of stores) await store.dispose(); });
  return { storage, locks, remote, create, events };
}

test("three-way merge preserves changes to different tasks and absences", () => {
  const base = stateWith(task(1), task(2));
  const local = { ...changeName(base, 1, "Local"), vacations: [{ id: id(3), start: "2026-05-01", end: null }] };
  const remote = changeName(base, 2, "Remote");
  const merged = sharing.mergeStates(base, local, remote);
  assert.equal(merged.conflicts.length, 0);
  assert.deepEqual(merged.state.tasks.map((item) => item.name), ["Local", "Remote"]);
  assert.deepEqual(merged.state.vacations, local.vacations);
  assert.deepEqual(base.tasks.map((item) => item.name), ["Task 1", "Task 2"]);
});

test("overlapping edits and edit/delete races require an explicit per-task choice", () => {
  const base = stateWith(task(1), task(2));
  const local = changeName(base, 1, "Local");
  const remote = { ...base, tasks: [task(2, "Remote unrelated")] };
  const merged = sharing.mergeStates(base, local, remote);
  assert.equal(merged.conflicts.length, 1);
  assert.equal(merged.conflicts[0].remote, null);
  assert.deepEqual(sharing.mergeStates(base, local, remote, "local").state.tasks.map((item) => item.name), ["Local", "Remote unrelated"]);
  assert.deepEqual(sharing.mergeStates(base, local, remote, "remote").state.tasks.map((item) => item.name), ["Remote unrelated"]);
  assert.throws(() => sharing.mergeStates(base, local, remote, "anything"), /Invalid conflict resolution/);
});

test("identical edits do not conflict, and array ordering does not create pending changes", () => {
  const base = stateWith(task(1), task(2));
  const changed = changeName(base, 1, "Same");
  assert.equal(sharing.mergeStates(base, changed, changed).conflicts.length, 0);
  assert.equal(sharing.pendingCount(base, { ...base, tasks: [...base.tasks].reverse() }), 0);
});

test("a manual date correction and a concurrent cleaning keep their full histories together", () => {
  const base = core.completeTask(stateWith(task(1)), id(1), "2026-04-01");
  const local = core.saveTask(base, { ...base.tasks[0], lastDone: "2026-04-02" });
  const remote = core.completeTask(base, id(1), "2026-04-03");
  assert.equal(sharing.mergeStates(base, local, remote).conflicts.length, 1);
  const keepLocal = sharing.mergeStates(base, local, remote, "local").state;
  const keepRemote = sharing.mergeStates(base, local, remote, "remote").state;
  assert.deepEqual(keepLocal.completions.map((entry) => entry.date), ["2026-04-02"]);
  assert.deepEqual(keepRemote.completions.map((entry) => entry.date), ["2026-04-01", "2026-04-03"]);
  assert.equal(keepRemote.tasks[0].lastDone, "2026-04-03");
});

test("deleted tasks retain orphan history, and vacations also detect conflicts", () => {
  const completed = core.completeTask(stateWith(task(1)), id(1), "2026-04-01");
  const base = { ...completed, vacations: [{ id: id(3), start: "2026-05-01", end: null }] };
  const local = { ...base, tasks: [], vacations: [] };
  const remote = { ...base, vacations: [{ ...base.vacations[0], end: "2026-05-10" }] };
  const merged = sharing.mergeStates(base, local, remote);
  assert.equal(merged.state.tasks.length, 0);
  assert.equal(merged.state.completions.length, 1);
  assert.equal(merged.conflicts[0].key, `vacation:${id(3)}`);
});

test("explicit import remaps every ID, preserves old data and never overwrites shared records", () => {
  const shared = stateWith(task(1));
  const local = core.validateState({
    version: 1,
    tasks: [{ id: "old-task", name: "Cuisine", room: "Cuisine", frequency: 30, lastDone: "2026-04-01" }],
    vacations: [{ id: "old-vacation", start: "2026-03-01", end: "2026-03-03" }],
  });
  local.completions.push({ ...local.completions[0], taskId: "deleted-task", date: "2026-03-01" });
  const original = structuredClone(local);
  let next = 10;
  const imported = sharing.importLocal(shared, local, () => id(next++));
  assert.equal(imported.tasks.length, 2);
  assert.deepEqual(imported.tasks[0], task(1));
  const copied = imported.tasks.find((item) => item.name === "Cuisine");
  assert.equal(copied.frequencyUnit, "days");
  assert.equal(copied.durationMinutes, 15);
  assert.equal(imported.completions.find((entry) => entry.date === "2026-04-01").taskId, copied.id);
  assert.notEqual(imported.completions.find((entry) => entry.date === "2026-03-01").taskId, copied.id);
  assert.deepEqual(local, original);
  assert.deepEqual(shared, stateWith(task(1)));
});

test("opening a house reads the server but never imports the device's local data", async (t) => {
  const { storage, remote, create } = fixture(t);
  storage.setItem("casa-state-v1", JSON.stringify(stateWith(task(99))));
  const store = create();
  await store.start();
  assert.equal(remote.writes, 0);
  assert.deepEqual(store.state, remote.state);
  assert.equal(store.pending, 0);
  assert.equal(JSON.parse(storage.getItem("casa-state-v1")).tasks[0].id, id(99));
});

test("two users merge disjoint simultaneous writes after a revision race", async (t) => {
  const { remote, create } = fixture(t);
  const first = create();
  const second = create({ userId: id(102) });
  await first.start();
  await second.start();
  first.saveLocal(changeName(first.state, 1, "First"));
  second.saveLocal(changeName(second.state, 2, "Second"));
  await Promise.all([first.sync(), second.sync()]);
  assert.deepEqual(remote.state.tasks.map((item) => item.name), ["First", "Second"]);
  assert.equal(remote.revision, 2);
  assert.equal(second.pending, 0);
  await first.sync();
  assert.deepEqual(first.state, second.state);
  assert.notEqual(first.key, second.key);
});

test("shared completion authors survive offline persistence, synchronization and another user's edits", async (t) => {
  const { remote, create } = fixture(t);
  const first = create();
  await first.start();
  assert.equal(first.prenom, "Marco");
  first.saveLocal(core.completeTask(first.state, id(1), "2026-10-24", first.prenom));
  remote.readFailure = error("OFFLINE");
  assert.equal(await first.sync(), false);
  await first.dispose();
  const reopened = create();
  await reopened.start();
  assert.equal(reopened.prenom, "Marco");
  assert.equal(reopened.state.completions[0].completedBy, "Marco");
  remote.readFailure = null;
  assert.equal(await reopened.sync(), true);
  const second = create({
    userId: id(102),
    transport: { read: async () => ({ ...await remote.read(), prenom: "Ana" }), write: remote.write },
  });
  await second.start();
  assert.equal(second.prenom, "Ana");
  second.saveLocal(core.completeTask(second.state, id(2), "2026-10-24", second.prenom));
  assert.equal(await second.sync(), true);
  assert.equal(await reopened.sync(), true);
  assert.deepEqual(reopened.state.completions.map((entry) => entry.completedBy), ["Marco", "Ana"]);
  assert.deepEqual(reopened.state, second.state);
  const imported = sharing.importLocal(empty(), reopened.state, (() => {
    let next = 10;
    return () => id(next++);
  })());
  assert.deepEqual(imported.completions.map((entry) => entry.completedBy), ["Marco", "Ana"]);
});

test("refreshing a profile changes future authors without changing existing completions", async (t) => {
  const { remote, create } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(core.completeTask(store.state, id(1), "2026-10-24", store.prenom));
  await store.sync();
  remote.prenom = "Marc";
  await store.sync();
  assert.equal(store.prenom, "Marc");
  assert.equal(store.state.completions[0].completedBy, "Marco");
  store.saveLocal(core.completeTask(store.state, id(1), "2026-10-25", store.prenom));
  await store.sync();
  assert.deepEqual(remote.state.completions.map((entry) => entry.completedBy), ["Marco", "Marc"]);
  remote.prenom = null;
  await store.sync();
  assert.equal(store.prenom, null);
});

test("invalid remote profiles and malformed cached profiles are explicitly rejected", async (t) => {
  const { remote, create, storage, events } = fixture(t);
  const store = create();
  for (const prenom of [undefined, "", " ", 42, {}, "a".repeat(255)]) {
    remote.prenom = prenom;
    if (!store.owned) await store.start();
    else assert.equal(await store.sync(), false);
    assert.equal(events.at(-1).error.code, "INVALID_REMOTE");
    assert.equal(storage.getItem(store.key), null);
  }
  await store.dispose();
  remote.prenom = "Marco";
  const invalid = create();
  const journal = JSON.stringify({
    version: 1, userId: id(101), houseId: id(201), revision: 0,
    base: empty(), local: empty(), imported: false, prenom: 42,
  });
  storage.setItem(invalid.key, journal);
  await assert.rejects(invalid.start(), { code: "INVALID_CACHE" });
  assert.equal(storage.getItem(invalid.key), journal);
});

test("offline edits survive closing, restart and reconnection", async (t) => {
  const { remote, create, storage } = fixture(t);
  const first = create();
  await first.start();
  first.saveLocal(changeName(first.state, 1, "Offline"));
  const durable = storage.getItem(first.key);
  remote.readFailure = error("OFFLINE");
  assert.equal(await first.sync(), false);
  assert.equal(storage.getItem(first.key), durable);
  await first.dispose();
  const reopened = create();
  await reopened.start();
  assert.equal(reopened.state.tasks[0].name, "Offline");
  assert.equal(reopened.pending, 1);
  remote.readFailure = null;
  await reopened.sync();
  assert.equal(remote.state.tasks[0].name, "Offline");
  assert.equal(reopened.pending, 0);
});

test("a lost successful response is acknowledged without a duplicate write or completion", async (t) => {
  const { remote, create } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(core.completeTask(store.state, id(1), "2026-04-01"));
  remote.afterWrite = () => { throw error("LOST_RESPONSE"); };
  assert.equal(await store.sync(), false);
  assert.equal(store.pending, 1);
  assert.equal(remote.revision, 1);
  remote.afterWrite = null;
  assert.equal(await store.sync(), true);
  assert.equal(remote.writes, 1);
  assert.equal(store.pending, 0);
  assert.equal(remote.state.completions.length, 1);
});

test("edits made during a write remain queued and are subsequently synchronized", async (t) => {
  const { remote, create } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(changeName(store.state, 1, "Submitted"));
  remote.beforeWrite = () => {
    remote.beforeWrite = null;
    store.saveLocal(changeName(store.state, 1, "Later edit"));
  };
  assert.equal(await store.sync(), true);
  assert.equal(remote.state.tasks[0].name, "Later edit");
  assert.equal(remote.revision, 2);
  assert.equal(store.pending, 0);
});

test("a stale edit made during a remote merge is retained as a conflict, not silently rebased", async (t) => {
  const { remote, create } = fixture(t);
  const store = create();
  await store.start();
  remote.state = changeName(remote.state, 2, "Remote B");
  remote.revision += 1;
  store.saveLocal(changeName(store.state, 1, "Local A"));
  remote.beforeWrite = () => {
    remote.beforeWrite = null;
    store.saveLocal(changeName(store.state, 2, "Stale local B"));
  };
  assert.equal(await store.sync(), false);
  assert.equal(store.conflicts.length, 1);
  assert.equal(store.state.tasks[1].name, "Stale local B");
  assert.equal(remote.state.tasks[1].name, "Remote B");
  assert.equal(await store.sync("remote"), true);
  assert.deepEqual(store.state.tasks.map((item) => item.name), ["Local A", "Remote B"]);
});

test("conflict resolution keeps non-conflicting changes and requires review again if the server changed", async (t) => {
  const { remote, create } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(changeName(changeName(store.state, 1, "Local"), 2, "Unrelated"));
  remote.state = changeName(remote.state, 1, "Remote");
  remote.revision += 1;
  assert.equal(await store.sync(), false);
  assert.equal(store.conflicts.length, 1);
  assert.throws(() => store.saveLocal(store.state), { code: "RESOLVE_CONFLICT" });
  remote.state = changeName(remote.state, 1, "New remote");
  remote.revision += 1;
  assert.equal(await store.sync("local"), false);
  assert.equal(remote.state.tasks[0].name, "New remote");
  assert.equal(await store.sync("remote"), true);
  assert.deepEqual(remote.state.tasks.map((item) => item.name), ["New remote", "Unrelated"]);
  assert.equal(store.pending, 0);
});

test("revoked access blocks edits without deleting pending data and can recover after reauthorization", async (t) => {
  const { remote, create, storage, events } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(changeName(store.state, 1, "Pending"));
  const saved = storage.getItem(store.key);
  remote.readFailure = error("42501");
  assert.equal(await store.sync(), false);
  assert.equal(events.at(-1).status, "denied");
  assert.equal(storage.getItem(store.key), saved);
  assert.throws(() => store.saveLocal(store.state), { code: "ACCESS_DENIED" });
  remote.readFailure = null;
  assert.equal(await store.sync(), true);
  assert.equal(store.blocked, false);
});

test("failed local writes retain previous state and never produce a queued success", async (t) => {
  const { storage, create, remote, events } = fixture(t);
  const store = create();
  await store.start();
  const previous = store.state;
  storage.fail = true;
  assert.throws(() => store.saveLocal(changeName(store.state, 1, "Not saved")), { code: "STORAGE_DENIED" });
  assert.equal(store.state, previous);
  assert.equal(remote.writes, 0);
  assert.equal(events.at(-1).status, "synced");
});

test("failed acknowledgment persistence retains the pending journal for safe retry", async (t) => {
  const { storage, create, remote } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(changeName(store.state, 1, "Saved remotely"));
  remote.afterWrite = () => { storage.fail = true; };
  assert.equal(await store.sync(), false);
  assert.equal(store.pending, 1);
  assert.equal(remote.revision, 1);
  storage.fail = false;
  remote.afterWrite = null;
  assert.equal(await store.sync(), true);
  assert.equal(remote.writes, 1);
});

test("malformed and foreign-account journals are never replaced or uploaded", async (t) => {
  const { storage, create, remote } = fixture(t);
  const first = create();
  storage.setItem(first.key, "{damaged");
  await assert.rejects(first.start(), SyntaxError);
  assert.equal(storage.getItem(first.key), "{damaged");
  assert.equal(remote.reads, 0);
  const second = create();
  storage.setItem(second.key, JSON.stringify({
    version: 1, userId: id(999), houseId: id(201), revision: 0,
    base: empty(), local: empty(), imported: false,
  }));
  await assert.rejects(second.start(), { code: "INVALID_CACHE" });
  assert.equal(remote.writes, 0);
});

test("server state must have UUIDs and a valid revision before a cache can be created", async (t) => {
  const { remote, create, storage } = fixture(t);
  remote.state.tasks[0].id = "not-a-uuid";
  const store = create();
  await store.start();
  assert.equal(store.state, null);
  assert.equal(storage.getItem(store.key), null);
  assert.equal(remote.writes, 0);
  remote.state = empty();
  remote.revision = -1;
  assert.equal(await store.sync(), false);
  assert.equal(store.state, null);
});

test("one account/house can own only one browser-window journal at a time", async (t) => {
  const { create, remote } = fixture(t);
  const first = create();
  await first.start();
  const second = create();
  await assert.rejects(second.start(), { code: "OTHER_WINDOW" });
  assert.equal(remote.reads, 1);
  assert.throws(() => second.saveLocal(empty()), { code: "NOT_READY" });
  await first.dispose();
  const replacement = create();
  await replacement.start();
  assert.equal(replacement.pending, 0);
});

test("unsupported locks explicitly prevent shared writes", async (t) => {
  const { create, remote } = fixture(t);
  const store = create({ locks: null });
  await assert.rejects(store.start(), { code: "LOCKS_UNAVAILABLE" });
  assert.equal(remote.reads, 0);
  assert.equal(await store.sync(), false);
});

test("disposing during a request prevents late reads from writing or publishing another account's state", async (t) => {
  const { create, remote, storage, events } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(changeName(store.state, 1, "Pending logout"));
  const durable = storage.getItem(store.key);
  let release;
  remote.read = () => new Promise((resolve) => { release = () => resolve({ revision: 0, state: remote.state }); });
  const syncing = store.sync();
  const count = events.length;
  const closed = store.dispose();
  release();
  await Promise.all([syncing, closed]);
  assert.equal(remote.writes, 0);
  assert.equal(events.length, count);
  assert.equal(storage.getItem(store.key), durable);
});

test("disposing before lock acquisition does not leave a lock hanging", async (t) => {
  const { create } = fixture(t);
  let acquire;
  const store = create({ locks: { request: (key, options, callback) => new Promise((resolve) => {
    acquire = () => resolve(callback({ name: key }));
  }) } });
  const starting = store.start();
  const rejected = assert.rejects(starting, { code: "CLOSED" });
  const closed = store.dispose();
  acquire();
  await Promise.all([rejected, closed]);
  assert.equal(store.owned, false);
});

test("an import marker is durable and isolated by account and household", async (t) => {
  const { create, storage } = fixture(t);
  const store = create();
  await store.start();
  store.saveLocal(sharing.importLocal(store.state, stateWith(task(99))), true);
  assert.equal(JSON.parse(storage.getItem(store.key)).imported, true);
  const otherHouse = create({ houseId: id(202) });
  await otherHouse.start();
  assert.equal(otherHouse.journal.imported, false);
  assert.notEqual(otherHouse.key, store.key);
});
