// SPDX-License-Identifier: AGPL-3.0-or-later

// Development only: builds an account's keys and records the way the iOS app does (docs/PROTOCOL.md in
// pocket-nutrition-vault). Shared by dev-seed.mjs (a LOCAL vault) and demo-fixture.mjs (the demo file).

import sodium from 'libsodium-wrappers-sumo';
import { createCrypto } from '../src/crypto.js';

await sodium.ready;
export const crypto = createCrypto(sodium);
export const b64 = (bytes) => sodium.to_base64(bytes, sodium.base64_variants.ORIGINAL);
const enc = new TextEncoder();

/** `base64(nonce[24] || XChaCha20-Poly1305(plaintext, aad))`. */
export function seal(plaintext, key, aad) {
  const nonce = sodium.randombytes_buf(24);
  const sealed = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    typeof plaintext === 'string' ? enc.encode(plaintext) : plaintext, enc.encode(aad), null, nonce, key);
  const all = new Uint8Array(24 + sealed.length);
  all.set(nonce);
  all.set(sealed, 24);
  return b64(all);
}

/** A fresh user key wrapped under `passphrase`, with the keyring blob the phones write. */
export function createAccountKeys(passphrase) {
  const kdf = { alg: 'argon2id', salt: b64(sodium.randombytes_buf(16)), opslimit: 3, memlimit: 64 * 1024 * 1024 };
  const { authHash, wrapKey } = crypto.deriveCredentials(passphrase, kdf);
  const userKey = sodium.randombytes_buf(32);
  const inbox = sodium.crypto_box_keypair();
  const keyring = JSON.stringify({
    inbox_public_key: b64(inbox.publicKey), inbox_wrapped_secret_key: seal(inbox.privateKey, userKey, 'pnv1|keyring|inbox'),
    // Sorted keys, as the phones write it: a different field order from what prelogin returns.
    kdf: { alg: kdf.alg, memlimit: kdf.memlimit, opslimit: kdf.opslimit, salt: kdf.salt },
    passphrase_wrapped_user_key: seal(userKey, wrapKey, 'pnv1|keyring|passphrase'),
    recovery_wrapped_user_key: seal(userKey, sodium.randombytes_buf(32), 'pnv1|keyring|recovery'), v: 1,
  });
  sodium.memzero(wrapKey);
  return { kdf, authHash, userKey, keyring };
}

/** A record as `GET /v1/sync` returns it: revision 1, encrypted under the user key. */
export function sealRecord({ accountId, userKey, id, type, payload }) {
  const record = { id, type, scope_id: null, revision: 1, key_id: 'user', deleted: false };
  return { ...record, ciphertext: seal(JSON.stringify(payload), userKey, crypto.recordAAD(accountId, record)) };
}
