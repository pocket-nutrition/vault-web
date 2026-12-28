// SPDX-License-Identifier: AGPL-3.0-or-later

// The vault and API addresses: the official ones are built in, and docker/configure-addresses.sh swaps in
// VAULT_URL and API_URL at container start, in the served script and in the CSP. Only the container's
// environment can change them; nothing in the page reads an address from its URL.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

import { OFFICIAL_DATASET } from '../src/datasetSignIn.js';
import { OFFICIAL_API } from '../src/referenceIntakes.js';
import { OFFICIAL_VAULT } from '../src/vault.js';

const SCRIPT = new URL('../docker/configure-addresses.sh', import.meta.url).pathname;
const CONF = readFileSync(new URL('../nginx.conf', import.meta.url), 'utf8');
const OFFICIAL_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; " +
  "connect-src 'self' https://vault.pocketnutrition.org https://api.pocketnutrition.org; base-uri 'none'; form-action https://community.pocketnutrition.org; frame-ancestors 'none'";

const cspOf = (conf) => /Content-Security-Policy "([^"]+)"/.exec(conf)[1];
const withConnectSrc = (sources) => OFFICIAL_CSP.replace(/connect-src [^;]+;/, `connect-src ${sources};`);
const count = (text, needle) => text.split(needle).length - 1;

let bundle;
let dir;

before(async () => {
  // Same bundle as scripts/build.mjs, in memory, with no address defined at build time.
  const result = await build({
    entryPoints: [new URL('../src/main.js', import.meta.url).pathname], bundle: true, minify: true, format: 'iife',
    target: 'es2022', platform: 'browser', legalComments: 'none', write: false,
  });
  bundle = result.outputFiles[0].text;
});

after(() => dir && rmSync(dir, { recursive: true, force: true }));

/** Runs the start-up script on fresh copies of the bundle and nginx.conf, with only these variables set. */
function configure(env = {}) {
  dir = mkdtempSync(join(tmpdir(), 'pn-me-addresses-'));
  const pristine = join(dir, 'pristine');
  const served = join(dir, 'served');
  for (const d of [pristine, served]) mkdirSync(d);
  writeFileSync(join(pristine, 'app.js'), bundle);
  writeFileSync(join(pristine, 'default.conf'), CONF);
  writeFileSync(join(served, 'app.js'), bundle);
  writeFileSync(join(dir, 'default.conf'), CONF);
  const run = () => spawnSync('sh', [SCRIPT, pristine, served, join(dir, 'default.conf')], {
    env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
  });
  const read = () => ({ js: readFileSync(join(served, 'app.js'), 'utf8'), conf: readFileSync(join(dir, 'default.conf'), 'utf8') });
  return { run, read, served, conf: join(dir, 'default.conf') };
}

test('the CSP allows exactly this origin (demo file), the vault and the API as network destinations, and nothing inline', () => {
  assert.equal(cspOf(CONF), OFFICIAL_CSP);
});

test('the built script holds each official address once, as the start-up script expects', () => {
  assert.equal(OFFICIAL_VAULT, 'https://vault.pocketnutrition.org');
  assert.equal(OFFICIAL_API, 'https://api.pocketnutrition.org');
  assert.equal(count(bundle, `"${OFFICIAL_VAULT}"`), 1);
  assert.equal(OFFICIAL_DATASET, 'https://community.pocketnutrition.org');
  assert.equal(count(bundle, `"${OFFICIAL_API}"`), 1);
  assert.equal(count(bundle, `"${OFFICIAL_DATASET}"`), 1);
  const script = readFileSync(SCRIPT, 'utf8');
  assert.match(script, new RegExp(`OFFICIAL_VAULT='${OFFICIAL_VAULT}'`));
  assert.match(script, new RegExp(`OFFICIAL_API='${OFFICIAL_API}'`));
  assert.match(script, new RegExp(`OFFICIAL_DATASET='${OFFICIAL_DATASET}'`));
});

test('with no variable, or empty ones, or the official values, nothing is written', () => {
  for (const env of [{}, { VAULT_URL: '', API_URL: '' }, { VAULT_URL: `${OFFICIAL_VAULT}/`, API_URL: OFFICIAL_API }]) {
    const { run, read, served, conf } = configure(env);
    const before = [statSync(join(served, 'app.js')).mtimeMs, statSync(conf).mtimeMs];
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /official vault, API and Food Dataset/);
    assert.deepEqual(read(), { js: bundle, conf: CONF });
    assert.deepEqual([statSync(join(served, 'app.js')).mtimeMs, statSync(conf).mtimeMs], before);
  }
});

test('custom addresses go into the script and the CSP, and nothing else changes', () => {
  const { run, read } = configure({ VAULT_URL: 'https://vault.example.org', API_URL: 'https://api.example.org:8443/' });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const { js, conf } = read();
  assert.equal(js, bundle.replace(`"${OFFICIAL_VAULT}"`, '"https://vault.example.org"').replace(`"${OFFICIAL_API}"`, '"https://api.example.org:8443"'));
  assert.equal(count(js, 'pocketnutrition.org"'), 1); // the Food Dataset, not changed here
  const csp = "connect-src 'self' https://vault.example.org https://api.example.org:8443;";
  assert.equal(cspOf(conf), withConnectSrc("'self' https://vault.example.org https://api.example.org:8443"));
  assert.equal(conf, CONF.replace(/connect-src [^;]+;/, csp));
  // A restarted container starts again from the pristine copies.
  assert.equal(run().status, 0);
  assert.deepEqual(read(), { js, conf });
});

test('one address can change alone; a path stays in the script and the CSP allows its origin', () => {
  const { run, read } = configure({ VAULT_URL: 'https://example.org/vault' });
  assert.equal(run().status, 0);
  const { js, conf } = read();
  assert.equal(count(js, '"https://example.org/vault"'), 1);
  assert.equal(count(js, `"${OFFICIAL_API}"`), 1);
  assert.equal(cspOf(conf), withConnectSrc(`'self' https://example.org ${OFFICIAL_API}`));
});

test('the Food Dataset can change alone: only the script and form-action follow', () => {
  const { run, read } = configure({ DATASET_URL: 'https://dataset.example.org/' });
  assert.equal(run().status, 0);
  const { js, conf } = read();
  assert.equal(js, bundle.replace(`"${OFFICIAL_DATASET}"`, '"https://dataset.example.org"'));
  assert.equal(cspOf(conf), OFFICIAL_CSP.replace(`form-action ${OFFICIAL_DATASET}`, 'form-action https://dataset.example.org'));
});

test('a vault and API on one origin are listed once', () => {
  const { run, read } = configure({ VAULT_URL: 'https://pn.example.org/vault', API_URL: 'https://pn.example.org/api' });
  assert.equal(run().status, 0);
  assert.equal(cspOf(read().conf), withConnectSrc("'self' https://pn.example.org"));
});

test('plain http is accepted for localhost and 127.0.0.1 only', () => {
  const { run, read } = configure({ VAULT_URL: 'http://localhost:8010', API_URL: 'http://127.0.0.1:8080' });
  assert.equal(run().status, 0);
  assert.equal(cspOf(read().conf), withConnectSrc("'self' http://localhost:8010 http://127.0.0.1:8080"));
});

test('an invalid address stops the start with a message naming the variable, and writes nothing', () => {
  const invalid = [
    ['VAULT_URL', 'http://vault.example.org'],
    ['VAULT_URL', 'vault.example.org'],
    ['VAULT_URL', 'ftp://vault.example.org'],
    ['VAULT_URL', 'https://'],
    ['VAULT_URL', 'https://vault.example.org"; alert(1); "'],
    ['VAULT_URL', "https://vault.example.org'"],
    ['VAULT_URL', 'https://vault.example.org https://evil.example'],
    ['VAULT_URL', 'https://vault.example.org; script-src *'],
    ['VAULT_URL', 'https://vault.example.org,https://evil.example'],
    ['VAULT_URL', 'https://vault.example.org\nhttps://evil.example'],
    ['VAULT_URL', 'https://vault.example.org?next=x'],
    ['VAULT_URL', 'https://vault.example.org#x'],
    ['VAULT_URL', 'https://user@vault.example.org'],
    ['VAULT_URL', 'https://*.example.org'],
    ['VAULT_URL', 'https://vault.example.org\\'],
    ['API_URL', 'http://localhost.evil.example'],
    ['API_URL', 'https://api.example.org/a b'],
    ['API_URL', 'javascript:alert(1)'],
    ['DATASET_URL', 'https://dataset.example.org https://evil.example'],
    ['DATASET_URL', 'http://dataset.example.org'],
  ];
  for (const [name, value] of invalid) {
    const { run, read } = configure({ [name]: value });
    const result = run();
    assert.equal(result.status, 1, `${name}=${JSON.stringify(value)} was accepted`);
    assert.match(result.stderr, new RegExp(`vault-web: ${name} must`));
    assert.deepEqual(read(), { js: bundle, conf: CONF }, `${name}=${JSON.stringify(value)} wrote something`);
  }
});

test('an image whose files lack the official addresses refuses custom ones instead of serving them half-changed', () => {
  const { run, read } = configure({ VAULT_URL: 'https://vault.example.org' });
  writeFileSync(join(dir, 'pristine', 'app.js'), 'var x="https://elsewhere.example";');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot be configured/);
  assert.deepEqual(read(), { js: bundle, conf: CONF });
});
