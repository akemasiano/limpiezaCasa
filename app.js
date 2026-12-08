"use strict";

const core = globalThis.CasaCore;
const STORAGE_KEY = "casa-state-v1";
const $ = (selector) => document.querySelector(selector);
const i18n = globalThis.CasaI18n;
const sharing = globalThis.CasaSharing;
let sharingMode = "local";
let sharingBusy = true;
let sharedStore = null;
let signedUser = null;
let selectedHouse = null;
let households = [];
let sharingGeneration = 0;
let sharedSaveNotice = false;
let editingSnapshot = null;
let sharedStatus = "loading";
let supabaseClient = null;
let language = "fr";
let languageReadError = null;
try {
  language = i18n.readLanguage(localStorage);
} catch (error) {
  console.error("Impossible de lire la langue enregistrée :", error);
  languageReadError = error;
}
const t = (text, values) => i18n.translate(language, text, values);
i18n.applyTranslations(document, language);
$("#language-select").value = language;
const taskDialog = $("#task-dialog");
const vacationDialog = $("#vacation-dialog");
const starterDialog = $("#starter-dialog");
let state = { version: 1, tasks: [], vacations: [], completions: [] };
let storageBlocked = false;
let editingId = null;
let notificationTimeout;
let renderedDate;
let calendarDate = core.today();
let calendarView = "month";
let quickSession = null;
const dateFormatter = new Intl.DateTimeFormat(language, { day: "numeric", month: "short", year: "numeric" });

$("#language-select").addEventListener("change", (event) => {
  try {
    localStorage.setItem(i18n.STORAGE_KEY, event.target.value);
  } catch (error) {
    console.error("Impossible de mémoriser la langue :", error);
    event.target.value = language;
    notify(t("Impossible de mémoriser la langue. Vérifiez le stockage et les autorisations du navigateur."));
    return;
  }
  location.reload();
});

function formatDate(date) {
  return dateFormatter.format(new Date(`${date}T12:00:00`));
}

function roomIcon(room) {
  const name = room.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  if (/cocin|kitchen/.test(name)) return "🍴";
  if (/ban|bano|bath|aseo|ducha/.test(name)) return "🛁";
  if (/dorm|habit|bedroom|chambre/.test(name)) return "🛏️";
  if (/salon|sala|living|estar/.test(name)) return "🛋️";
  if (/lavander|buander|laundry/.test(name)) return "🧺";
  if (/oficin|despacho|bureau|office/.test(name)) return "🖥️";
  if (/suelo|sol|general|pasillo|entrada/.test(name)) return "🧹";
  if (/terraza|jardin|balcon|patio/.test(name)) return "🪴";
  return "🏠";
}

function storageError(error, message) {
  console.error(message, error);
  $("#storage-error").textContent = message;
  $("#storage-error").hidden = false;
}

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved !== null) state = core.validateState(JSON.parse(saved));
} catch (error) {
  storageBlocked = true;
  storageError(error, t("Impossible de lire vos données. Aucune donnée ne sera écrasée. Vérifiez que le stockage du navigateur est autorisé ; si le problème persiste, conservez les données du site avant toute réinitialisation."));
}

function save(next, { replaceBlocked = false } = {}) {
  if (sharingBusy) {
    notify(t("Connexion ou changement de maison en cours. Réessayez dans un instant."));
    return false;
  }
  if (sharingMode === "shared") {
    try {
      if (!sharedStore || replaceBlocked) throw new Error("Shared data is not ready or restoration is not allowed");
      sharedStore.saveLocal(next);
      sharedSaveNotice = true;
      queueMicrotask(() => sharedStore?.sync());
      return true;
    } catch (error) {
      console.error("Modification partagée non enregistrée :", error);
      notify(error.code === "RESOLVE_CONFLICT"
        ? t("Résolvez les conflits dans Données avant de modifier la maison.")
        : t("Modification partagée non enregistrée. Vérifiez le statut dans Données et le stockage de cet appareil."));
      return false;
    }
  }
  if (storageBlocked && !replaceBlocked) {
    notify(t("Enregistrement bloqué : le stockage de cet appareil est inaccessible ou illisible."));
    return false;
  }
  try {
    next = core.validateState(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    storageError(error, t("Modification non enregistrée. Le stockage est peut-être plein ou désactivé. Vos données précédentes sont conservées."));
    notify(t("Modification non enregistrée. Vérifiez le stockage disponible et les autorisations du navigateur."));
    return false;
  }
  state = next;
  storageBlocked = false;
  $("#storage-error").hidden = true;
  render();
  return true;
}

function notify(text) {
  if (sharedSaveNotice) {
    sharedSaveNotice = false;
    text += ` ${t("Enregistré sur cet appareil, en attente de synchronisation.")}`;
  }
  const feedback = document.querySelector("dialog[open] .form-feedback");
  if (feedback) {
    feedback.textContent = text;
    feedback.hidden = false;
    return;
  }
  const notification = $("#notification");
  clearTimeout(notificationTimeout);
  notification.textContent = text;
  notification.hidden = false;
  notificationTimeout = setTimeout(() => { notification.hidden = true; }, 5000);
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function actionButton(text, className, action, label) {
  const button = makeElement("button", className, text);
  button.type = "button";
  if (label) button.setAttribute("aria-label", label);
  button.addEventListener("click", action);
  return button;
}

const starterRecommendations = [
  { room: "Cuisine", name: "Nettoyer le plan de travail", frequency: 1, frequencyUnit: "days", durationMinutes: 5 },
  { room: "Cuisine", name: "Nettoyer l’étagère ouverte", frequency: 3, frequencyUnit: "months", monthDay: 30, durationMinutes: 13 },
  { room: "Cuisine", name: "Nettoyer et ranger le placard sous l’évier", frequency: 3, frequencyUnit: "months", monthDay: 6, durationMinutes: 12 },
  { room: "Cuisine", name: "Nettoyer la plaque de cuisson", frequency: 1, frequencyUnit: "weeks", durationMinutes: 10 },
  { room: "Cuisine", name: "Nettoyer le réfrigérateur", frequency: 1, frequencyUnit: "months", durationMinutes: 15 },
  { room: "Salle de bain", name: "Nettoyage approfondi des joints et du carrelage", frequency: 1, frequencyUnit: "months", durationMinutes: 20 },
  { room: "Salle de bain", name: "Nettoyer l’évacuation de la douche", frequency: 1, frequencyUnit: "months", durationMinutes: 10 },
  { room: "Salle de bain", name: "Nettoyer les miroirs", frequency: 1, frequencyUnit: "weeks", durationMinutes: 5 },
  { room: "Salle de bain", name: "Nettoyer les lavabos", frequency: 3, frequencyUnit: "days", durationMinutes: 5 },
  { room: "Salle de bain", name: "Nettoyer les toilettes", frequency: 1, frequencyUnit: "weeks", durationMinutes: 7 },
  { room: "Salle de bain", name: "Nettoyer la douche / baignoire", frequency: 1, frequencyUnit: "weeks", durationMinutes: 8 },
  { room: "Salle de bain", name: "Changer les serviettes de visage et de mains", frequency: 1, frequencyUnit: "weeks", durationMinutes: 3 },
  { room: "Chambre", name: "Changer les draps", frequency: 1, frequencyUnit: "weeks", durationMinutes: 10 },
  { room: "Chambre", name: "Faire le lit", frequency: 1, frequencyUnit: "days", durationMinutes: 3 },
  { room: "Chambre", name: "Changer les housses de matelas et d’oreiller", frequency: 2, frequencyUnit: "months", monthDay: 10, durationMinutes: 4 },
  { room: "Chambre", name: "Dépoussiérer les surfaces", frequency: 1, frequencyUnit: "weeks", durationMinutes: 10 },
  { room: "Chambre", name: "Aspirer le sol", frequency: 1, frequencyUnit: "weeks", durationMinutes: 12 },
  { room: "Salon", name: "Ranger le désordre visible", frequency: 2, frequencyUnit: "days", durationMinutes: 5 },
  { room: "Salon", name: "Regonfler les coussins / plier les plaids", frequency: 3, frequencyUnit: "days", durationMinutes: 3 },
  { room: "Salon", name: "Nettoyer les fenêtres / vitres", frequency: 1, frequencyUnit: "months", durationMinutes: 15 },
  { room: "Salon", name: "Dépoussiérer les surfaces", frequency: 1, frequencyUnit: "weeks", durationMinutes: 8 },
  { room: "Salon", name: "Passer l’aspirateur", frequency: 1, frequencyUnit: "weeks", durationMinutes: 15 },
  { room: "Entrée", name: "Nettoyer le sol", frequency: 1, frequencyUnit: "weeks", durationMinutes: 10 },
  { room: "Sols et général", name: "Dépoussiérer les surfaces communes", frequency: 1, frequencyUnit: "weeks", durationMinutes: 10 },
  { room: "Sols et général", name: "Nettoyer les poignées de portes et placards, interrupteurs, prises et mécanismes", frequency: 2, frequencyUnit: "weeks", durationMinutes: 13 },
  { room: "Sols et général", name: "Aérer les pièces", frequency: 1, frequencyUnit: "days", durationMinutes: 3 },
  { room: "Bureau", name: "Ranger le bureau", frequency: 3, frequencyUnit: "days", durationMinutes: 5 },
  { room: "Bureau", name: "Dépoussiérer le bureau et les étagères", frequency: 1, frequencyUnit: "weeks", durationMinutes: 8 },
  { room: "Bureau", name: "Nettoyer le clavier et la souris", frequency: 2, frequencyUnit: "weeks", durationMinutes: 5 },
  { room: "Buanderie", name: "Faire une lessive", frequency: 1, frequencyUnit: "weeks", durationMinutes: 20 },
  { room: "Buanderie", name: "Plier et ranger le linge", frequency: 1, frequencyUnit: "weeks", durationMinutes: 15 },
  { room: "Buanderie", name: "Nettoyer la machine à laver et l’étagère", frequency: 3, frequencyUnit: "months", monthDay: 6, durationMinutes: 12 },
];

function renderStarterRecommendations() {
  const list = $("#starter-task-list");
  list.replaceChildren();
  const isAlreadyAdded = (recommendation) => {
    const names = new Set([recommendation.name, t(recommendation.name)]);
    const rooms = new Set([recommendation.room, t(recommendation.room)]);
    return state.tasks.some((task) => names.has(task.name) && rooms.has(task.room));
  };
  const groups = new Map();
  for (const [index, recommendation] of starterRecommendations.entries()) {
    if (!groups.has(recommendation.room)) groups.set(recommendation.room, []);
    groups.get(recommendation.room).push({ index, recommendation });
  }
  for (const [room, entries] of groups) {
    const group = makeElement("fieldset", "starter-room");
    group.append(makeElement("legend", "", t(room)));
    const firstAvailable = entries.find(({ recommendation }) => !isAlreadyAdded(recommendation))?.index;
    for (const { index, recommendation } of entries) {
      const alreadyAdded = isAlreadyAdded(recommendation);
      const option = makeElement("label", "starter-task-option");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.name = "starter-task";
      checkbox.value = String(index);
      checkbox.checked = !alreadyAdded && index === firstAvailable;
      checkbox.disabled = alreadyAdded;
      const details = makeElement("span", "starter-task-details");
      details.append(makeElement("strong", "", t(recommendation.name)));
      details.append(makeElement("span", "hint", `${frequencyLabel(recommendation)} · ${t("Durée estimée : {count} min", { count: recommendation.durationMinutes })}`));
      if (alreadyAdded) details.append(makeElement("span", "hint", t("Déjà dans votre liste")));
      option.append(checkbox, details);
      group.append(option);
    }
    list.append(group);
  }
}

function openStarterCatalog() {
  renderStarterRecommendations();
  starterDialog.showModal();
}

$("#open-starter").addEventListener("click", openStarterCatalog);
$("#open-starter-library").addEventListener("click", openStarterCatalog);

$("#starter-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const selected = new FormData(event.currentTarget).getAll("starter-task");
  if (!selected.length) {
    notify(t("Choisissez au moins une tâche pour créer votre routine."));
    return;
  }
  const tasks = selected.map((index) => {
    const recommendation = starterRecommendations[Number(index)];
    const names = new Set([recommendation.name, t(recommendation.name)]);
    const rooms = new Set([recommendation.room, t(recommendation.room)]);
    if (state.tasks.some((task) => names.has(task.name) && rooms.has(task.room))) return null;
    return {
      id: crypto.randomUUID(), name: t(recommendation.name), room: t(recommendation.room),
      frequency: recommendation.frequency, frequencyUnit: recommendation.frequencyUnit,
      durationMinutes: recommendation.durationMinutes, lastDone: null, lastSkipped: null,
      ...(recommendation.monthDay === undefined ? {} : { monthDay: recommendation.monthDay }),
    };
  }).filter(Boolean);
  if (!tasks.length) {
    notify(t("Ces suggestions sont déjà dans votre liste."));
    renderStarterRecommendations();
    return;
  }
  if (save({ ...state, tasks: [...state.tasks, ...tasks] })) {
    starterDialog.close();
    notify(t("{count} tâches ajoutées. Ajustez-les à votre rythme.", { count: tasks.length }));
  }
});

function frequencyLabel(task) {
  const unit = task.frequencyUnit ?? "days";
  if (unit === "months") {
    const interval = task.frequency === 1 ? t("Chaque mois") : t("Tous les {count} mois", { count: task.frequency });
    return task.monthDay ? `${interval} · ${t("le {count} du mois", { count: task.monthDay })}` : interval;
  }
  if (unit === "weeks") return task.frequency === 1 ? t("Chaque semaine") : t("Toutes les {count} semaines", { count: task.frequency });
  return task.frequency === 1 ? t("Chaque jour") : t("Tous les {count} jours", { count: task.frequency });
}

function renderQuickSession() {
  if (!quickSession) return;
  const summary = $("#quick-qlean-summary");
  const list = $("#quick-qlean-list");
  const date = core.today();
  summary.hidden = false;
  list.replaceChildren();
  list.hidden = true;

  if (state.vacations.some((vacation) => core.isAway(vacation, date))) {
    summary.textContent = t("Le suivi est en pause pendant votre absence.");
    return;
  }
  if (!state.tasks.length) {
    summary.textContent = t("Créez d’abord votre routine pour recevoir des suggestions.");
    return;
  }
  if (quickSession.remaining <= 0) {
    summary.textContent = t("Votre Quick Qlean est terminé. Bien joué !");
    return;
  }

  const candidates = state.tasks
    .filter((task) => !quickSession.done.has(task.id) && task.lastDone !== date)
    .map((task) => {
      const status = core.taskStatus(task, date, state.vacations);
      const interval = core.intervalDays(task, date);
      const urgency = status.elapsed === null ? Number.POSITIVE_INFINITY : status.elapsed / interval;
      return { task, status, interval, urgency };
    })
    .filter(({ status, urgency }) => status.elapsed === null || urgency >= 0.5)
    .sort((a, b) => b.urgency - a.urgency || b.status.due - a.status.due ||
      a.task.durationMinutes - b.task.durationMinutes ||
      a.task.room.localeCompare(b.task.room, language) || a.task.name.localeCompare(b.task.name, language));

  const plan = [];
  let timeLeft = quickSession.remaining;
  for (const candidate of candidates) {
    if (candidate.task.durationMinutes <= timeLeft) {
      plan.push(candidate);
      timeLeft -= candidate.task.durationMinutes;
    }
  }
  const used = quickSession.remaining - timeLeft;
  if (!plan.length) {
    const shortest = candidates.length ? Math.min(...candidates.map(({ task }) => task.durationMinutes)) : null;
    summary.textContent = shortest
      ? t("La tâche à rattraper la plus courte prend {count} min, au-delà de votre temps restant.", { count: shortest })
      : t("Aucune tâche n’est à rattraper pour le moment.");
    return;
  }

  summary.textContent = t("{tasks} tâches proposées · environ {minutes} min sur {available} min disponibles.", {
    tasks: plan.length, minutes: used, available: quickSession.remaining,
  });
  for (const { task, status } of plan) {
    const row = makeElement("li", "quick-qlean-item");
    const details = makeElement("div", "quick-qlean-task");
    details.append(makeElement("span", "room-label", task.room), makeElement("strong", "", task.name));
    const stateLabel = status.due ? t("À faire") : t("Bientôt due");
    details.append(makeElement("span", "hint", `${t("Durée estimée : {count} min", { count: task.durationMinutes })} · ${stateLabel}`));
    const complete = actionButton(t("Fait"), "complete-button", () => {
      const current = state.tasks.find((item) => item.id === task.id);
      if (!current || current.lastDone === core.today() || state.vacations.some((vacation) => core.isAway(vacation, core.today()))) {
        renderQuickSession();
        return;
      }
      try {
        if (save(core.completeTask(state, task.id, core.today(), sharingMode === "shared" ? sharedStore?.prenom : null))) {
          quickSession.done.add(task.id);
          quickSession.remaining = Math.max(0, quickSession.remaining - task.durationMinutes);
          renderQuickSession();
          notify(t("{name} : c’est noté !", { name: task.name }));
        }
      } catch (error) {
        console.error("Impossible de valider le ménage pendant Quick Qlean :", error);
        notify(t("Impossible de valider le ménage. Vérifiez votre compte et réessayez."));
      }
    }, t("Marquer comme fait : {name}, {room}", { name: task.name, room: task.room }));
    complete.disabled = task.lastDone === date;
    row.append(details, complete);
    list.append(row);
  }
  list.hidden = false;
}

$("#quick-qlean-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const available = Number($("#quick-qlean-minutes").value);
  if (!Number.isInteger(available) || available < 5 || available > 240) {
    $("#quick-qlean-minutes").reportValidity();
    return;
  }
  quickSession = { budget: available, remaining: available, done: new Set() };
  renderQuickSession();
});

function showView(focus = false) {
  const requested = location.hash.slice(1);
  const view = ["maison", "calendrier", "absences", "donnees"].includes(requested) ? requested : "maison";
  for (const section of document.querySelectorAll("[data-view]")) {
    section.hidden = section.dataset.view !== view;
  }
  for (const link of document.querySelectorAll(".app-nav a")) {
    if (link.hash === `#${view}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (focus) {
    document.querySelector(`[data-view="${view}"] h1`).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

window.addEventListener("hashchange", () => showView(true));

function selectCalendarDate(date, focus = false) {
  calendarDate = date;
  renderCalendar();
  if (focus) $(`#calendar-days [data-date="${date}"]`).focus({ preventScroll: true });
}

function renderCalendar() {
  const days = core.calendarDays(calendarDate, calendarView);
  const date = core.today();
  const monthFormatter = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" });
  const fullDateFormatter = new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#calendar-period").textContent = calendarView === "month"
    ? monthFormatter.format(new Date(`${calendarDate}T12:00:00`))
    : t("Du {start} au {end}", { start: formatDate(days[0]), end: formatDate(days.at(-1)) });
  $("#calendar-previous").setAttribute("aria-label", t(calendarView === "month" ? "Mois précédent" : "Semaine précédente"));
  $("#calendar-next").setAttribute("aria-label", t(calendarView === "month" ? "Mois suivant" : "Semaine suivante"));
  const weekdays = $("#calendar-weekdays");
  weekdays.replaceChildren();
  const weekdayFormatter = new Intl.DateTimeFormat(language, { weekday: "short" });
  for (const day of core.calendarDays(date, "week")) {
    weekdays.append(makeElement("span", "", weekdayFormatter.format(new Date(`${day}T12:00:00`))));
  }
  const counts = new Map();
  for (const entry of state.completions) counts.set(entry.date, (counts.get(entry.date) ?? 0) + 1);
  const grid = $("#calendar-days");
  grid.replaceChildren();
  for (const day of days) {
    const count = counts.get(day) ?? 0;
    const summary = count ? t(count === 1 ? "{count} tâche réalisée" : "{count} tâches réalisées", { count }) : t("Aucune tâche réalisée ce jour-là.");
    const button = actionButton("", "calendar-day", () => selectCalendarDate(day, true),
      `${fullDateFormatter.format(new Date(`${day}T12:00:00`))} · ${summary}`);
    button.dataset.date = day;
    button.setAttribute("aria-pressed", String(day === calendarDate));
    if (day === date) button.setAttribute("aria-current", "date");
    button.tabIndex = day === calendarDate ? 0 : -1;
    button.classList.toggle("other-month", calendarView === "month" && day.slice(0, 7) !== calendarDate.slice(0, 7));
    button.classList.toggle("has-completions", count > 0);
    button.append(makeElement("span", "calendar-day-number", String(Number(day.slice(-2)))));
    if (count) {
      const badge = makeElement("span", "calendar-day-count", String(count));
      badge.setAttribute("aria-hidden", "true");
      button.append(badge);
    }
    button.addEventListener("keydown", (event) => {
      const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      if (!Object.hasOwn(offsets, event.key) && !["Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const target = Object.hasOwn(offsets, event.key) ? core.addDays(day, offsets[event.key])
        : core.calendarDays(day, "week")[event.key === "Home" ? 0 : 6];
      selectCalendarDate(target, true);
    });
    grid.append(button);
  }
  $("#calendar-day-title").textContent = fullDateFormatter.format(new Date(`${calendarDate}T12:00:00`));
  const entries = state.completions.filter((entry) => entry.date === calendarDate)
    .sort((a, b) => a.room.localeCompare(b.room, language) || a.name.localeCompare(b.name, language));
  $("#calendar-day-summary").textContent = entries.length
    ? `${t(entries.length === 1 ? "{count} tâche réalisée" : "{count} tâches réalisées", { count: entries.length })} · ${t("Durée estimée : {count} min", { count: entries.reduce((total, entry) => total + entry.durationMinutes, 0) })}`
    : t("Aucune tâche réalisée ce jour-là.");
  const list = $("#calendar-completions");
  list.replaceChildren();
  for (const entry of entries) {
    const item = makeElement("li", "completion card");
    item.append(makeElement("span", "room-label", entry.room), makeElement("h3", "", entry.name));
    item.append(makeElement("p", "task-duration", t("Durée estimée : {count} min", { count: entry.durationMinutes })));
    item.append(makeElement("p", "hint", frequencyLabel(entry)));
    item.append(makeElement("p", "hint", t("Réalisée par : {name}", { name: entry.completedBy ?? t("Non renseigné") })));
    list.append(item);
  }
}

$("#calendar-view").addEventListener("change", (event) => {
  calendarView = event.target.value;
  renderCalendar();
});
$("#calendar-previous").addEventListener("click", () => selectCalendarDate(core.moveCalendar(calendarDate, calendarView, -1)));
$("#calendar-next").addEventListener("click", () => selectCalendarDate(core.moveCalendar(calendarDate, calendarView, 1)));
$("#calendar-today").addEventListener("click", () => selectCalendarDate(core.today()));

function render() {
  const date = core.today();
  renderedDate = date;
  const away = state.vacations.some((vacation) => core.isAway(vacation, date));
  $("#home-away-status").hidden = !away;
  $("#today-label").textContent = new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  $("#task-last-done").max = date;
  const tasks = state.tasks.map((task) => ({ task, ...core.taskStatus(task, date, state.vacations) }));
  const due = tasks.filter((task) => task.due).length;
  $("#stat-due").textContent = due;
  $("#stat-ok").textContent = tasks.length - due;
  $("#stat-total").textContent = tasks.length;
  const minutes = core.dailyMinutes(state.tasks, date, state.vacations);
  const hours = Math.floor(minutes / 60);
  $("#stat-duration").textContent = hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
  $("#duration-context").textContent = t(away ? "Suivi en pause pendant l’absence." : "Restantes aujourd’hui · toutes les pièces, indépendamment des filtres.");
  $("#vacation-status").textContent = away
    ? t("Mode vacances activé. Les compteurs sont en pause. Profitez, la maison peut attendre.")
    : t("Les jours d’absence ne comptent pas dans vos fréquences.");
  $(".vacation").classList.toggle("is-away", away);
  $("#toggle-vacation").textContent = t(away ? "Je suis de retour" : "Je pars aujourd’hui");
  $("#vacation-count").textContent = `(${state.vacations.length})`;
  const vacationList = $("#vacation-list");
  vacationList.replaceChildren();
  if (!state.vacations.length) vacationList.append(makeElement("li", "hint", t("Aucune absence pour le moment.")));
  for (const vacation of [...state.vacations].sort((a, b) => b.start.localeCompare(a.start))) {
    const row = makeElement("li");
    const text = vacation.end === null
      ? t("Depuis le {date} · jusqu’à votre retour", { date: formatDate(vacation.start) })
      : `${formatDate(vacation.start)} → ${formatDate(vacation.end)}`;
    const status = t(core.isAway(vacation, date) ? "En cours" : vacation.start > date ? "À venir" : "Terminée");
    row.append(makeElement("span", "", `${text} · ${status}`));
    row.append(actionButton(t("Supprimer"), "text-button danger", () => {
      if (confirm(t("Supprimer cette absence ? Les jours correspondants compteront à nouveau dans les tâches."))) {
        if (save({ ...state, vacations: state.vacations.filter((item) => item.id !== vacation.id) })) notify(t("Absence supprimée."));
      }
    }, t("Supprimer l’absence du {date}", { date: formatDate(vacation.start) })));
    vacationList.append(row);
  }

  const roomFilter = $("#room-filter");
  const selectedRoom = roomFilter.value;
  const rooms = [...new Set(state.tasks.map((task) => task.room))].sort((a, b) => a.localeCompare(b, language));
  roomFilter.replaceChildren(new Option(t("Toutes les pièces"), ""));
  $("#room-suggestions").replaceChildren();
  for (const room of rooms) {
    roomFilter.add(new Option(room, room));
    $("#room-suggestions").append(new Option(room, room));
  }
  roomFilter.value = rooms.includes(selectedRoom) ? selectedRoom : "";
  const statusFilter = $("#status-filter").value;
  const filtered = tasks.filter(({ task, due: taskDue }) =>
    (!roomFilter.value || task.room === roomFilter.value) &&
    (statusFilter === "all" || (statusFilter === "due" ? taskDue : !taskDue))
  ).sort((a, b) => Number(b.due) - Number(a.due) || a.task.room.localeCompare(b.task.room, language) || a.task.name.localeCompare(b.task.name, language));
  const taskList = $("#task-list");
  taskList.replaceChildren();
  const groupedTasks = roomFilter.value
    ? [[roomFilter.value, filtered]]
    : [...new Map(rooms.map((room) => [room, filtered.filter(({ task }) => task.room === room)])).entries()]
      .filter(([, roomTasks]) => roomTasks.length);
  for (const [room, roomTasks] of groupedTasks) {
    const group = makeElement("section", "task-room-group");
    if (!roomFilter.value) {
      const heading = makeElement("div", "task-room-heading");
      const icon = makeElement("span", "task-room-icon", roomIcon(room));
      icon.setAttribute("aria-hidden", "true");
      const title = makeElement("div", "task-room-title");
      title.append(makeElement("h3", "", room));
      const roomMinutes = roomTasks.reduce((sum, { task }) => sum + task.durationMinutes, 0);
      const remainingMinutes = roomTasks.reduce((sum, { task, due: taskDue }) => sum + (taskDue ? task.durationMinutes : 0), 0);
      title.append(makeElement("p", "task-room-count", t("{count} tâches", { count: roomTasks.length })));
      title.append(makeElement("p", "task-room-summary", t("À faire : {minutes} min · Total : {total} min", { minutes: remainingMinutes, total: roomMinutes })));
      heading.append(icon, title);
      group.append(heading);
    }
    const roomTaskList = makeElement("div", "room-task-list");
    for (const { task, due: taskDue, elapsed } of roomTasks) {
    const card = makeElement("article", "task-row");
    const skipped = task.lastSkipped && (task.lastDone === null || task.lastSkipped > task.lastDone);
    const badge = t(skipped && !taskDue ? "Occurrence ignorée" : elapsed === null ? "À commencer" : taskDue ? "À faire" : "À jour");
    const details = makeElement("div", "task-row-details");
    details.append(makeElement("h4", "task-row-title", task.name));
    details.append(makeElement("span", `task-status ${taskDue ? "due" : "ok"}`, badge));
    details.append(makeElement("p", "task-frequency-duration", `${frequencyLabel(task)} · ${t("{count} min", { count: task.durationMinutes })}`));
    card.append(details);
    const controls = makeElement("div", "task-row-controls");
    const completedToday = task.lastDone === date;
    const complete = actionButton(t(away ? "En pause pendant l’absence" : completedToday ? "Fait aujourd’hui ✓" : "C’est fait ✓"), "complete-button", () => {
      const completionDate = core.today();
      if (state.vacations.some((vacation) => core.isAway(vacation, completionDate))) {
        render();
        notify(t("Terminez votre absence avant de valider le ménage."));
        return;
      }
      try {
        if (save(core.completeTask(state, task.id, completionDate, sharingMode === "shared" ? sharedStore?.prenom : null))) {
          notify(t("{name} : c’est noté !", { name: task.name }));
        }
      } catch (error) {
        console.error("Impossible de valider le ménage :", error);
        notify(t("Impossible de valider le ménage. Vérifiez votre compte et réessayez."));
      }
    }, t("Marquer comme fait : {name}, {room}", { name: task.name, room: task.room }));
    complete.disabled = away || completedToday;
    controls.append(actionButton("✎", "task-edit", () => openTask(task), t("Modifier {name}, {room}", { name: task.name, room: task.room })));
    controls.append(complete);
    if (taskDue || !skipped) {
      const skip = actionButton(t("Ignorer cette fois"), "text-button skip-button", () => {
        const skipDate = core.today();
        const current = state.tasks.find((item) => item.id === task.id);
        if (!current || state.vacations.some((vacation) => core.isAway(vacation, skipDate)) ||
            !core.taskStatus(current, skipDate, state.vacations).due) {
          render();
          notify(t("Cette tâche ne peut pas être ignorée : elle n’est plus à faire ou le suivi est en pause."));
          return;
        }
        if (save({ ...state, tasks: state.tasks.map((item) => item.id === task.id ? { ...item, lastSkipped: skipDate } : item) })) {
          notify(t("{name} : occurrence ignorée. Le délai habituel redémarre aujourd’hui, sans enregistrer de ménage.", { name: task.name }));
        }
      }, t("Ignorer cette fois : {name}, {room}", { name: task.name, room: task.room }));
      skip.disabled = away || !taskDue;
      controls.append(skip);
    } else if (skipped) {
      controls.append(actionButton(t("Rétablir cette occurrence"), "text-button skip-button", () => {
        if (save({ ...state, tasks: state.tasks.map((item) => item.id === task.id ? { ...item, lastSkipped: null } : item) })) {
          notify(t("{name} : occurrence rétablie.", { name: task.name }));
        }
      }, t("Rétablir cette occurrence : {name}, {room}", { name: task.name, room: task.room })));
    }
    card.append(controls);
    roomTaskList.append(card);
    }
    group.append(roomTaskList);
    taskList.append(group);
  }
  $("#empty-state").hidden = filtered.length !== 0;
  $("#empty-title").textContent = t(state.tasks.length ? "Rien à afficher ici." : "Bienvenue chez vous.");
  $("#empty-text").textContent = t(state.tasks.length ? "Essayez un autre filtre, ou profitez de votre maison." : "Choisissez des tâches suggérées pour créer votre première routine. Vous pourrez tout modifier ensuite.");
  $("#open-starter").hidden = state.tasks.length !== 0;
  $("#open-starter-library").hidden = state.tasks.length === 0;
  renderCalendar();
  renderQuickSession();
}

const frequencyOptions = {
  daily: { unit: "days", count: 1 },
  days: { unit: "days" },
  weekly: { unit: "weeks", count: 1 },
  weeks: { unit: "weeks" },
  monthly: { unit: "months", count: 1 },
  months: { unit: "months" },
};

function selectedFrequency() {
  const type = $("#task-form input[name=frequencyType]:checked").value;
  const option = frequencyOptions[type];
  return {
    frequencyUnit: option.unit,
    frequency: option.count ?? Number($("#task-frequency").value),
    variable: option.count === undefined,
  };
}

function updateFrequencyControls() {
  const { frequencyUnit, frequency, variable } = selectedFrequency();
  const input = $("#task-frequency");
  $("#frequency-adjustment").hidden = !variable;
  $("#frequency-anchor-control").hidden = frequencyUnit !== "months";
  input.disabled = !variable;
  input.max = core.FREQUENCY_LIMITS[frequencyUnit];
  $("#frequency-quantity-label").textContent = t({ days: "Nombre de jours", weeks: "Nombre de semaines", months: "Nombre de mois" }[frequencyUnit]);
  const valid = Number.isInteger(frequency) && frequency >= 1 && frequency <= Number(input.max);
  $("#frequency-decrease").disabled = !valid || frequency <= 1;
  $("#frequency-increase").disabled = !valid || frequency >= Number(input.max);
}

document.querySelectorAll("input[name=frequencyType]").forEach((input) => input.addEventListener("change", () => {
  $("#task-frequency").value = 2;
  updateFrequencyControls();
}));
$("#task-frequency").addEventListener("input", updateFrequencyControls);
$("#frequency-decrease").addEventListener("click", () => {
  $("#task-frequency").stepDown();
  updateFrequencyControls();
});
$("#frequency-increase").addEventListener("click", () => {
  $("#task-frequency").stepUp();
  updateFrequencyControls();
});

function openTask(task = null) {
  if (sharingBusy) {
    notify(t("Connexion ou changement de maison en cours. Réessayez dans un instant."));
    return;
  }
  editingId = task?.id ?? null;
  editingSnapshot = task ? { ...task } : null;
  $("#task-form").reset();
  $("#task-dialog .form-feedback").hidden = true;
  $("#task-dialog-title").textContent = t(task ? "Modifier la tâche" : "Nouvelle tâche");
  $("#task-name").value = task?.name ?? "";
  $("#task-room").value = task?.room ?? "";
  const unit = task?.frequencyUnit ?? "days";
  const count = task?.frequency ?? 7;
  const type = unit === "days" && count === 7 ? "weekly"
    : count === 1 ? { days: "daily", weeks: "weekly", months: "monthly" }[unit] : unit;
  $(`#task-form input[name=frequencyType][value="${type}"]`).checked = true;
  $("#task-frequency").value = frequencyOptions[type].count === undefined ? count : 2;
  $("#task-month-day").value = task?.monthDay ?? "";
  updateFrequencyControls();
  $("#task-duration").value = task?.durationMinutes ?? core.DEFAULT_DURATION_MINUTES;
  $("#task-last-done").value = task?.lastDone ?? "";
  $("#task-last-done").max = core.today();
  $("#delete-task").hidden = !task;
  taskDialog.showModal();
}

$("#add-task").addEventListener("click", () => openTask());
$("#mobile-add-task").addEventListener("click", () => openTask());
$("#task-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("#task-name").value.trim();
  const room = $("#task-room").value.trim();
  if (!name || !room) {
    notify(t("Renseignez un nom de tâche et une pièce."));
    return;
  }
  const lastDone = $("#task-last-done").value || null;
  if (lastDone !== null && lastDone > core.today()) {
    notify(t("Le dernier ménage ne peut pas être dans le futur."));
    return;
  }
  const previous = state.tasks.find((item) => item.id === editingId);
  if (editingId && !sharing.equal(previous, editingSnapshot)) {
    notify(t("Cette tâche a changé pendant votre saisie. Fermez ce formulaire et rouvrez la tâche pour partir de sa version actuelle."));
    return;
  }
  const { frequency, frequencyUnit } = selectedFrequency();
  if (!Number.isInteger(frequency) || frequency < 1 || frequency > core.FREQUENCY_LIMITS[frequencyUnit]) {
    notify(t("Indiquez une quantité entière dans les limites affichées pour cette fréquence."));
    return;
  }
  const durationMinutes = Number($("#task-duration").value);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    notify(t("Indiquez une durée entière entre 1 et 1440 minutes."));
    return;
  }
  const monthDayText = $("#task-month-day").value;
  const monthDay = frequencyUnit === "months" && monthDayText !== "" ? Number(monthDayText) : undefined;
  if (monthDay !== undefined && (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31)) {
      notify(t("Indiquez un jour du mois entre 1 et 31."));
    return;
  }
  const task = {
    id: editingId ?? crypto.randomUUID(), name, room, frequency, frequencyUnit,
    lastDone, durationMinutes, lastSkipped: previous?.lastSkipped ?? null,
    ...(monthDay === undefined ? {} : { monthDay }),
  };
  if (save(core.saveTask(state, task))) {
    taskDialog.close();
    location.hash = "maison";
    notify(t("Tâche enregistrée."));
  }
});

$("#delete-task").addEventListener("click", () => {
  if (!sharing.equal(state.tasks.find((item) => item.id === editingId), editingSnapshot)) {
    notify(t("Cette tâche a changé pendant votre saisie. Fermez ce formulaire et rouvrez la tâche pour partir de sa version actuelle."));
    return;
  }
  if (confirm(t("Supprimer cette tâche ? Ses réalisations resteront dans le calendrier.")) &&
      save({ ...state, tasks: state.tasks.filter((task) => task.id !== editingId) })) {
    taskDialog.close();
    notify(t("Tâche supprimée."));
  }
});

$("#toggle-vacation").addEventListener("click", () => {
  const date = core.today();
  const away = state.vacations.some((vacation) => core.isAway(vacation, date));
  if (away && !confirm(t("Reprendre le suivi aujourd’hui ? Toutes les absences en cours se termineront aujourd’hui. Les absences futures restent programmées."))) return;
  const vacations = away ? core.returnToday(state.vacations, date)
    : [...state.vacations, { id: crypto.randomUUID(), start: date, end: null }];
  if (save({ ...state, vacations })) notify(t(away ? "Bon retour ! Les compteurs reprennent." : "Bonnes vacances ! Les compteurs sont en pause."));
});

$("#plan-vacation").addEventListener("click", () => {
  $("#vacation-form").reset();
  $("#vacation-dialog .form-feedback").hidden = true;
  $("#vacation-start").value = core.today();
  $("#vacation-end").min = core.today();
  $("#vacation-end").setCustomValidity("");
  vacationDialog.showModal();
});
$("#vacation-start").addEventListener("input", () => {
  $("#vacation-end").min = $("#vacation-start").value;
  $("#vacation-end").setCustomValidity("");
});
$("#vacation-end").addEventListener("input", () => $("#vacation-end").setCustomValidity(""));
$("#vacation-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const start = $("#vacation-start").value;
  const end = $("#vacation-end").value;
  if (end <= start) {
    $("#vacation-end").setCustomValidity(t("Le retour doit être après le départ."));
    $("#vacation-end").reportValidity();
    return;
  }
  const vacation = { id: crypto.randomUUID(), start, end };
  if (save({ ...state, vacations: [...state.vacations, vacation] })) {
    vacationDialog.close();
    notify(t("Absence enregistrée. La pause et la reprise seront automatiques."));
  }
});
document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
$("#room-filter").addEventListener("change", render);
$("#status-filter").addEventListener("change", render);

function backupFeedback(text, error = false) {
  const feedback = $("#backup-feedback");
  feedback.textContent = text;
  feedback.classList.toggle("error", error);
  feedback.hidden = false;
}

$("#export-backup").addEventListener("click", async () => {
  if (storageBlocked) {
    backupFeedback(t("Sauvegarde impossible : les données locales sont illisibles ou inaccessibles. Aucune copie vide ne sera créée à leur place."), true);
    return;
  }
  const button = $("#export-backup");
  button.disabled = true;
  try {
    const now = new Date();
    const filename = `casa-${language === "es-ES" ? "copia" : "sauvegarde"}-${now.toISOString().replace(/[:.]/g, "-")}.json`;
    const file = new File([core.serializeBackup(state, now)], filename, { type: "application/json" });
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      backupFeedback(t("Fichier transmis au menu de partage. Vérifiez qu’il a bien été enregistré dans Fichiers / iCloud Drive : Casa ne peut pas le vérifier."));
    } else {
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        backupFeedback(t("Téléchargement demandé. Vérifiez le fichier JSON dans Téléchargements ou Fichiers, puis conservez-le dans iCloud Drive si souhaité."));
      } finally {
        // Safari may still be consuming the file after the click returns.
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    }
  } catch (error) {
    if (error.name === "AbortError") {
      backupFeedback(t("Partage annulé. Aucun enregistrement de fichier n’a été confirmé."));
    } else {
      console.error("Impossible de créer ou de partager la sauvegarde :", error);
      backupFeedback(t("Sauvegarde non effectuée. Réessayez et vérifiez les autorisations de téléchargement ou de partage du navigateur."), true);
    }
  } finally {
    button.disabled = false;
  }
});

$("#import-backup").addEventListener("click", () => {
  if (sharingMode !== "local" || sharingBusy) {
    backupFeedback(t("Passez en mode local pour restaurer une sauvegarde, puis utilisez l’importation vers la maison partagée."), true);
    return;
  }
  $("#backup-file").value = "";
  $("#backup-file").click();
});
$("#backup-file").addEventListener("change", async () => {
  const file = $("#backup-file").files[0];
  if (!file) return;
  const restoreGeneration = sharingGeneration;
  const button = $("#import-backup");
  button.disabled = true;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error("La sauvegarde dépasse la limite de 10 Mo.");
    const backup = core.parseBackup(await file.text());
    if (sharingMode !== "local" || sharingBusy || sharingGeneration !== restoreGeneration) {
      backupFeedback(t("Restauration annulée : la maison active a changé. Aucune donnée n’a été remplacée."), true);
      return;
    }
    const exportedAt = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(backup.exportedAt));
    const confirmed = confirm(t("Restaurer la sauvegarde du {date} ({tasks} tâche(s), {vacations} absence(s), {completions} réalisation(s)) ?\n\nToutes les données actuelles de Casa sur cet appareil, y compris l’historique du calendrier, seront remplacées, même si elles sont illisibles. Conservez d’abord une copie de vos données actuelles si nécessaire. Cette action n’est pas une fusion.", {
      date: exportedAt, tasks: backup.data.tasks.length, vacations: backup.data.vacations.length, completions: backup.data.completions.length,
    }));
    if (!confirmed) {
      backupFeedback(t("Restauration annulée. Les données actuelles sont conservées."));
      return;
    }
    if (save(backup.data, { replaceBlocked: true })) {
      $("#room-filter").value = "";
      $("#status-filter").value = "all";
      render();
      backupFeedback(t("Sauvegarde restaurée et enregistrée sur cet appareil. Vos tâches et absences sont à nouveau disponibles, même hors ligne."));
    } else {
      backupFeedback(t("Restauration non enregistrée. Les données précédentes n’ont pas été remplacées. Vérifiez l’espace disponible et les autorisations de stockage."), true);
    }
  } catch (error) {
    console.error("Impossible de restaurer la sauvegarde :", error);
    backupFeedback(t("Fichier illisible, trop volumineux (10 Mo maximum) ou sauvegarde Casa invalide / incompatible. Aucune donnée n’a été remplacée."), true);
  } finally {
    button.disabled = sharingMode !== "local" || sharingBusy;
    $("#backup-file").value = "";
  }
});

async function updateStoragePersistence(request = false) {
  const button = $("#request-persistence");
  const status = $("#persistence-status");
  const storage = navigator.storage;
  button.disabled = true;
  if (!storage || typeof storage.persisted !== "function") {
    status.textContent = t("Ce navigateur ne permet pas de vérifier ni de demander le stockage persistant. Conservez une sauvegarde dans un fichier.");
    return;
  }
  const canRequest = typeof storage.persist === "function";
  try {
    const persistent = request && canRequest ? await storage.persist() : await storage.persisted();
    status.textContent = persistent
      ? t("Stockage persistant accordé : le risque de suppression automatique est réduit, mais cela ne protège pas d’un effacement volontaire. Gardez une sauvegarde.")
      : !canRequest ? t("Stockage persistant non accordé et demande indisponible dans ce navigateur. Conservez une sauvegarde.")
        : request ? t("Le navigateur n’a pas accordé le stockage persistant. Installez Casa sur l’écran d’accueil, réessayez depuis son icône et gardez une sauvegarde.")
          : t("Stockage local standard. Vous pouvez demander une protection contre la suppression automatique ; le navigateur décide de l’accorder ou non.");
    button.disabled = persistent || !canRequest;
  } catch (error) {
    console.error("Impossible de vérifier ou de demander le stockage persistant :", error);
    status.textContent = t("Protection du stockage non vérifiée : la demande ou la vérification a échoué. Réessayez et conservez une sauvegarde.");
    button.disabled = !canRequest;
  }
}
$("#request-persistence").addEventListener("click", () => updateStoragePersistence(true));

// Refresh on return and at midnight, including after suspended mobile sessions.
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
setInterval(() => { if (core.today() !== renderedDate) render(); }, 1000);
window.addEventListener("storage", (event) => {
  if ((event.key === i18n.STORAGE_KEY || event.key === null) && !document.querySelector("dialog[open]")) {
    try {
      if (i18n.readLanguage(localStorage) !== language) {
        location.reload();
        return;
      }
    } catch (error) {
      console.error("Impossible de lire la langue enregistrée :", error);
      notify(t("Impossible de lire la langue enregistrée. Vérifiez les autorisations de stockage du navigateur."));
    }
  }
  if (sharingMode === "shared") {
    if (event.key === sharedStore?.key || event.key === null) {
      sharedStore?.dispose();
      sharingFeedback(t("La copie partagée a changé dans une autre fenêtre. Rouvrez la maison avant de continuer."), true);
      updateSharing();
    }
    return;
  }
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  // Avoid overwriting newer data with an edit started in another window.
  taskDialog.close();
  vacationDialog.close();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    state = saved === null ? { version: 1, tasks: [], vacations: [], completions: [] } : core.validateState(JSON.parse(saved));
    storageBlocked = false;
    $("#storage-error").hidden = true;
    render();
    notify(t("Données actualisées depuis une autre fenêtre."));
  } catch (error) {
    storageBlocked = true;
    storageError(error, t("Les données d’une autre fenêtre sont illisibles. Enregistrement bloqué pour éviter de les écraser."));
  }
});

function sharingFeedback(message, error = false) {
  const element = $("#sharing-feedback");
  element.textContent = message;
  element.classList.toggle("error", error);
  element.hidden = !message;
}

function updateSharing() {
  const store = sharedStore;
  $("#data-context").textContent = sharingMode === "shared"
    ? t("Maison partagée : {name}", { name: selectedHouse.name })
    : t("Mode local : données sur cet appareil uniquement.");
  $("#shared-status").hidden = sharingMode !== "shared";
  if (sharingMode === "shared") {
    let message;
    if (sharedStatus === "synced") message = t("Synchronisé. Actualisation automatique toutes les 15 secondes.");
    else if (sharedStatus === "conflict") message = t("Conflit à résoudre dans Données. Aucune version n’a été écrasée.");
    else if (sharedStatus === "denied") message = t("Accès refusé ou session expirée. Modifications bloquées ; reconnectez-vous ou actualisez l’accès.");
    else if (sharedStatus === "loading" || sharedStatus === "syncing") message = t("Synchronisation en cours…");
    else if (!navigator.onLine) message = t("Hors ligne. Les changements restent sur cet appareil jusqu’au retour de la connexion.");
    else if (sharedStatus === "queued") message = t("Modifications enregistrées sur cet appareil, en attente de synchronisation.");
    else message = t("Synchronisation impossible. Vérifiez la connexion et la configuration Supabase dans Données.");
    if (store?.pending) message += ` ${t("{count} élément(s) en attente.", { count: store.pending })}`;
    $("#shared-status").textContent = message;
  }
  $("#auth-form").hidden = Boolean(signedUser);
  $("#account-controls").hidden = !signedUser;
  $("#signed-account").textContent = signedUser ? t("Compte : {email}", { email: signedUser.email }) : "";
  $("#sign-in").disabled = sharingBusy || !supabaseClient;
  $("#sign-out").disabled = sharingBusy;
  $("#refresh-access").disabled = sharingBusy;
  $("#house-select").disabled = sharingBusy;
  $("#open-house").disabled = sharingBusy || households.length === 0;
  $("#use-local").disabled = sharingBusy || sharingMode === "local";
  const unavailable = sharingMode !== "shared" || sharingBusy || !store?.owned || store.closed || sharedStatus === "syncing";
  $("#sync-house").disabled = unavailable;
  $("#import-local").disabled = unavailable || !store.state || store.blocked || store.journal.imported || store.conflicts.length > 0;
  $("#import-backup").disabled = sharingBusy || sharingMode !== "local";
  $("#sharing-conflicts").hidden = !store?.conflicts.length;
  $("#resolve-local").disabled = unavailable;
  $("#resolve-remote").disabled = unavailable;
  const list = $("#conflict-list");
  list.replaceChildren();
  for (const conflict of store?.conflicts ?? []) {
    const details = makeElement("details");
    const record = conflict.local ?? conflict.remote;
    const name = record.task?.name ?? record.completions?.[0]?.name ?? record.start;
    details.append(makeElement("summary", "", name));
    for (const [label, version] of [[t("Votre version"), conflict.local], [t("Version partagée"), conflict.remote]]) {
      details.append(makeElement("strong", "", label), makeElement("pre", "", version ? JSON.stringify(version, null, 2) : t("Supprimé")));
    }
    list.append(details);
  }
}

async function fetchWithTimeout(input, options = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 15000);
  try {
    return await fetch(input, { ...options, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}

async function queryResult(query) {
  const result = await query;
  if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code, status: result.status });
  return result.data;
}

function requireOnline() {
  if (!navigator.onLine) throw Object.assign(new Error("Offline"), { code: "OFFLINE" });
}

function selectHouses() {
  const select = $("#house-select");
  select.replaceChildren();
  for (const house of households) {
    const option = makeElement("option", "", house.name);
    option.value = house.id;
    select.append(option);
  }
  if (selectedHouse && households.some((house) => house.id === selectedHouse.id)) select.value = selectedHouse.id;
}

function preferenceKey() { return `casa-active-house:${signedUser.id}`; }

async function useLocalData() {
  sharingGeneration += 1;
  sharingBusy = true;
  const previous = sharedStore;
  sharedStore = null;
  sharingMode = "local";
  selectedHouse = null;
  state = { version: 1, tasks: [], vacations: [], completions: [] };
  storageBlocked = true;
  taskDialog.close();
  vacationDialog.close();
  render();
  updateSharing();
  try {
    await previous?.dispose();
    const saved = localStorage.getItem(STORAGE_KEY);
    state = saved === null ? { version: 1, tasks: [], vacations: [], completions: [] } : core.validateState(JSON.parse(saved));
    storageBlocked = false;
    $("#storage-error").hidden = true;
  } catch (error) {
    storageError(error, t("Impossible de lire les données locales. Aucune donnée existante ne sera remplacée."));
  } finally {
    sharingBusy = false;
    render();
    updateSharing();
  }
}

async function openHouse(house) {
  sharingGeneration += 1;
  const generation = sharingGeneration;
  sharingBusy = true;
  const previous = sharedStore;
  sharedStore = null;
  sharingMode = "shared";
  selectedHouse = house;
  sharedStatus = "loading";
  state = { version: 1, tasks: [], vacations: [], completions: [] };
  storageBlocked = true;
  taskDialog.close();
  vacationDialog.close();
  render();
  updateSharing();
  try {
    await previous?.dispose();
    if (generation !== sharingGeneration) return;
    localStorage.setItem(preferenceKey(), JSON.stringify(house));
    sharedStore = new sharing.SharedStore({
      storage: localStorage, locks: navigator.locks,
      userId: signedUser.id, houseId: house.id,
      transport: {
        read: (id) => { requireOnline(); return queryResult(supabaseClient.rpc("casa_read", { house: id })); },
        write: (id, revision, next) => {
          requireOnline();
          return queryResult(supabaseClient.rpc("casa_save", { house: id, expected_revision: revision, new_state: next }));
        },
      },
      onChange: (event) => {
        if (generation !== sharingGeneration) return;
        sharedStatus = event.status;
        if (event.error) console.error("Synchronisation partagée échouée :", event.error);
        if (event.state) {
          const changed = !sharing.equal(state, event.state);
          state = event.state;
          storageBlocked = false;
          $("#storage-error").hidden = true;
          if (changed) render();
        }
        updateSharing();
      },
    });
    await sharedStore.start();
  } catch (error) {
    console.error("Impossible d’ouvrir la maison :", error);
    sharedStatus = "error";
    sharingFeedback(error.code === "OTHER_WINDOW"
      ? t("Cette maison est déjà ouverte dans une autre fenêtre de ce navigateur. Fermez-la puis réessayez ici.")
      : error.code === "LOCKS_UNAVAILABLE"
        ? t("Le partage nécessite un navigateur récent avec Web Locks, sur HTTPS ou localhost.")
        : t("Maison non chargée : vérifiez le stockage et la configuration Supabase. Aucune donnée existante n’a été remplacée."), true);
  } finally {
    if (generation === sharingGeneration) {
      sharingBusy = false;
      updateSharing();
    }
  }
}

async function handleSession(session, force = false) {
  if (!force && session?.user.id === signedUser?.id && signedUser) return;
  const wasSignedIn = Boolean(signedUser);
  await useLocalData();
  signedUser = session?.user ?? null;
  households = [];
  sharingFeedback("");
  selectHouses();
  updateSharing();
  if (!signedUser) {
    if (wasSignedIn) sharingFeedback(t("Session fermée. Les données locales sont affichées ; reconnectez-vous pour retrouver votre maison."), true);
    return;
  }
  const userId = signedUser.id;
  try {
    const saved = localStorage.getItem(preferenceKey());
    const preference = saved === null ? null : JSON.parse(saved);
    if (preference !== null && preference !== "local") {
      sharing.cacheKey(userId, preference.id);
      if (typeof preference.name !== "string") throw new Error("Invalid household preference");
      households = [preference];
      selectHouses();
      await openHouse(preference);
    }
    requireOnline();
    const available = await queryResult(supabaseClient.from("households").select("id,name").order("name"));
    if (signedUser?.id !== userId) return;
    if (!Array.isArray(available)) throw new Error("Invalid household list");
    for (const house of available) {
      sharing.cacheKey(userId, house.id);
      if (typeof house.name !== "string") throw new Error("Invalid household name");
    }
    households = available;
    selectHouses();
    if (selectedHouse && !available.some((house) => house.id === selectedHouse.id)) {
      sharedStore.blocked = true;
      sharedStatus = "denied";
    } else if (preference === null && available.length === 1) await openHouse(available[0]);
    if (!available.length) sharingFeedback(t("Aucune maison accessible. Vérifiez votre inscription dans household_members avec l’administrateur Supabase."), true);
    updateSharing();
  } catch (error) {
    console.error("Impossible de vérifier les maisons accessibles :", error);
    sharingFeedback(!navigator.onLine
      ? t("Hors ligne : accès non vérifié. Seule une copie partagée déjà chargée sur cet appareil peut être utilisée.")
      : t("Impossible de vérifier l’accès aux maisons. Réessayez avec Actualiser l’accès."), true);
    updateSharing();
  }
}

function confirmContextChange() {
  return !document.querySelector("dialog[open]") ||
    confirm(t("Changer de maison fermera le formulaire. Les modifications non enregistrées seront perdues. Continuer ?"));
}

async function accountAction(action) {
  try {
    sharingBusy = true;
    updateSharing();
    await action();
  } catch (error) {
    console.error("Action de partage échouée :", error);
    sharingFeedback(t("Action impossible. Vérifiez votre connexion, votre compte et le stockage du navigateur."), true);
  } finally {
    sharingBusy = false;
    updateSharing();
  }
}

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await accountAction(async () => {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: $("#auth-email").value.trim(), password: $("#auth-password").value,
    });
    if (error) {
      console.error("Connexion refusée :", error);
      sharingFeedback(t("Connexion impossible. Vérifiez l’adresse e-mail, le mot de passe et la connexion Internet."), true);
      return;
    }
    await handleSession(data.session);
  });
  $("#auth-password").value = "";
});

$("#open-house").addEventListener("click", () => {
  if (!confirmContextChange()) return;
  const house = households.find((item) => item.id === $("#house-select").value);
  if (house) accountAction(() => openHouse(house));
});
$("#use-local").addEventListener("click", () => {
  if (!confirmContextChange()) return;
  accountAction(async () => {
    localStorage.setItem(preferenceKey(), JSON.stringify("local"));
    await useLocalData();
    sharingFeedback(t("Mode local activé. Les changements partagés en attente restent conservés pour votre compte sur cet appareil."));
  });
});
$("#refresh-access").addEventListener("click", () => {
  if (!confirmContextChange()) return;
  accountAction(async () => {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    await handleSession(data.session, true);
  });
});
$("#sync-house").addEventListener("click", () => sharedStore?.sync());
$("#import-local").addEventListener("click", () => accountAction(async () => {
  const saved = localStorage.getItem(STORAGE_KEY);
  const local = saved === null ? { version: 1, tasks: [], vacations: [], completions: [] } : core.validateState(JSON.parse(saved));
  if (!local.tasks.length && !local.vacations.length && !local.completions.length) {
    sharingFeedback(t("Aucune donnée locale à importer."), true);
    return;
  }
  if (!confirm(t("Ajouter une copie des données locales dans « {name} » ({tasks} tâche(s), {vacations} absence(s), {completions} réalisation(s)) ?\n\nLes données partagées ne seront pas remplacées. Ne faites cette importation qu’une fois pour éviter les doublons. Les données locales restent intactes.", {
    name: selectedHouse.name, tasks: local.tasks.length, vacations: local.vacations.length, completions: local.completions.length,
  }))) return;
  sharedStore.saveLocal(sharing.importLocal(sharedStore.state, local), true);
  sharingFeedback(t("Copie ajoutée sur cet appareil, en attente de synchronisation. Les données locales d’origine sont conservées."));
  await sharedStore.sync();
}));
for (const choice of ["local", "remote"]) {
  $(`#resolve-${choice}`).addEventListener("click", () => {
    if (confirm(t("Appliquer cette version aux éléments en conflit ? Les autres changements seront conservés et fusionnés."))) sharedStore?.sync(choice);
  });
}
$("#sign-out").addEventListener("click", () => {
  if (!confirmContextChange() || !confirm(t("Se déconnecter et effacer les copies partagées de ce compte sur cet appareil, y compris les changements non synchronisés ? Exportez d’abord une sauvegarde si nécessaire. Les données locales et celles déjà sur Supabase restent intactes."))) return;
  const userId = signedUser.id;
  accountAction(async () => {
    await sharedStore?.dispose();
    const { error } = await supabaseClient.auth.signOut({ scope: "local" });
    if (error) throw error;
    await handleSession(null);
    try {
      const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
        .filter((key) => key?.startsWith(`casa-shared:${userId}:`));
      for (const key of keys) {
        await navigator.locks.request(key, { ifAvailable: true }, (lock) => {
          if (!lock) throw new Error("Shared copy is still open in another window");
          localStorage.removeItem(key);
        });
      }
      localStorage.removeItem(`casa-active-house:${userId}`);
    } catch (error) {
      console.error("Copies partagées non effacées après déconnexion :", error);
      sharingFeedback(t("Session fermée, mais certaines copies partagées n’ont pas pu être effacées. Fermez les autres fenêtres, puis reconnectez-vous et réessayez la déconnexion."), true);
      return;
    }
    sharingFeedback(t("Déconnexion effectuée. Les copies partagées de ce compte ont été effacées de cet appareil."));
  });
});

function initializeSharing() {
  try {
    const config = globalThis.CasaSupabaseConfig;
    supabaseClient = globalThis.CasaSupabase.createClient(config.url, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout },
    });
    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT"].includes(event)) {
        // SDK callbacks must return before making another Auth request.
        setTimeout(() => handleSession(session).catch((error) => {
          console.error("Session de partage non initialisée :", error);
          sharingBusy = false;
          sharingFeedback(t("Initialisation du partage impossible. Rechargez Casa avec une connexion."), true);
          updateSharing();
        }), 0);
      }
    });
  } catch (error) {
    console.error("Partage non initialisé :", error);
    sharingBusy = false;
    sharingFeedback(t("Initialisation du partage impossible. Rechargez Casa avec une connexion."), true);
  }
  updateSharing();
}

function syncVisibleHouse() {
  if (!document.hidden && navigator.onLine && !sharingBusy && sharedStore?.owned && !sharedStore.closed) sharedStore.sync();
}
setInterval(syncVisibleHouse, 15000);
window.addEventListener("online", syncVisibleHouse);
document.addEventListener("visibilitychange", syncVisibleHouse);

let offlineRegistration = null;
let reloadForUpdate = false;
let updateActivated = false;

function showUpdateNotice() {
  $("#update-notice").hidden = false;
  $("#update-status").textContent = t("Une nouvelle version est prête. Utilisez le bouton Mettre à jour.");
}

$("#apply-update").addEventListener("click", () => {
  if (document.querySelector("dialog[open]") &&
      !confirm(t("La mise à jour rechargera Casa. Les modifications du formulaire non enregistrées seront perdues. Continuer ?"))) return;
  if (updateActivated) {
    location.reload();
    return;
  }
  const worker = offlineRegistration?.waiting;
  if (!worker) {
    $("#update-message").textContent = t("La mise à jour n’est plus disponible. Relancez la recherche dans Données.");
    return;
  }
  reloadForUpdate = true;
  worker.postMessage({ type: "SKIP_WAITING" });
});

async function checkForUpdate(manual = false) {
  if (!offlineRegistration || $("#check-update").disabled) return;
  const button = $("#check-update");
  button.disabled = true;
  try {
    if (manual) $("#update-status").textContent = t("Recherche d’une nouvelle version…");
    if (!navigator.onLine) throw new Error("Aucune connexion disponible.");
    await offlineRegistration.update();
    if (offlineRegistration.waiting || updateActivated) showUpdateNotice();
    else if (offlineRegistration.installing) $("#update-status").textContent = t("Téléchargement de la mise à jour…");
    else if (manual) $("#update-status").textContent = t("Casa est à jour.");
  } catch (error) {
    console.error("Impossible de rechercher une mise à jour :", error);
    $("#update-status").textContent = t("Recherche impossible. Vérifiez votre connexion et réessayez.");
    if (manual) notify(t("Recherche de mise à jour impossible. Vérifiez votre connexion."));
  } finally {
    button.disabled = false;
  }
}

$("#check-update").addEventListener("click", () => checkForUpdate(true));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkForUpdate();
});
window.addEventListener("online", () => checkForUpdate());

async function prepareOfflineMode() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) {
    $("#update-status").textContent = t("Mises à jour indisponibles : utilisez HTTPS ou localhost et un navigateur compatible.");
    return;
  }
  let controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!controlled) {
      controlled = true;
      return;
    }
    updateActivated = true;
    if (reloadForUpdate) location.reload();
    else showUpdateNotice();
  });
  try {
    const registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
    offlineRegistration = registration;
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && registration.active) showUpdateNotice();
        else if (worker.state === "redundant") {
          console.error("Installation de la version hors ligne échouée.");
          $("#update-status").textContent = t("Téléchargement de la version hors ligne échoué. Vérifiez votre connexion et réessayez.");
        }
      });
    });
    if (!registration.active) {
      const worker = registration.installing || registration.waiting;
      if (!worker) throw new Error("Aucun service worker disponible.");
      await new Promise((resolve, reject) => {
        const checkState = () => {
          if (worker.state === "activated" || worker.state === "redundant") {
            worker.removeEventListener("statechange", checkState);
            if (worker.state === "activated") resolve();
            else reject(new Error("Installation du cache hors ligne échouée."));
          }
        };
        worker.addEventListener("statechange", checkState);
        checkState();
      });
    }
    await navigator.serviceWorker.ready;
    $("#update-status").textContent = t("Les mises à jour sont recherchées à l’ouverture et au retour dans Casa.");
    $("#check-update").disabled = false;
    if (registration.waiting) showUpdateNotice();
    await checkForUpdate();
  } catch (error) {
    console.error("Impossible de préparer le mode hors ligne :", error);
    $("#update-status").textContent = t("Initialisation des mises à jour impossible. Rechargez avec une connexion.");
  }
}

showView();
render();
updateStoragePersistence();
prepareOfflineMode();
initializeSharing();
if (languageReadError) notify(t("Impossible de lire la langue enregistrée. Vérifiez les autorisations de stockage du navigateur."));
