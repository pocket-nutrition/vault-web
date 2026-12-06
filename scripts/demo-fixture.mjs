// SPDX-License-Identifier: AGPL-3.0-or-later

// Builds public/demo-vault.json: the fictional vault the login page opens with `demo` / `demo`. It is
// encrypted exactly like a real vault (same keyring, same record AAD) so the page reads it through its own
// decrypt path, and it never touches a vault server. Run it again to refresh the content:
//   node scripts/demo-fixture.mjs                 (nutrients from the official API)
//   API_URL=http://127.0.0.1:8080 node scripts/demo-fixture.mjs
//
// The nutrients of every food come from the API's POST /nutrition, as in the apps: nothing is typed in by
// hand. Times are written as UTC wall-clock times on the day of the run (the "anchor"); the page moves the
// whole journal so the anchor becomes the visitor's today and shows the times as local ones (src/demo.js).
// Two record sets, English and French food names, share one keyring; the page shows the one of its language.

import { writeFileSync } from 'node:fs';

import { DEMO_ACCOUNT_ID, DEMO_PASSPHRASE } from '../src/demo.js';
import { NUTRIENT_KEYS } from '../src/targets/nutrients.js';
import { createAccountKeys, sealRecord } from './seed-kit.mjs';

const API_URL = process.env.API_URL ?? 'https://api.pocketnutrition.org';
const DAYS = 21;

// Foods: [ingredient id, English name, French name, grams, cooking method, measured state].
const F = {
  oats: ['rolled_oat', 'Rolled oats', 'Flocons d’avoine', 50, 'raw', 'raw'],
  milk: ['milk', 'Milk', 'Lait', 200, 'raw', 'raw'],
  banana: ['banana', 'Banana', 'Banane', 120, 'raw', 'raw'],
  bread: ['bread', 'Bread', 'Pain', 70, 'raw', 'raw'],
  butter: ['butter', 'Butter', 'Beurre', 10, 'raw', 'raw'],
  honey: ['honey', 'Honey', 'Miel', 15, 'raw', 'raw'],
  orange: ['orange', 'Orange', 'Orange', 150, 'raw', 'raw'],
  yogurt: ['yogurt', 'Yogurt', 'Yaourt', 125, 'raw', 'raw'],
  apple: ['apple', 'Apple', 'Pomme', 150, 'raw', 'raw'],
  almonds: ['almond', 'Almonds', 'Amandes', 25, 'raw', 'raw'],
  boiledEggs: ['egg', 'Boiled eggs', 'Œufs durs', 110, 'boiled', 'cooked'],
  friedEggs: ['egg', 'Fried eggs', 'Œufs au plat', 110, 'fried', 'cooked'],
  lentils: ['lentil', 'Lentils', 'Lentilles', 200, 'boiled', 'cooked'],
  tomato: ['tomato', 'Tomato', 'Tomate', 120, 'raw', 'raw'],
  carrot: ['carrot', 'Grated carrot', 'Carottes râpées', 80, 'raw', 'raw'],
  chicken: ['chicken', 'Roast chicken', 'Poulet rôti', 150, 'roasted', 'cooked'],
  rice: ['rice', 'Rice', 'Riz', 230, 'boiled', 'cooked'],
  broccoli: ['broccoli', 'Broccoli', 'Brocoli', 120, 'steamed', 'cooked'],
  pasta: ['pasta', 'Pasta', 'Pâtes', 260, 'boiled', 'cooked'],
  cheese: ['cheese', 'Cheese', 'Fromage', 25, 'raw', 'raw'],
  quinoa: ['quinoa', 'Quinoa', 'Quinoa', 210, 'boiled', 'cooked'],
  spinach: ['spinach', 'Spinach', 'Épinards', 150, 'steamed', 'cooked'],
  salmon: ['salmon', 'Grilled salmon', 'Saumon grillé', 130, 'grilled', 'cooked'],
  potatoes: ['potato', 'Roast potatoes', 'Pommes de terre rôties', 250, 'roasted', 'cooked'],
  zucchini: ['zucchini', 'Zucchini', 'Courgette', 150, 'steamed', 'cooked'],
  beef: ['beef', 'Grilled beef', 'Bœuf grillé', 130, 'grilled', 'cooked'],
  lettuce: ['lettuce', 'Lettuce', 'Laitue', 50, 'raw', 'raw'],
  oil: ['olive_oil', 'Olive oil', 'Huile d’olive', 7, 'raw', 'raw'],
  sideBread: ['bread', 'Bread', 'Pain', 40, 'raw', 'raw'],
};

// [slot, hour, minute, foods]: four templates per slot, rotated so no two neighbouring days look the same.
const MENUS = {
  breakfast: [[7, 30, ['oats', 'milk', 'banana']], [8, 0, ['bread', 'butter', 'honey', 'orange']],
    [7, 15, ['yogurt', 'apple', 'almonds']], [9, 0, ['boiledEggs', 'bread', 'orange']]],
  lunch: [[12, 30, ['lentils', 'tomato', 'carrot', 'oil', 'sideBread']], [12, 45, ['chicken', 'rice', 'broccoli', 'oil']],
    [13, 0, ['pasta', 'tomato', 'cheese', 'oil']], [12, 15, ['quinoa', 'salmon', 'lettuce', 'oil', 'sideBread']]],
  snack: [[16, 15, ['apple']], [16, 30, ['yogurt', 'honey']], [16, 0, ['almonds']], [16, 45, ['banana']]],
  dinner: [[19, 45, ['salmon', 'potatoes', 'zucchini', 'oil', 'sideBread']], [20, 0, ['beef', 'potatoes', 'lettuce', 'oil']],
    [19, 30, ['friedEggs', 'spinach', 'bread', 'oil']], [20, 15, ['pasta', 'zucchini', 'cheese', 'oil']]],
};

const round1 = (value) => Math.round(value * 10) / 10;

/** One POST /nutrition per food, the way the apps ask for it. */
async function nutrientsOf(foods) {
  const response = await fetch(`${API_URL}/nutrition`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(foods.map(([ingredientId, , , quantity, cookingMethod, measuredState]) =>
      ({ ingredientId, quantity, unit: 'g', cookingMethod, measuredState }))),
  });
  if (!response.ok) throw new Error(`POST /nutrition answered ${response.status}`);
  const profiles = await response.json();
  return new Map(foods.map((food, i) => {
    if (!profiles[i] || profiles[i].available === false) throw new Error(`no nutrients for ${food[0]}`);
    return [food, profiles[i]];
  }));
}

const profiles = await nutrientsOf(Object.values(F));

const anchor = new Date();
const anchorDay = anchor.toISOString().slice(0, 10);
const utcDay = (daysAgo) => new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate() - daysAgo));
const dayString = (daysAgo) => utcDay(daysAgo).toISOString().slice(0, 10);
const at = (daysAgo, hour, minute) => Math.floor(utcDay(daysAgo).getTime() / 1000) + hour * 3600 + minute * 60;

/** The meals of the journal: three a day, a snack on most days, today's breakfast, one skipped dinner. */
function mealPlan() {
  const plan = [];
  for (let daysAgo = DAYS - 1; daysAgo >= 0; daysAgo -= 1) {
    for (const [index, slot] of ['breakfast', 'lunch', 'snack', 'dinner'].entries()) {
      if (daysAgo === 0 && slot !== 'breakfast') continue;
      if (slot === 'snack' && daysAgo % 3 === 1) continue;
      if (slot === 'dinner' && daysAgo === 9) continue;
      const [hour, minute, foods] = MENUS[slot][(daysAgo + index * 3) % 4];
      plan.push({ id: `demo-${dayString(daysAgo)}-${slot}`, slot, savedAt: at(daysAgo, hour, minute), foods: foods.map((name) => F[name]) });
    }
  }
  return plan;
}

/** A MealRecordPayload v2, as the iOS app saves it, with food names in one language. */
function mealPayload({ id, slot, savedAt, foods }, lang) {
  const nutrients = Object.fromEntries(NUTRIENT_KEYS.map((key) =>
    [key, round1(foods.reduce((sum, food) => sum + (profiles.get(food)[key] ?? 0), 0))]));
  return {
    v: 2, id, saved_at: savedAt, updated_at: savedAt, slot,
    items: foods.map(([ingredientId, en, fr, grams, cooking, state], i) => ({
      id: `${id}-${i}`, ingredient_id: ingredientId, label: lang === 'fr' ? fr : en, quantity_g: grams,
      cooking_method: cooking, measured_state: state,
    })),
    totals: { energy_kcal: nutrients.energyKcal, protein_g: nutrients.proteinG, carbohydrates_g: nutrients.carbohydratesG, fat_g: nutrients.fatG },
    nutrients,
  };
}

const DICTATIONS = {
  en: [['a bowl of oats with milk and a banana', ['a bowl of oats', 'milk', 'a banana']],
    ['roast chicken with rice and some broccoli', ['roast chicken', 'rice', 'some broccoli']]],
  fr: [['un bol de flocons d’avoine avec du lait et une banane', ['un bol de flocons d’avoine', 'du lait', 'une banane']],
    ['du poulet rôti avec du riz et un peu de brocoli', ['du poulet rôti', 'du riz', 'un peu de brocoli']]],
};

/** Daily-targets settings: a made-up adult profile, a sugar ceiling, a few weigh-ins. */
function targetRecords() {
  return [
    { id: 'profile', type: 'profile', payload: { version: 1, updated_at: at(DAYS, 9, 0), versions: [
      { effective_from: dayString(DAYS), birth_year: 1990, basis: 'female', situation: 'none', trimester: null, lactation: null,
        postmenopausal: null, pal: 1.4, weight_kg: 64, phytate_mg_per_day: null },
    ] } },
    { id: 'targets', type: 'targets', payload: { version: 1, updated_at: at(10, 21, 0),
      overrides: [{ effective_from: dayString(10), values: { sugarsG: { min: null, max: 50 } } }],
      watch_list: { preset: 'standard', keys: ['energyKcal', 'proteinG', 'carbohydratesG', 'fatG', 'fiberG', 'sugarsG'] } } },
    ...[[20, 64.8], [13, 64.5], [6, 64.1], [1, 63.9]].map(([daysAgo, kg]) => ({
      id: `weight-${dayString(daysAgo)}`, type: 'weight',
      payload: { version: 1, updated_at: at(daysAgo, 7, 0), date: dayString(daysAgo), kg },
    })),
  ];
}

const { kdf, userKey, keyring } = createAccountKeys(DEMO_PASSPHRASE);
const plan = mealPlan();
const recordsFor = (lang) => [
  ...plan.map((meal) => ({ id: meal.id, type: 'meal', payload: mealPayload(meal, lang) })),
  ...DICTATIONS[lang].map(([transcript, heard], i) => ({ id: `demo-capture-${i + 1}`, type: 'capture', payload: {
    v: 1, record_id: `demo-capture-${i + 1}`, ticket_id: `demo-ticket-${i + 1}`, status: 'done',
    result: { transcript, language: lang, items: heard.map((raw_text) => ({ raw_text })) }, error: null,
  } })),
  ...targetRecords(),
].map((record) => sealRecord({ accountId: DEMO_ACCOUNT_ID, userKey, ...record }));

const fixture = { v: 1, account_id: DEMO_ACCOUNT_ID, anchor: anchorDay, kdf, keyring, records: { en: recordsFor('en'), fr: recordsFor('fr') } };
writeFileSync(new URL('../public/demo-vault.json', import.meta.url), `${JSON.stringify(fixture)}\n`);
console.log(`public/demo-vault.json: ${plan.length} meals per language, anchor ${anchorDay}`);
