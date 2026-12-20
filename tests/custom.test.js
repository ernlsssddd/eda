// Автотесты своих продуктов и блюд. Продукты, цифры и цены здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dishNutrition, dishUnits, energyMismatch, makeCustomProduct, makeDish, makePart, validateCustomProduct, validateDish
} from '../app/js/custom.js';
import { costFor, makePackPrice, priceRate } from '../app/js/money.js';
import { makeEntry, searchProducts } from '../app/js/food.js';

const now = new Date(2026, 11, 17, 12, 0);
const OK = { name: '  Сырок   глазированный ', kcal: 410, protein: 8, fat: 26, carbs: 35, pieceGrams: null };

test('свой продукт: проверка полей', () => {
  assert.equal(validateCustomProduct(OK).ok, true);
  assert.equal(validateCustomProduct({ ...OK, pieceGrams: 40 }).ok, true);
  assert.equal(validateCustomProduct({ ...OK, protein: 0, fat: 0, carbs: 0, kcal: 0 }).ok, true);
  const bad = validateCustomProduct({ name: ' ', kcal: 950, protein: -1, fat: null, carbs: 20, pieceGrams: 0 }).errors;
  assert.ok(bad.name && bad.kcal && bad.protein && bad.fat && bad.pieceGrams);
  assert.ok(validateCustomProduct({ ...OK, protein: 50, fat: 40, carbs: 20 }).errors.carbs);
  assert.ok(validateCustomProduct({ ...OK, name: 'я'.repeat(61) }).errors.name);
});

test('свой продукт: калории не сходятся с БЖУ - подсказка, не запрет', () => {
  assert.equal(energyMismatch({ kcal: 250, protein: 10, fat: 10, carbs: 30 }), null);
  assert.equal(energyMismatch({ kcal: 25, protein: 10, fat: 10, carbs: 30 }), 250);
  assert.equal(energyMismatch({ kcal: 250, protein: null, fat: 10, carbs: 30 }), null);
});

test('свой продукт: название без лишних пробелов, штука, дата создания при правке', () => {
  const p = makeCustomProduct({ ...OK, pieceGrams: 40 }, { id: 'c1', now });
  assert.equal(p.name, 'Сырок глазированный');
  assert.equal(p.kind, 'product');
  assert.deepEqual(p.units, [{ label: 'шт', g: 40 }]);
  const later = new Date(2026, 11, 20);
  const edited = makeCustomProduct({ ...OK, kcal: 400 }, { id: 'zzz', now: later, old: p });
  assert.equal(edited.id, 'c1');
  assert.equal(edited.kcal, 400);
  assert.deepEqual(edited.units, []);
  assert.equal(edited.createdAt, p.createdAt);
  assert.equal(edited.updatedAt, later.toISOString());
});

const RICE = { id: 'rice', name: 'Рис сухой', kcal: 360, protein: 7, fat: 0.6, carbs: 79 };
const BEEF = { id: 'beef', name: 'Говядина сырая', kcal: 200, protein: 20, fat: 13, carbs: 0 };
const CARROT = { id: 'carrot', name: 'Морковь', kcal: 41, protein: 0.9, fat: 0.2, carbs: 9.6, units: [{ label: 'шт', g: 60 }] };
const OIL = { id: 'oil', name: 'Масло', kcal: 884, protein: 0, fat: 100, carbs: 0 };
const PARTS = [
  makePart(RICE, { grams: 500 }),
  makePart(BEEF, { grams: 500 }),
  makePart(CARROT, { unit: CARROT.units[0], count: 5 }), // 300 г
  makePart(OIL, { grams: 100 })
];

test('продукт в блюде: граммы из штук, цифры сохранены', () => {
  assert.equal(PARTS[2].grams, 300);
  assert.equal(PARTS[2].count, 5);
  assert.deepEqual(PARTS[2].per100, { kcal: 41, protein: 0.9, fat: 0.2, carbs: 9.6 });
});

test('блюдо: всё блюдо и на 100 г, с весом готового и без', () => {
  const cooked = dishNutrition(PARTS, 2500);
  assert.equal(cooked.rawGrams, 1400);
  assert.equal(cooked.grams, 2500);
  assert.deepEqual(cooked.total, { kcal: 3807, protein: 137.7, fat: 168.6, carbs: 423.8 });
  assert.deepEqual(cooked.per100, { kcal: 152.3, protein: 5.5, fat: 6.7, carbs: 17 });
  const raw = dishNutrition(PARTS, null);
  assert.equal(raw.grams, 1400);
  assert.equal(raw.per100.kcal, 271.9);
  assert.equal(dishNutrition([], null).per100.kcal, 0);
});

test('блюдо: проверка полей', () => {
  assert.equal(validateDish({ name: 'Плов', parts: PARTS, cookedGrams: 2500 }).ok, true);
  assert.equal(validateDish({ name: 'Плов', parts: PARTS, cookedGrams: null }).ok, true);
  const bad = validateDish({ name: '', parts: [], cookedGrams: 0 }).errors;
  assert.ok(bad.name && bad.parts && bad.cookedGrams);
  assert.ok(validateDish({ name: 'Плов', parts: PARTS, cookedGrams: 60000 }).errors.cookedGrams);
});

test('блюдо: запись порции, стоимость по ценам продуктов, поиск', () => {
  const dish = makeDish({ name: 'Плов домашний', parts: PARTS, cookedGrams: 2500 }, { id: 'd1', now });
  assert.equal(dish.kind, 'dish');
  assert.equal(dish.kcal, 152.3);
  assert.equal(dish.grams, 2500);
  assert.equal(dish.cookedGrams, 2500);
  PARTS[0].grams = 999; // правка исходного списка не меняет сохранённое блюдо
  assert.equal(dish.parts[0].grams, 500);
  PARTS[0].grams = 500;

  const entry = makeEntry({ product: dish, grams: 300, now, id: 'e1' });
  assert.equal(entry.kcal, 456.9);
  assert.equal(entry.protein, 16.5);
  assert.deepEqual(entry.per100, { kcal: 152.3, protein: 5.5, fat: 6.7, carbs: 17 });

  const prices = {
    rice: makePackPrice({ price: 600, amount: 1000 }),
    beef: makePackPrice({ price: 3500, amount: 1000 }),
    carrot: makePackPrice({ price: 200, amount: 1000 }),
    oil: makePackPrice({ price: 1000, amount: 1000 })
  };
  const r = priceRate(dish, { prices });
  assert.equal(r.cost, 300 + 1750 + 60 + 100);
  assert.deepEqual(r.missing, []);
  assert.equal(costFor(r.rate, 300), 265); // 2210 × 300 / 2500 = 265,2

  // Свои продукты ищутся вместе с базой, при равенстве - выше базы.
  const base = [{ id: 'u1', name: 'Плов с курицей' }];
  assert.deepEqual(searchProducts([dish, ...base], 'плов').map(p => p.id), ['d1', 'u1']);
});

test('порции блюда: одна порция и всё блюдо, граммы остаются', () => {
  assert.deepEqual(dishUnits(1000, 4), [{ label: 'порция', g: 250 }, { label: 'блюдо', g: 1000 }]);
  assert.deepEqual(dishUnits(300, 1), [{ label: 'порция', g: 300 }]);
  assert.deepEqual(dishUnits(1000, null), []);
});

test('порций в блюде - целое от 1 до 100 или пусто', () => {
  const parts = [{ name: 'Рис', grams: 100, per100: { kcal: 300, protein: 7, fat: 1, carbs: 70 } }];
  const check = servings => validateDish({ name: 'Плов дома', parts, cookedGrams: null, servings });
  for (const ok of [null, 1, 4, 100]) assert.ok(check(ok).ok, String(ok));
  for (const bad of [0, 2.5, 101, -1, NaN]) assert.ok(check(bad).errors.servings, String(bad));
});
