"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const i18n = require("../i18n.js");

test("French remains the default and Spanish uses the Spain locale", () => {
  for (const value of [null, "", "fr", "es", "es-MX", "unknown"]) {
    assert.equal(i18n.readLanguage({ getItem: (key) => {
      assert.equal(key, "casa-language");
      return value;
    } }), "fr");
  }
  assert.equal(i18n.readLanguage({ getItem: () => "es-ES" }), "es-ES");
  assert.throws(() => i18n.readLanguage({ getItem: () => { throw new Error("Storage denied"); } }), /Storage denied/);
});

test("every Spanish message preserves interpolation values exactly once", () => {
  for (const [source, target] of Object.entries(i18n.messages)) {
    assert.equal(typeof target, "string");
    assert.ok(target.length > 0, source);
    const parameters = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(parameters(target), parameters(source), source);
    const values = Object.fromEntries(parameters(source).map((key) => [key, `<${key}>`]));
    assert.ok(i18n.translate("fr", source, values));
    assert.ok(i18n.translate("es-ES", source, values));
  }
});

test("dates, plural schedules and user text can be localized without translating saved names", () => {
  assert.equal(i18n.translate("fr", "Tous les {count} jours", { count: 3 }), "Tous les 3 jours");
  assert.equal(i18n.translate("es-ES", "Tous les {count} jours", { count: 3 }), "Cada 3 días");
  assert.equal(i18n.translate("es-ES", "Chaque mois"), "Cada mes");
  assert.equal(i18n.translate("es-ES", "dans {count} jour de présence", { count: 1 }), "dentro de 1 día de presencia");
  assert.equal(i18n.translate("es-ES", "dans {count} jours de présence", { count: 2 }), "dentro de 2 días de presencia");
  const name = "Salon {count} <script>";
  assert.equal(i18n.translate("es-ES", "{name} : c’est noté !", { name }), `${name}: ¡anotado!`);
  assert.throws(() => i18n.translate("es-ES", "Not translated"), /Missing Spanish translation/);
  assert.throws(() => i18n.translate("es-ES", "Tous les {count} jours"), /Missing translation value/);
  assert.throws(() => i18n.translate("es-MX", "Maison"), /Unsupported language/);
  const date = new Date(2026, 9, 24, 12);
  assert.match(new Intl.DateTimeFormat("es-ES", { month: "long" }).format(date), /octubre/);
});

test("static translation preserves whitespace, nested markup, values and handlers", () => {
  const nodes = [
    { textContent: "\n  Maison  ", parentElement: { tagName: "A" } },
    { textContent: "Dernier ménage ", parentElement: { tagName: "LABEL" } },
    { textContent: "(facultatif)", parentElement: { tagName: "SPAN" } },
    { textContent: "Maison", parentElement: { tagName: "SCRIPT" } },
    { textContent: "Maison", parentElement: { tagName: "STYLE" } },
  ];
  const attributes = new Map([["aria-label", "Fermer"], ["placeholder", "Salon"], ["value", "Salon"]]);
  const element = {
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
  };
  let index = -1;
  const walker = {
    nextNode: () => ++index < nodes.length,
    get currentNode() { return nodes[index]; },
  };
  const document = {
    documentElement: { lang: "fr" },
    createTreeWalker: () => walker,
    querySelectorAll: () => [element],
  };
  i18n.applyTranslations(document, "es-ES");
  assert.equal(document.documentElement.lang, "es-ES");
  assert.deepEqual(nodes.map((node) => node.textContent), ["\n  Casa  ", "Última limpieza ", "(opcional)", "Maison", "Maison"]);
  assert.equal(attributes.get("aria-label"), "Cerrar");
  assert.equal(attributes.get("placeholder"), "Salón");
  assert.equal(attributes.get("value"), "Salon");
});

test("all initial interface text and accessibility labels have Spanish translations", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  const neutral = new Set(["casa.", "Français", "Español (España)", "0", "0 min", "(0)", "☀", "×", "−", "+", "←", "→"]);
  const texts = html.split(/<[^>]*>/).map((text) => text.trim()).filter(Boolean);
  const attributes = [...html.matchAll(/(?:aria-label|placeholder|name="description" content)="([^"]+)"/g)]
    .map((match) => match[1]);
  for (const text of [...texts, ...attributes]) {
    assert.ok(neutral.has(text) || Object.hasOwn(i18n.messages, text), `Missing translation: ${text}`);
  }
  assert.ok(html.includes('<option value="es-ES" lang="es-ES">Español (España)</option>'));
  assert.ok(!html.includes("<footer>"));
  assert.ok(!html.includes('id="offline-status"'));
});

test("literal dynamic translations exist, and the deployment includes the language catalog", () => {
  const app = fs.readFileSync(require.resolve("../app.js"), "utf8");
  for (const match of app.matchAll(/\bt\("((?:\\.|[^"\\])*)"/g)) {
    const text = JSON.parse(`"${match[1]}"`);
    assert.ok(Object.hasOwn(i18n.messages, text), `Missing translation: ${text}`);
  }
  const workflow = fs.readFileSync(require.resolve("../.github/workflows/pages.yml"), "utf8");
  assert.match(workflow, /cp .*i18n\.js/);
  assert.ok(!app.includes("#offline-status"));
});
