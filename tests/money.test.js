// Автотесты денег: цена упаковки -> стоимость порции, блюдо, цена по умолчанию, неделя.
// Продукты, цены и записи здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  costFor, dishCost, makePackPrice, packRate, perDayLeft, priceRate, usesMoney, validatePackPrice, validatePrice, repackPieces
} from '../app/js/money.js';
import { makeEntry, updateEntry } from '../app/js/food.js';
import { daySummary, remaining, weekSpent } from '../app/js/day.js';

const at = (d, h = 12, m = 0) => new Date(2026, 11, d, h, m);
const EGG = { label: 'шт', g: 50 };

test('деньги показываем только тем, кто задал бюджет или записал цену', () => {
  assert.equal(usesMoney([], null), false);
  assert.equal(usesMoney([{ price: null }, {}], undefined), false);
  assert.equal(usesMoney([], 15000), true);
  assert.equal(usesMoney([], 0), true);
  assert.equal(usesMoney([{ price: null }, { price: 0 }], null), true);
});

test('цена упаковки в граммах и в штуках, с датой ввода', () => {
  assert.deepEqual(makePackPrice({ price: 900, amount: 800, now: at(17) }),
    { price: 900, grams: 800, count: null, unit: null, date: '2026-12-17' });
  assert.deepEqual(makePackPrice({ price: 1100, amount: 10, unit: EGG, now: at(17) }),
    { price: 1100, grams: 500, count: 10, unit: { label: 'шт', g: 50 }, date: '2026-12-17' });
});

test('стоимость порции: цена упаковки / вес × порция, тенге целыми', () => {
  const rate = packRate(makePackPrice({ price: 900, amount: 800 }));
  assert.equal(costFor(rate, 200), 225);
  assert.equal(costFor(rate, 800), 900);
  assert.equal(costFor(packRate({ price: 1000, grams: 300 }), 100), 333);
  // 2 яйца из десятка за 1100 ₸ = 220 ₸
  assert.equal(costFor(packRate(makePackPrice({ price: 1100, amount: 10, unit: EGG })), 100), 220);
  assert.equal(costFor(null, 200), null);
  assert.equal(packRate(undefined), null);
  assert.equal(packRate({ price: 500, grams: 0 }), null);
});

test('проверка цены упаковки', () => {
  assert.equal(validatePackPrice({ price: 900, amount: 800 }).ok, true);
  assert.equal(validatePackPrice({ price: 1100, amount: 10, unit: EGG }).ok, true);
  assert.ok(validatePackPrice({ price: 0, amount: 800 }).errors.packPrice);
  assert.ok(validatePackPrice({ price: null, amount: 800 }).errors.packPrice);
  assert.ok(validatePackPrice({ price: 900, amount: 0 }).errors.packAmount);
  assert.ok(validatePackPrice({ price: 900, amount: 2000, unit: EGG }).errors.packAmount);
  assert.ok(validatePackPrice({ price: 900, amount: NaN }).errors.packAmount);
});

test('цена, вписанная руками: пусто - без цены, 0 - можно', () => {
  assert.equal(validatePrice(null).ok, true);
  assert.equal(validatePrice(0).ok, true);
  assert.equal(validatePrice(3500).ok, true);
  assert.equal(validatePrice(-1).ok, false);
  assert.equal(validatePrice(NaN).ok, false);
  assert.equal(validatePrice(5000000).ok, false);
});

const PARTS = [
  { productId: 'rice', name: 'Рис', grams: 500 },
  { productId: 'beef', name: 'Говядина', grams: 500 },
  { productId: 'salt', name: 'Соль', grams: 10 }
];

test('стоимость блюда по ценам продуктов, без цены - перечислены', () => {
  const rates = { rice: 600 / 1000, beef: 3500 / 1000 };
  const res = dishCost(PARTS, id => rates[id] ?? null);
  assert.equal(res.cost, 300 + 1750);
  assert.deepEqual(res.missing, ['Соль']);
  assert.deepEqual(dishCost(PARTS, () => null), { cost: null, missing: ['Рис', 'Говядина', 'Соль'] });
});

test('цена по умолчанию: упаковка, потом блюдо, потом как в прошлый раз', () => {
  const prices = {
    grain: makePackPrice({ price: 900, amount: 800, now: at(15) }),
    rice: makePackPrice({ price: 600, amount: 1000 }),
    beef: makePackPrice({ price: 3500, amount: 1000 })
  };
  const entries = [
    { productId: 'burger', price: 1500, grams: 250, createdAt: at(10).toISOString() },
    { productId: 'burger', price: 1800, grams: 300, createdAt: at(12).toISOString() },
    { productId: 'grain', price: 100, grams: 100, createdAt: at(16).toISOString() }
  ];
  const ctx = { prices, entries };

  const pack = priceRate({ id: 'grain' }, ctx);
  assert.equal(pack.from, 'pack');
  assert.equal(pack.pack.date, '2026-12-15');
  assert.equal(costFor(pack.rate, 200), 225);

  // Цены есть у всех продуктов - стоимость блюда считается.
  const dish = priceRate({ id: 'plov', kind: 'dish', grams: 2000, parts: PARTS.slice(0, 2) }, ctx);
  assert.equal(dish.from, 'dish');
  assert.equal(dish.cost, 2050);
  assert.deepEqual(dish.missing, []);
  assert.equal(costFor(dish.rate, 350), 359); // 2050 × 350 / 2000 = 358,75

  // У соли цены нет - часть стоимости за всю не выдаём.
  const partial = priceRate({ id: 'plov', kind: 'dish', grams: 2000, parts: PARTS }, ctx);
  assert.equal(partial.rate, null);
  assert.equal(partial.from, null);
  assert.deepEqual(partial.partial, { cost: 2050, total: 2000, missing: ['Соль'] });
  assert.equal(costFor(partial.rate, 350), null);
  // Зато «как в прошлый раз» работает.
  const again = priceRate({ id: 'plov', kind: 'dish', grams: 2000, parts: PARTS },
    { prices, entries: [{ productId: 'plov', price: 700, grams: 350, createdAt: at(14).toISOString() }] });
  assert.equal(again.from, 'last');
  assert.equal(costFor(again.rate, 350), 700);

  const last = priceRate({ id: 'burger' }, ctx);
  assert.equal(last.from, 'last');
  assert.equal(costFor(last.rate, 300), 1800);
  assert.equal(costFor(last.rate, 150), 900);

  assert.deepEqual(priceRate({ id: 'tea' }, ctx), { rate: null, from: null });
  // У блюда без цен продуктов - как в прошлый раз или ничего.
  assert.equal(priceRate({ id: 'soup', kind: 'dish', grams: 1000, parts: [{ productId: 'x', name: 'X', grams: 1000 }] }, ctx).rate, null);
});

test('запись с ценой, правка цены, итоги дня и недели', () => {
  const product = { id: 'grain', name: 'Крупа', kcal: 100, protein: 3, fat: 1, carbs: 20 };
  const a = makeEntry({ product, grams: 200, price: 225, now: at(17, 13), id: '1' });
  assert.equal(a.price, 225);
  assert.equal(makeEntry({ product, grams: 200, now: at(17), id: '2' }).price, null);
  assert.equal(makeEntry({ product, grams: 200, price: NaN, now: at(17), id: '3' }).price, null);

  assert.equal(updateEntry(a, { grams: 300 }).price, 225); // цену не трогали - осталась
  assert.equal(updateEntry(a, { grams: 300, price: 338 }).price, 338);
  assert.equal(updateEntry(a, { grams: 300, price: null }).price, null);

  const entries = [
    a,
    makeEntry({ product, grams: 100, price: 3500, now: at(18, 20), id: '4' }), // пятница, доставка
    makeEntry({ product, grams: 100, now: at(18, 21), id: '5' }), // без цены
    makeEntry({ product, grams: 100, price: 9999, now: at(13), id: '6' }) // прошлая неделя
  ];
  assert.equal(daySummary(entries, '2026-12-17').money, 225);
  assert.equal(weekSpent(entries, '2026-12-17'), 3725);
  assert.equal(remaining({ norm: { kcal: 2000, protein: 100 }, day: daySummary(entries, '2026-12-17'), budgetWeek: 25000, spentWeek: 3725 }).money, 21275);
});

test('бюджет на оставшиеся дни: поровну и без перебора', () => {
  assert.equal(perDayLeft(21000, 6000, 5), 3000);
  assert.equal(perDayLeft(21000, 6001, 5), 2999);   // округляем вниз, чтобы не выйти за бюджет
  assert.equal(perDayLeft(21000, 21000, 3), 0);
  assert.equal(perDayLeft(21000, 25000, 3), null);  // уже сверх - дневной остаток не показываем
  assert.equal(perDayLeft(null, 100, 3), null);
  assert.equal(perDayLeft(21000, 100, 0), null);
});

test('поправили вес штуки - упаковка в штуках пересчитывается, цена и дата те же', () => {
  const rec = { price: 700, grams: 500, count: 10, unit: { label: 'шт', g: 50 }, date: '2026-12-19' };
  assert.deepEqual(repackPieces(rec, [{ label: 'шт', g: 80 }]), { price: 700, grams: 800, count: 10, unit: { label: 'шт', g: 80 }, date: '2026-12-19' });
  assert.equal(repackPieces(rec, [{ label: 'шт', g: 50 }]), rec);
  assert.equal(repackPieces(rec, []), rec);                                  // вес штуки убрали
  const grams = { price: 900, grams: 800, count: null, unit: null, date: '2026-12-19' };
  assert.equal(repackPieces(grams, [{ label: 'шт', g: 80 }]), grams);
});
