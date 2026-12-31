// SPDX-License-Identifier: AGPL-3.0-or-later

import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { notFoundPage } from './not-found-page.mjs';
import { bundledPackages, licenceText } from './third-party-licences.mjs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('public', 'dist', { recursive: true });
writeFileSync('dist/404.html', notFoundPage(readFileSync('public/index.html', 'utf8')));

// One classic script: libsodium's WebAssembly is embedded in its own module, so nothing else is fetched
// and the page needs no third-party host at all.
const LICENCES_FILE = 'THIRD-PARTY-LICENSES.txt';

const result = await build({
  entryPoints: ['src/main.js'],
  outfile: 'dist/app.js',
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  platform: 'browser',
  legalComments: 'none',
  metafile: true,
  footer: { js: `/* Third-party licences: ${LICENCES_FILE} */` },
  // Only for trying the page against a local vault, API or Food Dataset: VAULT_URL=http://127.0.0.1:8000 API_URL=... DATASET_URL=... npm run build
  define: {
    ...(process.env.VAULT_URL ? { __VAULT_URL__: JSON.stringify(process.env.VAULT_URL) } : {}),
    ...(process.env.API_URL ? { __API_URL__: JSON.stringify(process.env.API_URL) } : {}),
    ...(process.env.DATASET_URL ? { __DATASET_URL__: JSON.stringify(process.env.DATASET_URL) } : {}),
  },
});

writeFileSync(`dist/${LICENCES_FILE}`, licenceText(bundledPackages(result.metafile)));
