"use strict";

(() => {
  const DAY = 86400000;
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const DEFAULT_DURATION_MINUTES = 15;
  const FREQUENCY_LIMITS = Object.freeze({ days: 3650, weeks: 521, months: 120 });

  function dayNumber(date) {
    if (typeof date !== "string" || !DATE_PATTERN.test(date)) throw new Error("Date invalide.");
    const value = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== date) {
      throw new Error("Date invalide.");
    }
    return value / DAY;
  }

  function today(now = new Date()) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function isAway(vacation, date) {
    return vacation.start <= date && (vacation.end === null || date < vacation.end);
  }

  function elapsedDays(from, to, vacations) {
    const start = dayNumber(from);
    const end = dayNumber(to);
    if (end <= start) return 0;
    const intervals = vacations.map((vacation) => [
      Math.max(start, dayNumber(vacation.start)),
      Math.min(end, vacation.end === null ? end : dayNumber(vacation.end)),
    ]).filter(([left, right]) => right > left).sort((a, b) => a[0] - b[0]);
    let paused = 0;
    let coveredUntil = start;
    for (const [left, right] of intervals) {
      paused += Math.max(0, right - Math.max(left, coveredUntil));
      coveredUntil = Math.max(coveredUntil, right);
    }
    return end - start - paused;
  }

  function taskReference(task) {
    return task.lastSkipped && (task.lastDone === null || task.lastSkipped > task.lastDone)
      ? task.lastSkipped : task.lastDone;
  }

  function intervalDays(task, date) {
    const unit = task.frequencyUnit === undefined ? "days" : task.frequencyUnit;
    if (unit === "days") return task.frequency;
    if (unit === "weeks") return task.frequency * 7;
    if (unit !== "months") throw new Error("Unité de fréquence invalide.");
    const reference = taskReference(task) ?? date;
    const start = new Date(dayNumber(reference) * DAY);
    const target = new Date(start);
    target.setUTCDate(1);
    target.setUTCMonth(target.getUTCMonth() + task.frequency);
    const monthEnd = new Date(target);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    target.setUTCDate(Math.min(task.monthDay ?? start.getUTCDate(), monthEnd.getUTCDate()));
    return (target - start) / DAY;
  }

  function taskStatus(task, date, vacations) {
    const reference = taskReference(task);
    const elapsed = reference === null ? null : elapsedDays(reference, date, vacations);
    const interval = intervalDays(task, date);
    return { elapsed, due: elapsed === null || elapsed >= interval, remaining: elapsed === null ? 0 : Math.max(0, interval - elapsed) };
  }

  function dailyMinutes(tasks, date, vacations) {
    if (vacations.some((vacation) => isAway(vacation, date))) return 0;
    return tasks.filter((task) => taskStatus(task, date, vacations).due)
      .reduce((total, task) => total + (task.durationMinutes ?? DEFAULT_DURATION_MINUTES), 0);
  }

  function validText(value, max) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= max;
  }

  function validateTaskDetails(task) {
    const unit = task.frequencyUnit === undefined ? "days" : task.frequencyUnit;
    if (!validText(task.name, 100) || !validText(task.room, 60) ||
        typeof unit !== "string" || !Object.hasOwn(FREQUENCY_LIMITS, unit) ||
        !Number.isInteger(task.frequency) || task.frequency < 1 || task.frequency > FREQUENCY_LIMITS[unit]) {
      throw new Error("Tâche invalide.");
    }
    if (task.monthDay !== undefined && task.monthDay !== null &&
        (unit !== "months" || !Number.isInteger(task.monthDay) || task.monthDay < 1 || task.monthDay > 31)) {
      throw new Error("Jour du mois invalide.");
    }
    if (task.durationMinutes !== undefined &&
        (!Number.isInteger(task.durationMinutes) || task.durationMinutes < 1 || task.durationMinutes > 1440)) {
      throw new Error("La durée estimée doit être un nombre entier de minutes entre 1 et 1440.");
    }
  }

  function completionSnapshot(task, date, completedBy = null) {
    return {
      taskId: task.id, date, name: task.name, room: task.room,
      frequency: task.frequency, frequencyUnit: task.frequencyUnit ?? "days",
      durationMinutes: task.durationMinutes ?? DEFAULT_DURATION_MINUTES,
      ...(task.monthDay == null ? {} : { monthDay: task.monthDay }),
      ...(completedBy === null ? {} : { completedBy }),
    };
  }

  function validateState(state) {
    if (!state || state.version !== 1 || !Array.isArray(state.tasks) || !Array.isArray(state.vacations)) {
      throw new Error("Format de sauvegarde non reconnu.");
    }
    const ids = new Set();
    for (const item of [...state.tasks, ...state.vacations]) {
      if (!item || !validText(item.id, 100) || ids.has(item.id)) throw new Error("Identifiant invalide ou dupliqué.");
      ids.add(item.id);
    }
    for (const task of state.tasks) {
      validateTaskDetails(task);
      if (task.lastDone !== null) dayNumber(task.lastDone);
      if (task.lastSkipped !== undefined && task.lastSkipped !== null) dayNumber(task.lastSkipped);
    }
    for (const vacation of state.vacations) {
      dayNumber(vacation.start);
      if (vacation.end !== null) {
        dayNumber(vacation.end);
        if (vacation.end <= vacation.start) throw new Error("Le retour doit suivre le départ.");
      }
    }
    const completions = state.completions === undefined
      ? state.tasks.filter((task) => task.lastDone !== null).map((task) => completionSnapshot(task, task.lastDone))
      : state.completions;
    if (!Array.isArray(completions)) throw new Error("Historique invalide.");
    const recorded = new Set();
    for (const completion of completions) {
      if (!completion || !validText(completion.taskId, 100) ||
          completion.frequencyUnit === undefined || completion.durationMinutes === undefined) {
        throw new Error("Réalisation invalide.");
      }
      validateTaskDetails(completion);
      if (completion.completedBy !== undefined && completion.completedBy !== null &&
          !validText(completion.completedBy, 254)) {
        throw new Error("Personne ayant réalisé la tâche invalide.");
      }
      dayNumber(completion.date);
      const key = JSON.stringify([completion.taskId, completion.date]);
      if (recorded.has(key)) throw new Error("Réalisation dupliquée.");
      recorded.add(key);
    }
    return {
      ...state,
      completions: completions.map((completion) => ({ ...completion })),
      tasks: state.tasks.map((task) => ({
        ...task,
        frequencyUnit: task.frequencyUnit ?? "days",
        durationMinutes: task.durationMinutes ?? DEFAULT_DURATION_MINUTES,
        lastSkipped: task.lastSkipped ?? null,
      })),
    };
  }

  function completeTask(state, taskId, date, completedBy = null) {
    state = validateState(state);
    dayNumber(date);
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) throw new Error("Tâche introuvable.");
    if (state.vacations.some((vacation) => isAway(vacation, date))) throw new Error("Le suivi est en pause.");
    if (completedBy !== null && !validText(completedBy, 254)) {
      throw new Error("Personne ayant réalisé la tâche invalide.");
    }
    if (completedBy !== null) completedBy = completedBy.trim();
    const recorded = state.completions.some((entry) => entry.taskId === taskId && entry.date === date);
    return {
      ...state,
      tasks: state.tasks.map((item) => item.id === taskId ? { ...item, lastDone: date, lastSkipped: null } : item),
      completions: recorded ? state.completions : [...state.completions, completionSnapshot(task, date, completedBy)],
    };
  }

  function saveTask(state, task) {
    state = validateState(state);
    const previous = state.tasks.find((item) => item.id === task.id);
    let completions = state.completions;
    const previousCompletion = previous && completions.find((entry) => entry.taskId === task.id && entry.date === previous.lastDone);
    // Editing the last date corrects that occurrence, not the rest of the history.
    if (previous && previous.lastDone !== task.lastDone) {
      completions = completions.filter((entry) => entry.taskId !== task.id || entry.date !== previous.lastDone);
    }
    if (task.lastDone !== null && (!previous || previous.lastDone !== task.lastDone) &&
        !completions.some((entry) => entry.taskId === task.id && entry.date === task.lastDone)) {
      completions = [...completions, previousCompletion
        ? { ...previousCompletion, date: task.lastDone }
        : completionSnapshot(task, task.lastDone)];
    }
    return validateState({
      ...state, completions,
      tasks: previous ? state.tasks.map((item) => item.id === task.id ? task : item) : [...state.tasks, task],
    });
  }

  function addDays(date, count) {
    if (!Number.isInteger(count)) throw new Error("Nombre de jours invalide.");
    const result = new Date((dayNumber(date) + count) * DAY).toISOString().slice(0, 10);
    dayNumber(result);
    return result;
  }

  function calendarDays(date, view) {
    dayNumber(date);
    if (!["month", "week"].includes(view)) throw new Error("Vue de calendrier invalide.");
    const first = view === "month" ? `${date.slice(0, 7)}-01` : date;
    const weekday = (new Date(dayNumber(first) * DAY).getUTCDay() + 6) % 7;
    const start = addDays(first, -weekday);
    let count = 7;
    if (view === "month") {
      const monthEnd = new Date(dayNumber(first) * DAY);
      monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
      count = Math.ceil((weekday + monthEnd.getUTCDate()) / 7) * 7;
    }
    return Array.from({ length: count }, (_, index) => addDays(start, index));
  }

  function moveCalendar(date, view, direction) {
    dayNumber(date);
    if (![-1, 1].includes(direction)) throw new Error("Direction invalide.");
    if (view === "week") return addDays(date, direction * 7);
    if (view !== "month") throw new Error("Vue de calendrier invalide.");
    const target = new Date(dayNumber(date) * DAY);
    const day = target.getUTCDate();
    target.setUTCDate(1);
    target.setUTCMonth(target.getUTCMonth() + direction);
    const monthEnd = new Date(target);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    target.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
    const result = target.toISOString().slice(0, 10);
    dayNumber(result);
    return result;
  }

  function returnToday(vacations, date) {
    return vacations.flatMap((vacation) => {
      if (!isAway(vacation, date)) return [vacation];
      // A same-day return cancels this pause rather than storing an empty interval.
      return vacation.start === date ? [] : [{ ...vacation, end: date }];
    });
  }

  function snapshot(state) {
    state = validateState(state);
    return {
      version: 1,
      tasks: state.tasks.map(({ id, name, room, frequency, frequencyUnit, lastDone, durationMinutes, lastSkipped, monthDay }) =>
        ({ id, name, room, frequency, frequencyUnit, lastDone, durationMinutes, lastSkipped,
          ...(monthDay == null ? {} : { monthDay }) })),
      vacations: state.vacations.map(({ id, start, end }) => ({ id, start, end })),
      completions: state.completions.map(({ taskId, date, name, room, frequency, frequencyUnit, durationMinutes, monthDay, completedBy }) =>
        ({ taskId, date, name, room, frequency, frequencyUnit, durationMinutes,
          ...(monthDay == null ? {} : { monthDay }),
          ...(completedBy == null ? {} : { completedBy }) })),
    };
  }

  function serializeBackup(state, now = new Date()) {
    return JSON.stringify({
      format: "casa-backup",
      version: 4,
      exportedAt: now.toISOString(),
      data: snapshot(state),
    }, null, 2);
  }

  function parseBackup(text) {
    const backup = JSON.parse(text);
    if (!backup || backup.format !== "casa-backup" || ![1, 2, 3, 4].includes(backup.version) ||
        (backup.version === 4 && !Array.isArray(backup.data?.completions)) ||
        typeof backup.exportedAt !== "string" || !Number.isFinite(Date.parse(backup.exportedAt))) {
      throw new Error("Ce fichier n’est pas une sauvegarde Casa compatible.");
    }
    return { exportedAt: backup.exportedAt, data: snapshot(backup.data) };
  }

  const api = { DEFAULT_DURATION_MINUTES, FREQUENCY_LIMITS, dayNumber, today, isAway, elapsedDays, intervalDays, taskStatus, dailyMinutes, validateState, completeTask, saveTask, addDays, calendarDays, moveCalendar, returnToday, serializeBackup, parseBackup };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.CasaCore = Object.freeze(api);
})();
