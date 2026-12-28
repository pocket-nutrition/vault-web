// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contributorToken, returnForm, signInState } from '../src/datasetSignIn.js';
import { createVaultClient } from '../src/vault.js';

const STATE = 'a'.repeat(43);
const TOKEN = `pnc_${'b'.repeat(43)}`;

test('only a well-formed state starts a sign-in', () => {
  assert.equal(signInState(`#dataset-signin=${STATE}`), STATE);
  for (const hash of ['', '#', '#dataset-signin=', '#dataset-signin=short', `#dataset-signin=${STATE}&to=https://evil.example`,
    `#dataset-signin=${STATE}"`, `#x=1&dataset-signin=${STATE}`, `#dataset-signin=${'a'.repeat(129)}`]) {
    assert.equal(signInState(hash), null, hash);
  }
});

function vaultAnswering(status, body) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([init.method, url, init.headers.Authorization, init.body]);
    return url.endsWith('/logout') ? new Response(null, { status: 204 }) : new Response(JSON.stringify(body), { status });
  };
  return { vault: createVaultClient({ baseUrl: 'https://vault.test', fetchImpl }), calls };
}

test('the owner key is traded for a token made for the dataset only, then revoked', async () => {
  const { vault, calls } = vaultAnswering(201, { token: TOKEN, expires_at: '2026-12-27T12:00:00Z' });
  assert.equal(await contributorToken(vault, 'owner', 'https://Dataset.test:8443/'), TOKEN);
  assert.deepEqual(calls, [
    ['POST', 'https://vault.test/v1/contributor-tokens', 'Bearer owner', '{"audience":"dataset.test:8443"}'],
    ['POST', 'https://vault.test/v1/logout', 'Bearer owner', undefined],
  ]);
});

test('the owner key is revoked when the vault gives no token, and an odd answer is refused', async () => {
  for (const [status, body, kind] of [[503, {}, 'server'], [201, { token: 'pnv_owner' }, 'malformed'], [201, {}, 'malformed']]) {
    const { vault, calls } = vaultAnswering(status, body);
    await assert.rejects(contributorToken(vault, 'owner', 'https://dataset.test'), (error) => error.kind === kind);
    assert.equal(calls.at(-1)[1], 'https://vault.test/v1/logout');
  }
});

test('the answer goes to the built-in dataset address, in the body of a POST', () => {
  const h = (tag, props, ...children) => ({ tag, props, children });
  const form = returnForm(h, 'https://dataset.test', { token: TOKEN, state: STATE });
  assert.equal(form.props.method, 'post');
  assert.equal(form.props.action, 'https://dataset.test/ui/signin/return');
  assert.deepEqual(form.children.map((input) => [input.props.name, input.props.value]), [['token', TOKEN], ['state', STATE]]);
});
