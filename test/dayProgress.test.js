// SPDX-License-Identifier: AGPL-3.0-or-later

// When a nutrient counts as unknown for a day: the same rule as the apps' `isUnknown`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayProgress, isUnknownProgress } from '../src/targets/dayProgress.js';

const targets = [{ nutrientKey: 'proteinG', min: 60, max: null, upperLimit: null }];

test('a day whose meals never mention the nutrient is unknown, not 0 % under target', () => {
  const [progress] = dayProgress(targets, [{ nutrients: { energyKcal: 500 } }], ['proteinG']);
  assert.equal(progress.status, 'under');
  assert.equal(isUnknownProgress(progress), true);
});

test('a day with no meal yet is not unknown: nothing logged is 0 %', () => {
  const [progress] = dayProgress(targets, [], ['proteinG']);
  assert.equal(isUnknownProgress(progress), false);
});

test('one meal that knows the nutrient is enough to show a percentage', () => {
  const meals = [{ nutrients: { proteinG: 30 } }, { nutrients: { energyKcal: 200 } }];
  const [progress] = dayProgress(targets, meals, ['proteinG']);
  assert.equal(isUnknownProgress(progress), false);
  assert.equal(progress.percent, 50);
});
