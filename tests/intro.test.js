import test from 'node:test';
import assert from 'node:assert/strict';
import { INTRO_STEPS, allowedStep, needsIntro, stepErrors } from '../app/js/intro.js';

const empty = () => ({ entries: [], custom: [], weights: [] });
const adult = { sex: 'male', age: 25, height: 180, weight: 75, activity: 'mid', goal: 'lose' };

test('анкету видит только новый человек, который не нажимал «Пропустить»', () => {
  assert.equal(needsIntro(empty()), true);
  assert.equal(needsIntro({ ...empty(), introSkipped: true }), false);
  assert.equal(needsIntro({ ...empty(), profile: adult }), false);
  assert.equal(needsIntro({ ...empty(), entries: [{}] }), false);
  assert.equal(needsIntro({ ...empty(), custom: [{}] }), false);
  assert.equal(needsIntro({ ...empty(), weights: [{}] }), false);
});

test('на шаге проверяются только его вопросы', () => {
  assert.deepEqual(stepErrors({ sex: 'male' }, 0), {});
  assert.deepEqual(Object.keys(stepErrors({}, 2)), ['height', 'weight']);
  assert.deepEqual(Object.keys(stepErrors({ ...adult, age: 12 }, 1)), ['age']);
});

test('похудение не проходит младше 18 лет и при низком ИМТ', () => {
  const goalStep = INTRO_STEPS.findIndex(fields => fields.includes('goal'));
  assert.deepEqual(stepErrors(adult, goalStep), {});
  assert.deepEqual(Object.keys(stepErrors({ ...adult, age: 17 }, goalStep)), ['goal']);
  assert.deepEqual(Object.keys(stepErrors({ ...adult, weight: 55 }, goalStep)), ['goal']);
});

test('бюджет - последний шаг и по желанию: пусто можно, мусор и минус нельзя', () => {
  const step = INTRO_STEPS.length - 1;
  assert.deepEqual(INTRO_STEPS[step], ['budgetWeek']);
  assert.deepEqual(stepErrors(adult, step), {});
  assert.deepEqual(stepErrors({ ...adult, budgetWeek: null }, step), {});
  assert.deepEqual(stepErrors({ ...adult, budgetWeek: 21000 }, step), {});
  assert.deepEqual(Object.keys(stepErrors({ ...adult, budgetWeek: NaN }, step)), ['budgetWeek']);
  assert.deepEqual(Object.keys(stepErrors({ ...adult, budgetWeek: -1 }, step)), ['budgetWeek']);
});

test('дальше первого неотвеченного вопроса не пускаем', () => {
  assert.equal(allowedStep({}, 3), 0);
  assert.equal(allowedStep({ sex: 'female', age: 30 }, 4), 2);
  assert.equal(allowedStep(adult, 3), 3);
  assert.equal(allowedStep(adult, 9), INTRO_STEPS.length - 1);
});
