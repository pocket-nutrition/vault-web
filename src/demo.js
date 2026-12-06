// SPDX-License-Identifier: AGPL-3.0-or-later

// The demo account: `demo` / `demo` on the login page opens a fictional vault instead of the real one. The
// vault is a static file next to the page (public/demo-vault.json, built by scripts/demo-fixture.mjs),
// encrypted like a real one, and opened through the same code: Argon2id, keyring unwrap, record opening,
// parsing. No request reaches the vault server, so the demo cannot create an account or store anything.
//
// The file is written on one day (its "anchor"), with times as UTC wall-clock times. On opening, the whole
// journal is moved so the anchor is the visitor's today and the times read as local ones: lunch stays at
// 12:30 wherever and whenever the page is opened.

import { CryptoError, sameKdf } from './crypto.js';
import { readVault } from './journal.js';

export const DEMO_USERNAME = 'demo';
export const DEMO_PASSPHRASE = 'demo';
export const DEMO_ACCOUNT_ID = 'demo';
export const DEMO_FIXTURE_PATH = 'demo-vault.json';

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export class DemoError extends Error {}

/**
 * Whether the login form names the demo account. The vault refuses to register `demo` (RESERVED_USERNAMES in
 * pocket-nutrition-vault), so this name never belongs to a real account and never goes to the vault: with the
 * demo passphrase it opens the demo, with any other it is a wrong passphrase.
 */
export function isDemoUsername(username) {
  return username.trim().toLowerCase() === DEMO_USERNAME;
}

const utcMs = (day) => {
  const [, y, m, d] = DAY_RE.exec(day);
  return Date.UTC(Number(y), Number(m) - 1, Number(d));
};

/** Whole days from `anchor` to `today`, both `YYYY-MM-DD`. */
export function dayOffset(anchor, today) {
  return Math.round((utcMs(today) - utcMs(anchor)) / DAY_MS);
}

/** A `YYYY-MM-DD` moved by `days`. */
export function shiftDay(day, days) {
  return new Date(utcMs(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** A timestamp written as a UTC wall-clock time, moved by `days` and read as the same local time. */
export function shiftTime(seconds, days) {
  const d = new Date(seconds * 1000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days,
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime() / 1000;
}

const isDay = (value) => typeof value === 'string' && DAY_RE.test(value);
const shiftDates = (list, days) =>
  Array.isArray(list) ? list.map((entry) => (isDay(entry?.effective_from) ? { ...entry, effective_from: shiftDay(entry.effective_from, days) } : entry)) : list;

/** A decrypted payload with its dates moved; fields the parsers check are left for them to reject. */
export function shiftPayload(type, payload, days) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  for (const field of ['saved_at', 'updated_at']) if (Number.isFinite(out[field])) out[field] = shiftTime(out[field], days);
  if (type === 'profile') out.versions = shiftDates(out.versions, days);
  if (type === 'targets') out.overrides = shiftDates(out.overrides, days);
  if (type === 'weight' && isDay(out.date)) out.date = shiftDay(out.date, days);
  return out;
}

/** A weight record's id carries its date: moved with it, so the parser still finds them matching. */
function shiftId(record, days) {
  const match = /^weight-(\d{4}-\d{2}-\d{2})$/.exec(record.id);
  return match ? `weight-${shiftDay(match[1], days)}` : record.id;
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** One language's records, opened with the real `openRecord`, then moved by `days` before parsing. */
function readShifted(records, days, openRecord) {
  const originals = new Map();
  const shifted = records.map((record) => {
    const moved = { ...record, id: shiftId(record, days) };
    originals.set(moved, record);
    return moved;
  });
  return readVault(shifted, (moved) => {
    const plaintext = openRecord(originals.get(moved));
    if (!plaintext) return null;
    let payload;
    try {
      payload = JSON.parse(decoder.decode(plaintext));
    } catch {
      return plaintext; // the parser rejects it, as it would in a real vault
    }
    return encoder.encode(JSON.stringify(shiftPayload(moved.type, payload, days)));
  });
}

async function fetchFixture(fetchImpl, url) {
  let response;
  try {
    response = await fetchImpl(url, { credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    throw new DemoError('offline');
  }
  if (!response.ok) throw new DemoError('missing');
  let fixture;
  try {
    fixture = await response.json();
  } catch {
    throw new DemoError('malformed');
  }
  if (fixture?.v !== 1 || typeof fixture.account_id !== 'string' || !isDay(fixture.anchor) ||
      typeof fixture.keyring !== 'string' || !Array.isArray(fixture.records?.en) || !Array.isArray(fixture.records?.fr)) {
    throw new DemoError('malformed');
  }
  return fixture;
}

/**
 * Opens the demo vault: `{ en, fr }`, one journal per language, as `readVault` returns them.
 * `crypto` comes from `createCrypto(sodium)`; `today` is the visitor's local day, `YYYY-MM-DD`.
 */
export async function openDemoVault({ crypto, sodium, today, fetchImpl = globalThis.fetch.bind(globalThis), url = DEMO_FIXTURE_PATH }) {
  const fixture = await fetchFixture(fetchImpl, url);
  const { wrapKey } = crypto.deriveCredentials(DEMO_PASSPHRASE, fixture.kdf);
  let userKey;
  try {
    const unwrapped = crypto.unwrapUserKey(fixture.keyring, wrapKey);
    userKey = unwrapped.userKey;
    if (!sameKdf(unwrapped.kdf, fixture.kdf)) throw new CryptoError('unacceptable kdf');
    const days = dayOffset(fixture.anchor, today);
    const open = (record) => crypto.openRecord(fixture.account_id, userKey, record);
    return { en: readShifted(fixture.records.en, days, open), fr: readShifted(fixture.records.fr, days, open) };
  } finally {
    sodium.memzero(wrapKey);
    if (userKey) sodium.memzero(userKey);
  }
}
