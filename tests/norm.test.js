// Автотесты расчёта нормы. Запуск: node --test
// Все профили здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY, bmi, bmr, calcMacros, calcNorm, canSuggestLoss, carryManual, parseNumber, roundTo, validateManual, validateProfile
} from '../app/js/norm.js';

const base = { sex: 'male', age: 25, height: 180, weight: 80, activity: 'mid', goal: 'maintain', budgetWeek: null };

test('обмен в покое, мужчина: 10×80 + 6,25×180 - 5×25 + 5 = 1805', () => {
  assert.equal(bmr(base), 1805);
});

test('обмен в покое, женщина: 10×60 + 6,25×165 - 5×30 - 161 = 1320,25', () => {
  assert.equal(bmr({ sex: 'female', age: 30, height: 165, weight: 60 }), 1320.25);
});

test('коэффициенты активности по порядку', () => {
  assert.deepEqual(ACTIVITY.map(a => a.factor), [1.2, 1.375, 1.55, 1.725, 1.9]);
});

test('держать вес: расход = обмен × активность, норма округлена до 10', () => {
  const n = calcNorm(base);
  assert.equal(n.maintenance, 1805 * 1.55);
  assert.equal(n.kcal, 2800);
  assert.equal(n.goal, 'maintain');
  assert.equal(n.manual, false);
});

test('похудеть: минус 15% от расхода', () => {
  assert.equal(calcNorm({ ...base, goal: 'lose' }).kcal, 2380);
});

test('набрать: плюс 10% к расходу', () => {
  assert.equal(calcNorm({ ...base, goal: 'gain' }).kcal, 3080);
});

test('округление до 10', () => {
  assert.equal(roundTo(2378.09, 10), 2380);
  assert.equal(roundTo(2374.9, 10), 2370);
});

test('дефицит не больше 20% ни при каких данных, даже с ручной нормой', () => {
  for (const sex of ['male', 'female'])
    for (const age of [14, 17, 18, 30, 60, 100])
      for (const height of [150, 180, 210])
        for (const weight of [45, 90, 160])
          for (const a of ACTIVITY)
            for (const manualKcal of [null, 500, 1200, 2000])
              for (const goal of ['lose', 'maintain', 'gain']) {
                const n = calcNorm({ sex, age, height, weight, activity: a.id, goal, manualKcal });
                assert.ok(n.kcal >= n.maintenance * 0.8, `${sex} ${age} ${height} ${weight} ${a.id} ${goal} ${manualKcal}: ${n.kcal}`);
              }
});

test('младше 18 лет: похудение не предлагаем, норма = расход', () => {
  const p = { ...base, age: 17, goal: 'lose' };
  assert.deepEqual(canSuggestLoss(p), { ok: false, reason: 'age' });
  assert.equal(validateProfile(p).errors.goal, 'Выбери другую цель.');
  const n = calcNorm(p);
  assert.equal(n.goal, 'maintain');
  assert.equal(n.lossReason, 'age');
  assert.equal(n.kcal, 2860);
});

test('ровно 18 лет: похудение можно', () => {
  assert.equal(canSuggestLoss({ ...base, age: 18 }).ok, true);
});

test('ИМТ ниже 18,5: похудение не предлагаем', () => {
  const p = { ...base, height: 175, weight: 56, goal: 'lose' };
  assert.ok(bmi(56, 175) < 18.5);
  assert.equal(canSuggestLoss(p).reason, 'bmi');
  assert.equal(calcNorm(p).goal, 'maintain');
  assert.equal(validateProfile(p).ok, false);
});

test('ИМТ ровно 18,5: похудение можно', () => {
  assert.equal(bmi(56.65625, 175), 18.5);
  assert.equal(canSuggestLoss({ age: 25, height: 175, weight: 56.65625 }).ok, true);
});

test('ручная норма в границах - как ввели', () => {
  const n = calcNorm({ ...base, manualKcal: 2500 });
  assert.equal(n.kcal, 2500);
  assert.equal(n.manual, true);
  assert.equal(n.manualClamped, false);
});

test('ручная норма ниже 80% расхода поднимается до границы', () => {
  const n = calcNorm({ ...base, goal: 'lose', manualKcal: 2000 });
  assert.equal(n.minKcal, 2240);
  assert.equal(n.kcal, 2240);
  assert.equal(n.manualClamped, true);
});

test('при запрете похудения ручная норма не ниже расхода', () => {
  const n = calcNorm({ ...base, age: 17, manualKcal: 2500 });
  assert.equal(n.minKcal, 2860);
  assert.equal(n.kcal, 2860);
});

test('ручная норма не выше 150% расхода', () => {
  assert.equal(calcNorm({ ...base, manualKcal: 9000 }).kcal, 4190);
});

test('БЖУ: белок 1,6 г на кг, жиры 30%, углеводы - остальное', () => {
  const n = calcNorm({ ...base, goal: 'lose' });
  assert.deepEqual([n.protein, n.fat, n.carbs], [128, 79, 289]);
  assert.equal(n.proteinSource, 'perKg');
});

test('расчётный белок не больше 35% калорий', () => {
  const n = calcNorm({ sex: 'male', age: 30, height: 180, weight: 150, activity: 'min', goal: 'lose' });
  assert.equal(n.kcal, 2530);
  assert.equal(n.protein, 221);
  assert.equal(n.proteinSource, 'capped');
});

test('калории из БЖУ почти равны норме, углеводы не меньше нуля', () => {
  for (let kcal = 1000; kcal <= 5000; kcal += 37)
    for (const weight of [40, 80, 120, 200])
      for (const manual of [null, 20, 150, 10000]) {
        const m = calcMacros(kcal, weight, manual);
        const sum = m.protein * 4 + m.fat * 9 + m.carbs * 4;
        assert.ok(m.carbs >= 0, `углеводы ${m.carbs}`);
        assert.ok(Math.abs(sum - kcal) <= 7, `${kcal} ккал, ${weight} кг, белок ${manual}: из БЖУ ${sum}`);
      }
});

test('ручной белок: как ввели, но не больше половины калорий', () => {
  const m = calcMacros(2400, 80, 150);
  assert.equal(m.protein, 150);
  assert.equal(m.proteinSource, 'manual');
  assert.equal(calcMacros(2000, 80, 600).protein, 250);
});

test('проверка ручной правки', () => {
  const n = calcNorm({ ...base, goal: 'lose' });
  assert.equal(validateManual({ kcal: 2500, protein: null }, n).ok, true);
  assert.equal(validateManual({ kcal: 2500, protein: 150 }, n).ok, true);
  assert.ok(validateManual({ kcal: 2000, protein: null }, n).errors.kcal);
  assert.ok(validateManual({ kcal: 2500.5, protein: null }, n).errors.kcal);
  assert.ok(validateManual({ kcal: null, protein: null }, n).errors.kcal);
  assert.ok(validateManual({ kcal: 2500, protein: 10 }, n).errors.protein);
  assert.ok(validateManual({ kcal: 2500, protein: 400 }, n).errors.protein);
});

test('проверка профиля', () => {
  assert.equal(validateProfile(base).ok, true);
  assert.equal(validateProfile({ ...base, budgetWeek: 21000 }).ok, true);
  const bad = validateProfile({ sex: '', age: 13, height: 119, weight: null, activity: 'x', goal: 'toString', budgetWeek: -5 });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['activity', 'age', 'budgetWeek', 'goal', 'height', 'sex', 'weight']);
  assert.ok(validateProfile({ ...base, age: 25.5 }).errors.age);
  assert.ok(validateProfile({ ...base, weight: NaN }).errors.weight);
  assert.ok(validateProfile({ ...base, budgetWeek: NaN }).errors.budgetWeek);
});

test('числа из полей ввода', () => {
  assert.equal(parseNumber('72,5'), 72.5);
  assert.equal(parseNumber(' 21 000 '), 21000);
  assert.equal(parseNumber('21 000'), 21000);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber(null), null);
  assert.ok(Number.isNaN(parseNumber('abc')));
  assert.ok(Number.isNaN(parseNumber('-5')));
  assert.ok(Number.isNaN(parseNumber('1,2,3')));
});

test('цель сменилась - ручные калории сбрасываются, белок остаётся', () => {
  const old = { goal: 'lose', manualKcal: 1800, manualProtein: 120 };
  assert.deepEqual(carryManual(old, 'gain'), { manualKcal: null, manualProtein: 120, reset: true });
  assert.deepEqual(carryManual(old, 'lose'), { manualKcal: 1800, manualProtein: 120, reset: false });
  assert.deepEqual(carryManual({ goal: 'lose' }, 'gain'), { manualKcal: null, manualProtein: null, reset: false });
  assert.deepEqual(carryManual(undefined, 'gain'), { manualKcal: null, manualProtein: null, reset: false });
});
