// SPDX-License-Identifier: AGPL-3.0-or-later

// The page for an address that leads nowhere (nginx.conf: error_page 404). It is index.html's bars and
// footer around the design system's error block (pn-error, public/vendor/blocks.css), so the shared
// navigation is written once. It runs no script: nothing of the journal is loaded on a mistyped address,
// and the language switch, which only app.js can work, is left out; the page is in English, like the bars.

const BODY = `<main>
    <div class="pn-error">
      <p class="pn-error-code" aria-hidden="true">404</p>
      <div class="pn-error-body">
        <p class="pn-error-kicker">Page not found</p>
        <h1 class="pn-error-title">This page does not exist</h1>
        <p class="pn-error-text">The link may be old, or the page may have moved.</p>
        <div class="pn-error-actions">
          <a class="pn-error-action pn-error-action-primary" href="/">Open my journal</a>
          <a class="pn-error-action pn-error-action-ghost" href="https://pocketnutrition.org/">Go to the website</a>
        </div>
      </div>
    </div>
  </main>`;

/** Each piece of index.html that changes, and what takes its place. A piece that is not found is an error. */
const CHANGES = [
  [/<title>[^<]*<\/title>/, '<title>Page not found · My Pocket Nutrition</title>'],
  [/<main id="app"[^>]*><\/main>/, BODY],
  [/\n\s*<noscript>[\s\S]*?<\/noscript>/, ''],
  [/\n\s*<!-- The language lives[\s\S]*?-->\s*<div class="lang-switch"[\s\S]*?<\/div>/, ''],
  [/\n\s*<script src="app\.js" defer><\/script>/, ''],
];

/** @param {string} index the text of public/index.html @returns {string} the text of 404.html */
export function notFoundPage(index) {
  let page = index;
  for (const [piece, replacement] of CHANGES) {
    if (!piece.test(page)) throw new Error(`index.html no longer holds ${piece}: update scripts/not-found-page.mjs`);
    page = page.replace(piece, replacement);
  }
  // The page answers for any path, however deep: its own files are named from the root.
  return page.replace(/\b(href|src)="(?!https:|\/)([^"]+)"/g, '$1="/$2"');
}
