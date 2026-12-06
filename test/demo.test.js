// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import sodium from 'libsodium-wrappers-sumo';

import { createCrypto } from '../src/crypto.js';
import { dayOffset, DemoError, isDemoUsername, openDemoVault, shiftDay, shiftPayload, shiftTime } from '../src/demo.js';
import { dayKey } from '../src/journal.js';

const fixtureText = readFileSync(new URL('../public/demo-vault.json', import.meta.url), 'utf8');
const today = dayKey(Date.now() / 1000);

/** Serves the demo file and records every request; anything else fails, as a blocked request would. */
function recordingFetch(body = fixtureText) {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    if (String(url) !== 'demo-vault.json') throw new TypeError(`unexpected request to ${url}`);
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { urls, fetchImpl };
}

async function openDemo(fetchImpl, day = today) {
  await sodium.ready;
  return openDemoVault({ crypto: createCrypto(sodium), sodium, today: day, fetchImpl });
}

test('the demo name, in any case, is the demo account and nothing else is', () => {
  assert.equal(isDemoUsername('demo'), true);
  assert.equal(isDemoUsername(' Demo '), true);
  assert.equal(isDemoUsername('demo2'), false);
  assert.equal(isDemoUsername('ademo'), false);
});

test('dates move by whole days, and times keep their wall-clock hour in local time', () => {
  assert.equal(dayOffset('2026-11-22', '2026-11-22'), 0);
  assert.equal(dayOffset('2026-11-22', '2027-03-01'), 99);
  assert.equal(shiftDay('2026-12-30', 3), '2027-01-02');
  const lunch = Date.UTC(2026, 10, 20, 12, 30) / 1000;
  const moved = new Date(shiftTime(lunch, 130) * 1000); // across a daylight-saving change
  assert.deepEqual([moved.getFullYear(), moved.getMonth(), moved.getDate(), moved.getHours(), moved.getMinutes()], [2027, 2, 30, 12, 30]);
});

test('every dated field of the target records moves with the journal', () => {
  const profile = shiftPayload('profile', { version: 1, updated_at: 0, versions: [{ effective_from: '2026-11-01' }] }, 2);
  assert.equal(profile.versions[0].effective_from, '2026-11-03');
  const targets = shiftPayload('targets', { version: 1, updated_at: 0, overrides: [{ effective_from: '2026-11-12', values: {} }] }, 2);
  assert.equal(targets.overrides[0].effective_from, '2026-11-14');
  assert.equal(shiftPayload('weight', { version: 1, updated_at: 0, date: '2026-11-21', kg: 64 }, 2).date, '2026-11-23');
});

test('the demo opens the fictional vault and sends no request but the demo file: never the vault', async () => {
  const { urls, fetchImpl } = recordingFetch();
  const journals = await openDemo(fetchImpl);
  assert.deepEqual(urls, ['demo-vault.json']);
  assert.ok(urls.every((url) => !url.includes('vault.pocketnutrition.org')));

  for (const lang of ['en', 'fr']) {
    const { meals, dictations, targets } = journals[lang];
    assert.ok(meals.length > 50, `${lang}: ${meals.length} meals`);
    assert.equal(dictations.length, 2);
    assert.equal(targets.profiles.length, 1);
    assert.equal(targets.hasTargetsRecord, true);
    assert.equal(targets.weights.length, 4, 'weight ids and dates moved together');
    assert.deepEqual(targets.malformed, []);
    // The newest meal is today's breakfast, whenever the page is opened.
    const newest = meals.reduce((a, b) => (a.savedAt > b.savedAt ? a : b));
    assert.equal(dayKey(newest.savedAt), today);
    assert.equal(newest.slot, 'breakfast');
    assert.ok(meals.every((meal) => meal.slot && Object.keys(meal.nutrients).length === 24));
  }
  const labels = (lang) => new Set(journals[lang].meals.flatMap((meal) => meal.items.map((item) => item.label)));
  assert.ok(labels('en').has('Rice') && !labels('en').has('Riz'));
  assert.ok(labels('fr').has('Riz') && !labels('fr').has('Rice'));
  assert.match(journals.fr.dictations[0].transcript, /flocons/);
});

test('opened a year later, the demo still ends today', async () => {
  const later = shiftDay(today, 365);
  const journals = await openDemo(recordingFetch().fetchImpl, later);
  const newest = Math.max(...journals.en.meals.map((meal) => meal.savedAt));
  assert.equal(dayKey(newest), later);
});

test('a missing or broken demo file is a demo error, never a half-open journal', async () => {
  const failing = async () => { throw new TypeError('down'); };
  await assert.rejects(openDemo(failing), (e) => e instanceof DemoError && e.message === 'offline');
  await assert.rejects(openDemo(async () => new Response('', { status: 404 })), (e) => e instanceof DemoError && e.message === 'missing');
  await assert.rejects(openDemo(recordingFetch('{"v":1}').fetchImpl), (e) => e instanceof DemoError && e.message === 'malformed');
});

test('the login page catches the demo name before calling the vault, and the demo path never uses it', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(isDemoUsername\(username\.value\)\) \{\s*if \(passphrase\.value !== DEMO_PASSPHRASE\) throw new VaultApiError\('credentials'\);\s*await openDemo\(\);\s*\} else \{\s*await open\(/);
  const openDemoBody = main.slice(main.indexOf('async function openDemo('), main.indexOf('function useDemoJournal('));
  assert.doesNotMatch(openDemoBody, /\bvault\./);
});
