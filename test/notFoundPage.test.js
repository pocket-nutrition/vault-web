// SPDX-License-Identifier: AGPL-3.0-or-later

// The page served for an address that leads nowhere: the bars and footer of index.html around the shared
// error block. It must hold nothing the CSP forbids and nothing of the journal.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { notFoundPage } from '../scripts/not-found-page.mjs';

const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const conf = readFileSync(new URL('../nginx.conf', import.meta.url), 'utf8');
const page = notFoundPage(index);
const chrome = (html, tag) => html.match(new RegExp(`<${tag} class="(?:group-bar|site-footer)"[\\s\\S]*?</${tag}>`))[0];

test('it runs no script and carries no inline style or event attribute', () => {
  assert.doesNotMatch(page, /<script|<style|\sstyle=|\son[a-z]+=/i);
  assert.doesNotMatch(page, /id="app"|lang-switch|<noscript/);
});

test('it keeps the group bar and the footer of the journal, as they are', () => {
  const rooted = (html) => html.replace(/src="(?!https:|\/)/g, 'src="/');
  assert.equal(chrome(page, 'nav'), chrome(index, 'nav'));
  assert.equal(chrome(page, 'footer'), rooted(chrome(index, 'footer')));
});

test('every file of its own is named from the root, so it reads the same under any path', () => {
  const local = [...page.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]).filter((url) => !url.startsWith('https://'));
  assert.ok(local.length > 5);
  for (const url of local) assert.match(url, /^\//, url);
  assert.ok(local.includes('/vendor/blocks.css') && local.includes('/style.css'));
});

test('it shows the shared error block with a way back', () => {
  assert.match(page, /<div class="pn-error">[\s\S]*<p class="pn-error-code" aria-hidden="true">404<\/p>/);
  assert.match(page, /class="pn-error-action pn-error-action-primary" href="\/"/);
});

test('a change of index.html that would break it is an error, not a silent half page', () => {
  assert.throws(() => notFoundPage(index.replace('<main id="app"', '<main id="journal"')), /no longer holds/);
});

test('nginx answers a missing address with it, and never serves it as a page', () => {
  assert.match(conf, /error_page 404 \/404\.html;/);
  assert.match(conf, /location = \/404\.html \{\s*internal;\s*\}/);
});
