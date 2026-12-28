// SPDX-License-Identifier: AGPL-3.0-or-later

// The licence notices of the npm packages esbuild put into the bundle. The bundled code carries no
// licence comment of its own, and permissive licences such as libsodium's ISC ask for the notice in every
// copy, so the build ships them in a file next to app.js.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LICENCE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

/**
 * Package names found in an esbuild metafile's inputs, sorted.
 * @param {{ inputs: Record<string, unknown> }} metafile
 * @returns {string[]}
 */
export function bundledPackages(metafile) {
  const names = new Set();
  for (const path of Object.keys(metafile.inputs)) {
    const match = path.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (match) names.add(match[1]);
  }
  return [...names].sort();
}

/**
 * One text with each bundled package's name, version, licence and full licence file. A package with no
 * licence file fails the build: shipping its code without its notice is what this file exists to avoid.
 * @param {string[]} packages
 * @param {string} [modulesDir]
 * @returns {string}
 */
export function licenceText(packages, modulesDir = 'node_modules') {
  const sections = packages.map((name) => {
    const dir = join(modulesDir, name);
    const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const file = readdirSync(dir).find((entry) => LICENCE_FILE.test(entry));
    if (!file) throw new Error(`${name} is bundled but has no licence file in ${dir}`);
    const header = `${name} ${meta.version} (${meta.license ?? 'licence below'})`;
    return `${header}\n${'-'.repeat(header.length)}\n\n${readFileSync(join(dir, file), 'utf8').trim()}\n`;
  });
  return `Third-party code bundled in app.js\n\n${sections.join('\n\n')}`;
}
