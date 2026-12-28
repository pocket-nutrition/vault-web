// SPDX-License-Identifier: AGPL-3.0-or-later

// The build ships the licence notice of every npm package it bundles.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { bundledPackages, licenceText } from '../scripts/third-party-licences.mjs';

function fakeModules(packages) {
  const dir = mkdtempSync(join(tmpdir(), 'licences-'));
  for (const [name, files] of Object.entries(packages)) {
    mkdirSync(join(dir, name), { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, name, file), text);
  }
  return dir;
}

test('bundled packages come from the metafile inputs, scoped names included, once each', () => {
  const metafile = {
    inputs: {
      'src/main.js': {},
      'node_modules/libsodium-sumo/dist/a.js': {},
      'node_modules/libsodium-sumo/dist/b.js': {},
      'node_modules/@scope/pkg/index.js': {},
    },
  };
  assert.deepEqual(bundledPackages(metafile), ['@scope/pkg', 'libsodium-sumo']);
});

test('the licence text names each package and carries its whole licence file', () => {
  const dir = fakeModules({
    one: { 'package.json': '{"version":"1.2.3","license":"ISC"}', LICENSE: 'Copyright notice and permission text' },
  });
  const text = licenceText(['one'], dir);
  assert.match(text, /one 1\.2\.3 \(ISC\)/);
  assert.match(text, /Copyright notice and permission text/);
});

test('a bundled package without a licence file fails the build', () => {
  const dir = fakeModules({ bare: { 'package.json': '{"version":"1.0.0"}' } });
  assert.throws(() => licenceText(['bare'], dir), /bare is bundled but has no licence file/);
});
