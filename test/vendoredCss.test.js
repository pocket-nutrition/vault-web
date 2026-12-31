// SPDX-License-Identifier: AGPL-3.0-or-later

// The shared stylesheets in public/vendor/ are copies (scripts/sync-design.mjs): never edited here.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { cloneOf, committedFile, FILES, MANIFEST, sha256, VENDOR } from '../scripts/sync-design.mjs';

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('the manifest lists every vendored file, and nothing else is in the folder', () => {
  assert.deepEqual(Object.keys(manifest).sort(), Object.keys(FILES).sort());
  assert.deepEqual(readdirSync(VENDOR).sort(), [...Object.keys(FILES), 'SOURCES.json'].sort());
  for (const [name, [repository, path]] of Object.entries(FILES)) {
    assert.equal(manifest[name].repository, repository);
    assert.equal(manifest[name].path, path);
  }
});

for (const [name, entry] of Object.entries(manifest)) {
  test(`${name} matches its recorded hash`, () => {
    assert.equal(sha256(readFileSync(join(VENDOR, name))), entry.sha256,
      `${name} was edited by hand: change it in ${entry.repository} and run node scripts/sync-design.mjs`);
  });

  test(`${name} is the file of its recorded commit`, (t) => {
    const repo = cloneOf(entry.repository);
    if (!repo) return t.skip(`no clone of ${entry.repository}`);
    const committed = committedFile(repo, entry.commit, entry.path);
    if (!committed) return t.skip(`the ${entry.repository} clone does not have ${entry.commit.slice(0, 7)}`);
    assert.ok(committed.equals(readFileSync(join(VENDOR, name))));
  });
}

test('the page loads the shared stylesheets, tokens first and its own rules last', () => {
  const sheets = [...page.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(sheets, ['vendor/tokens.css', 'vendor/blocks.css', 'vendor/site-nav.css', 'vendor/site-footer.css', 'style.css']);
});
