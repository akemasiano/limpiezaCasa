"use strict";

(() => {
  const core = typeof module !== "undefined" && module.exports ? require("./core.js") : globalThis.CasaCore;
  const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
    }
    return value;
  }

  function equal(a, b) {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  }

  function normalize(state) {
    const result = core.parseBackup(core.serializeBackup(state)).data;
    result.tasks.sort((a, b) => a.id.localeCompare(b.id));
    result.vacations.sort((a, b) => a.id.localeCompare(b.id));
    result.completions.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.date.localeCompare(b.date));
    return result;
  }

  function validateShared(state) {
    const result = normalize(state);
    if ([...result.tasks.map((task) => task.id), ...result.vacations.map((vacation) => vacation.id),
      ...result.completions.map((entry) => entry.taskId)].some((id) => !uuidPattern.test(id))) {
      throw new Error("Invalid shared record identifier");
    }
    return result;
  }

  function units(state) {
    state = normalize(state);
    const result = new Map();
    // A task and its history are one merge unit: date corrections must stay atomic.
    for (const task of state.tasks) result.set(`task:${task.id}`, { task, completions: [] });
    for (const entry of state.completions) {
      const key = `task:${entry.taskId}`;
      if (!result.has(key)) result.set(key, { task: null, completions: [] });
      result.get(key).completions.push(entry);
    }
    for (const vacation of state.vacations) result.set(`vacation:${vacation.id}`, vacation);
    return result;
  }

  function mergeStates(base, local, remote, choice = null) {
    if (![null, "local", "remote"].includes(choice)) throw new Error("Invalid conflict resolution");
    const before = units(base);
    const ours = units(local);
    const theirs = units(remote);
    const state = { version: 1, tasks: [], vacations: [], completions: [] };
    const conflicts = [];
    for (const key of new Set([...before.keys(), ...ours.keys(), ...theirs.keys()])) {
      const initial = before.get(key);
      const current = ours.get(key);
      const incoming = theirs.get(key);
      const localChanged = !equal(initial, current);
      const remoteChanged = !equal(initial, incoming);
      let selected = localChanged ? current : incoming;
      if (localChanged && remoteChanged && !equal(current, incoming)) {
        conflicts.push({ key, local: current ?? null, remote: incoming ?? null });
        if (choice === "remote") selected = incoming;
      }
      if (selected === undefined) continue;
      if (key.startsWith("task:")) {
        if (selected.task) state.tasks.push(selected.task);
        state.completions.push(...selected.completions);
      } else state.vacations.push(selected);
    }
    return { state: normalize(state), conflicts };
  }

  function pendingCount(base, local) {
    const before = units(base);
    const after = units(local);
    return [...new Set([...before.keys(), ...after.keys()])]
      .filter((key) => !equal(before.get(key), after.get(key))).length;
  }

  function importLocal(shared, local, newId = () => crypto.randomUUID()) {
    shared = validateShared(shared);
    local = normalize(local);
    const identifiers = new Map();
    for (const id of new Set([...local.tasks.map((task) => task.id), ...local.completions.map((entry) => entry.taskId)])) {
      identifiers.set(id, newId());
    }
    return validateShared({
      version: 1,
      tasks: [...shared.tasks, ...local.tasks.map((task) => ({ ...task, id: identifiers.get(task.id) }))],
      vacations: [...shared.vacations, ...local.vacations.map((vacation) => ({ ...vacation, id: newId() }))],
      completions: [...shared.completions, ...local.completions.map((entry) => ({ ...entry, taskId: identifiers.get(entry.taskId) }))],
    });
  }

  function cacheKey(userId, houseId) {
    if (!uuidPattern.test(userId) || !uuidPattern.test(houseId)) throw new Error("Invalid account or household");
    return `casa-shared:${userId}:${houseId}`;
  }

  function failure(code) {
    return Object.assign(new Error(code), { code });
  }

  class SharedStore {
    constructor({ storage, locks, transport, userId, houseId, onChange }) {
      this.storage = storage;
      this.locks = locks;
      this.transport = transport;
      this.userId = userId;
      this.houseId = houseId;
      this.key = cacheKey(userId, houseId);
      this.onChange = onChange;
      this.journal = null;
      this.conflicts = [];
      this.conflictRemote = null;
      this.running = null;
      this.closed = false;
      this.owned = false;
      this.blocked = false;
    }

    get state() { return this.journal?.local ?? null; }
    get prenom() { return this.journal?.prenom ?? null; }
    get pending() { return this.journal ? pendingCount(this.journal.base, this.journal.local) : 0; }

    emit(status, error = null) {
      if (!this.closed) this.onChange({ status, error, state: this.state, pending: this.pending, conflicts: this.conflicts });
    }

    persist(journal) {
      if (this.closed || !this.owned) throw failure("CLOSED");
      this.storage.setItem(this.key, JSON.stringify(journal));
      this.journal = journal;
    }

    async start() {
      if (this.closed) throw failure("CLOSED");
      if (!this.locks) throw failure("LOCKS_UNAVAILABLE");
      await new Promise((resolve, reject) => {
        this.lockTask = this.locks.request(this.key, { ifAvailable: true }, async (lock) => {
          if (this.closed) { reject(failure("CLOSED")); return; }
          if (!lock) { reject(failure("OTHER_WINDOW")); return; }
          this.owned = true;
          resolve();
          await new Promise((release) => { this.release = release; });
        }).catch(reject);
      });
      try {
        const saved = this.storage.getItem(this.key);
        if (saved !== null) {
          const journal = JSON.parse(saved);
          if (journal.version !== 1 || journal.userId !== this.userId || journal.houseId !== this.houseId ||
              !Number.isSafeInteger(journal.revision) || journal.revision < 0 || typeof journal.imported !== "boolean" ||
              (journal.prenom != null && (typeof journal.prenom !== "string" ||
                !journal.prenom.trim() || journal.prenom.length > 254))) {
            throw failure("INVALID_CACHE");
          }
          this.journal = { ...journal, base: validateShared(journal.base), local: validateShared(journal.local) };
        }
        this.emit("loading");
        await this.sync();
      } catch (error) {
        await this.dispose();
        throw error;
      }
    }

    saveLocal(next, imported = this.journal?.imported ?? false) {
      if (!this.journal || !this.owned || this.closed) throw failure("NOT_READY");
      if (this.blocked) throw failure("ACCESS_DENIED");
      if (this.conflicts.length) throw failure("RESOLVE_CONFLICT");
      this.persist({ ...this.journal, local: validateShared(next), imported });
      this.emit("queued");
    }

    sync(choice = null) {
      if (this.closed) return Promise.resolve(false);
      if (!this.owned) {
        this.emit("error", failure("NOT_READY"));
        return Promise.resolve(false);
      }
      if (this.running) return this.running;
      this.running = this.synchronize(choice).catch((error) => {
        if (error.code === "42501" || error.status === 401 || error.status === 403 ||
            ["PGRST301", "PGRST302", "PGRST303"].includes(error.code)) this.blocked = true;
        this.emit(this.blocked ? "denied" : "error", error);
        return false;
      }).finally(() => { this.running = null; });
      return this.running;
    }

    async synchronize(choice) {
      this.emit("syncing");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const remote = await this.transport.read(this.houseId);
        if (this.closed) return false;
        if (!remote || !Number.isSafeInteger(remote.revision) || remote.revision < 0) throw failure("INVALID_REMOTE");
        if (remote.prenom !== null && (typeof remote.prenom !== "string" ||
            !remote.prenom.trim() || remote.prenom.length > 254)) throw failure("INVALID_REMOTE");
        remote.state = validateShared(remote.state);
        this.blocked = false;
        if (!this.journal) {
          this.persist({
            version: 1, userId: this.userId, houseId: this.houseId,
            revision: remote.revision, base: remote.state, local: remote.state, imported: false, prenom: remote.prenom,
          });
        }
        // A resolution only applies to the version actually shown to the user.
        if (choice && !equal(remote, this.conflictRemote)) choice = null;
        const localAtSubmit = this.journal.local;
        const merged = mergeStates(this.journal.base, localAtSubmit, remote.state, choice);
        if (merged.conflicts.length && !choice) {
          this.conflicts = merged.conflicts;
          this.conflictRemote = remote;
          this.emit("conflict");
          return false;
        }
        this.conflicts = [];
        this.conflictRemote = null;
        if (equal(merged.state, remote.state)) {
          this.persist({ ...this.journal, revision: remote.revision, base: remote.state, local: remote.state, prenom: remote.prenom });
          this.emit("synced");
          return true;
        }
        let revision;
        try {
          revision = await this.transport.write(this.houseId, remote.revision, merged.state);
        } catch (error) {
          if (error.code === "40001") { choice = null; continue; }
          throw error;
        }
        if (this.closed) return false;
        if (revision !== remote.revision + 1) throw failure("INVALID_REMOTE");
        // Edits made while the request was in flight remain in the durable journal.
        const rebased = mergeStates(localAtSubmit, this.journal.local, merged.state);
        if (rebased.conflicts.length) {
          this.persist({ ...this.journal, revision, base: localAtSubmit, prenom: remote.prenom });
          this.conflicts = rebased.conflicts;
          this.conflictRemote = { revision, state: merged.state, prenom: remote.prenom };
          this.emit("conflict");
          return false;
        }
        this.persist({ ...this.journal, revision, base: merged.state, local: rebased.state, prenom: remote.prenom });
        choice = null;
        if (!this.pending) {
          this.emit("synced");
          return true;
        }
      }
      throw failure("BUSY_REMOTE");
    }

    async dispose() {
      this.closed = true;
      if (this.running) await this.running;
      this.owned = false;
      this.release?.();
      if (this.lockTask) await this.lockTask;
    }
  }

  const api = { equal, normalize, mergeStates, pendingCount, importLocal, cacheKey, SharedStore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.CasaSharing = Object.freeze(api);
})();
