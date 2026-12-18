// Автотесты базы продуктов (app/js/products.js, собрана из USDA скриптом tools/build-products.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS, SOURCE } from '../app/js/products.js';
import { searchProducts } from '../app/js/food.js';

const byName = name => PRODUCTS.find(p => p.name === name);

test('в базе больше 150 продуктов, номера и названия не повторяются', () => {
  assert.ok(PRODUCTS.length > 150, `всего ${PRODUCTS.length}`);
  assert.equal(new Set(PRODUCTS.map(p => p.id)).size, PRODUCTS.length);
  assert.equal(new Set(PRODUCTS.map(p => p.name)).size, PRODUCTS.length);
});

test('у каждого продукта есть источник и все цифры', () => {
  assert.equal(SOURCE.name, 'USDA FoodData Central');
  for (const p of PRODUCTS) {
    assert.ok(Number.isInteger(p.fdc) && p.id === `u${p.fdc}`, p.name);
    assert.ok(p.usda, p.name);
    for (const k of ['kcal', 'protein', 'fat', 'carbs']) {
      assert.ok(Number.isFinite(p[k]) && p[k] >= 0, `${p.name}: ${k}`);
    }
    assert.ok(p.protein + p.fat + p.carbs <= 100.5, `${p.name}: БЖУ больше 100 г на 100 г`);
    for (const u of p.units ?? []) assert.ok(u.g > 0 && u.label, `${p.name}: ${u.label}`);
  }
});

// Калории должны сходиться с белками, жирами и углеводами (4, 9 и 4 ккал на грамм).
// Точного равенства нет: USDA считает по своим коэффициентам (у лимона, орехов, сухофруктов они ниже).
// Допуск - 20 ккал или 20%. Перепутанные белок и жир дали бы разрыв в сотни ккал.
test('калории сходятся с БЖУ', () => {
  for (const p of PRODUCTS) {
    const est = 4 * p.protein + 9 * p.fat + 4 * p.carbs;
    assert.ok(Math.abs(p.kcal - est) <= Math.max(20, p.kcal * 0.2), `${p.name}: ${p.kcal} ккал, по БЖУ ${est.toFixed(0)}`);
  }
});

test('выборочно: цифры совпадают с таблицей USDA', () => {
  assert.deepEqual(
    (({ kcal, protein, fat, carbs, fdc }) => ({ kcal, protein, fat, carbs, fdc }))(byName('Гречка варёная')),
    { kcal: 92, protein: 3.4, fat: 0.6, carbs: 19.9, fdc: 170686 }
  );
  assert.equal(byName('Курица, грудка запечённая').kcal, 165);
  assert.equal(byName('Банан').kcal, 89);
  assert.deepEqual(byName('Яйцо куриное сырое').units[0], { label: 'шт (крупное)', g: 50 });
  assert.deepEqual(byName('Хлеб белый').units[0], { label: 'ломтик', g: 29 });
});

test('обычные слова находят нужное', () => {
  const first = q => searchProducts(PRODUCTS, q)[0]?.name;
  assert.equal(first('гречка'), 'Гречка варёная');
  assert.equal(first('рис'), 'Рис белый варёный');
  assert.equal(first('банан'), 'Банан');
  assert.equal(first('яйца'), 'Яйцо куриное сырое');
  assert.equal(first('картошка'), 'Картофель варёный');
  assert.equal(first('творог'), 'Творог обезжиренный');
  assert.ok(searchProducts(PRODUCTS, 'курица').some(p => p.name === 'Курица, грудка запечённая'));
  assert.ok(searchProducts(PRODUCTS, 'кфс').length >= 5);
});
