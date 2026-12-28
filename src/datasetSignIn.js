// SPDX-License-Identifier: AGPL-3.0-or-later

// Signing in to the Food Dataset with a vault account. The dataset sends the person here with an opaque state;
// they log in on this page, which gives back a contributor token: it proves a code, a role and whether the
// account is new, and opens nothing in the vault. The passphrase and the owner key never leave this page.
//
// The dataset's address is built in (or set on the container), never read from the link: a link must not be able
// to send someone's token elsewhere.

export const OFFICIAL_DATASET = 'https://community.pocketnutrition.org';

const STATE_IN_HASH = /^#dataset-signin=([A-Za-z0-9_-]{22,128})$/;

/** The state of a sign-in asked for by the dataset, or null for an ordinary visit. */
export function signInState(hash) {
  return STATE_IN_HASH.exec(hash)?.[1] ?? null;
}

/**
 * Trades the login's owner key for a contributor token made for the dataset only, and revokes the key
 * whatever happens: this browser then stays in the person's device list no longer than the login itself.
 */
export async function contributorToken(vault, apiKey, datasetUrl) {
  try {
    return await vault.createContributorToken(apiKey, new URL(datasetUrl).host);
  } finally {
    await vault.logout(apiKey);
  }
}

/** The form that carries the answer back: a POST body, so the token is in no address, history or server log. */
export function returnForm(h, datasetUrl, { token, state }) {
  return h('form', { method: 'post', action: `${datasetUrl}/ui/signin/return`, hidden: true },
    h('input', { type: 'hidden', name: 'token', value: token }),
    h('input', { type: 'hidden', name: 'state', value: state }));
}
