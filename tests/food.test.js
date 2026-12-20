// Автотесты записи еды: поиск, порции, «как в прошлый раз», недавнее.
// Продукты и записи здесь вымышленные (кроме цифр гречки - они из USDA, № 170686).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPortion, findProduct, isCookedGrain, lastPortion, makeEntry, makeQuickEntry, missingNote, normalize,
  nutrientsFor, parseQuery, portionFromAmount, portionText, recentProductIds, recentQuick, searchFood,
  searchProducts, stepAmount, updateEntry, validatePortion, validateQuick
} from '../app/js/food.js';
import { daySummary } from '../app/js/day.js';
import { PRODUCTS } from '../app/js/products.js';

const P = [
  { id: 'a', name: 'Гречка варёная', alias: 'гречневая каша', kcal: 92, protein: 3.4, fat: 0.6, carbs: 19.9 },
  { id: 'b', name: 'Куриная грудка запечённая', alias: 'курица филе', kcal: 165, protein: 31, fat: 3.6, carbs: 0 },
  { id: 'c', name: 'Курица с кожей, запечённая', kcal: 239, protein: 27.3, fat: 13.6, carbs: 0 },
  { id: 'd', name: 'Банан', kcal: 89, protein: 1.1, fat: 0.3, carbs: 22.8, units: [{ label: 'шт (средний)', g: 118 }] },
  { id: 'e', name: 'Яйцо куриное сырое', alias: 'яйца', kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, units: [{ label: 'шт (крупное)', g: 50 }] }
];
const ids = list => list.map(p => p.id);
const at = (d, h, m) => new Date(2026, 11, d, h, m);

test('normalize: строчные, ё = е, без знаков', () => {
  assert.equal(normalize('  Ёжик, «Йогурт»! 2,5% '), 'ежик йогурт 2 5%');
  assert.equal(normalize(null), '');
});

test('поиск: начало слова, доп. слова, окончания', () => {
  assert.deepEqual(ids(searchProducts(P, 'греч')), ['a']);
  assert.deepEqual(ids(searchProducts(P, 'каша')), ['a']);
  assert.deepEqual(ids(searchProducts(P, 'бананы')), ['d']);
  assert.deepEqual(ids(searchProducts(P, 'яйца')), ['e']);
  assert.deepEqual(ids(searchProducts(P, 'ГРЕЧКА')), ['a']);
});

test('поиск: все слова запроса должны найтись', () => {
  assert.deepEqual(ids(searchProducts(P, 'кур гр')), ['b']);
  assert.deepEqual(ids(searchProducts(P, 'курица банан')), []);
});

test('поиск: первое слово названия выше, при равенстве - порядок в базе', () => {
  assert.deepEqual(ids(searchProducts(P, 'курица')), ['c', 'b']);
  // «кур» - начало слова «куриное», поэтому яйцо тоже подходит, но ниже всех.
  assert.deepEqual(ids(searchProducts(P, 'кур')), ['b', 'c', 'e']);
});

test('поиск: избранное и недавнее поднимаются выше', () => {
  assert.deepEqual(ids(searchProducts(P, 'курица', { favorites: ['b'] })), ['b', 'c']);
  assert.deepEqual(ids(searchProducts(P, 'кур', { recent: ['c'] })), ['c', 'b', 'e']);
});

test('поиск: пустой запрос и нет совпадений', () => {
  assert.deepEqual(searchProducts(P, '   '), []);
  assert.deepEqual(searchProducts(P, 'плов'), []);
});

test('поиск: короткая основа не цепляет чужие слова', () => {
  const extra = [...P, { id: 'f', name: 'Йогурт греческий', kcal: 59, protein: 10.2, fat: 0.4, carbs: 3.6 }];
  assert.deepEqual(ids(searchProducts(extra, 'гречка')), ['a']);
});

test('калории порции: цифры на 100 г × граммы', () => {
  assert.deepEqual(nutrientsFor(P[0], 200), { kcal: 184, protein: 6.8, fat: 1.2, carbs: 39.8 });
  assert.deepEqual(nutrientsFor(P[0], 0), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
});

test('запись в штуках: 2 яйца по 50 г = 100 г', () => {
  const e = makeEntry({ product: P[4], unit: P[4].units[0], count: 2, now: at(18, 13, 5), id: 'x1' });
  assert.equal(e.date, '2026-12-18');
  assert.equal(e.time, '13:05');
  assert.equal(e.grams, 100);
  assert.equal(e.kcal, 143);
  assert.equal(e.protein, 12.6);
  assert.deepEqual(e.per100, { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7 });
  assert.equal(e.price, null);
  assert.equal(portionText(e), '2 шт (крупное) · 100 г');
});

test('запись в граммах и своё время', () => {
  const e = makeEntry({ product: P[0], grams: 250, time: '19:40', now: at(18, 21, 0), id: 'x2' });
  assert.equal(e.time, '19:40');
  assert.equal(e.kcal, 230);
  assert.equal(e.unit, null);
  assert.equal(portionText(e), '250 г');
});

test('половина штуки', () => {
  const e = makeEntry({ product: P[3], unit: P[3].units[0], count: 0.5, now: at(18, 10, 0), id: 'x3' });
  assert.equal(e.grams, 59);
  assert.equal(portionText(e), '0,5 шт (средний) · 59 г');
});

test('правка записи пересчитывает калории и не трогает дату', () => {
  const e = makeEntry({ product: P[0], grams: 200, now: at(18, 13, 0), id: 'x4' });
  const u = updateEntry(e, { grams: 300, time: '14:00' });
  assert.equal(u.id, 'x4');
  assert.equal(u.date, e.date);
  assert.equal(u.createdAt, e.createdAt);
  assert.equal(u.time, '14:00');
  assert.equal(u.kcal, 276);
  // Правка считает по цифрам, сохранённым в записи, даже если в базе их поменяли.
  const u2 = updateEntry({ ...e, per100: { kcal: 100, protein: 1, fat: 1, carbs: 1 } }, { grams: 50 });
  assert.equal(u2.kcal, 50);
});

test('как в прошлый раз: берётся самая новая запись продукта', () => {
  const entries = [
    makeEntry({ product: P[0], grams: 180, now: at(16, 13, 0), id: '1' }),
    makeEntry({ product: P[0], grams: 220, now: at(17, 13, 0), id: '2' }),
    makeEntry({ product: P[1], grams: 150, now: at(18, 13, 0), id: '3' })
  ];
  assert.deepEqual(lastPortion(entries, 'a'), { unit: null, count: null, grams: 220 });
  assert.equal(lastPortion(entries, 'd'), null);
  assert.deepEqual(defaultPortion(P[0], entries), { unit: null, count: null, grams: 220 });
});

test('порция по умолчанию: 1 штука, иначе 100 г', () => {
  assert.deepEqual(defaultPortion(P[3], []), { unit: P[3].units[0], count: 1, grams: 118 });
  assert.deepEqual(defaultPortion(P[0], []), { unit: null, count: null, grams: 100 });
});

test('прошлая штука пропала из базы - порция в граммах', () => {
  const old = makeEntry({ product: P[3], unit: { label: 'гроздь', g: 400 }, count: 1, now: at(17, 9, 0), id: '9' });
  assert.deepEqual(defaultPortion(P[3], [old]), { unit: null, count: null, grams: 400 });
});

test('недавнее: разные продукты, сначала новые', () => {
  const entries = [
    makeEntry({ product: P[0], grams: 200, now: at(16, 13, 0), id: '1' }),
    makeEntry({ product: P[1], grams: 150, now: at(17, 13, 0), id: '2' }),
    makeEntry({ product: P[0], grams: 200, now: at(18, 13, 0), id: '3' }),
    makeEntry({ product: P[3], grams: 118, now: at(18, 16, 0), id: '4' })
  ];
  assert.deepEqual(recentProductIds(entries), ['d', 'a', 'b']);
  assert.deepEqual(recentProductIds(entries, 2), ['d', 'a']);
  assert.deepEqual(recentProductIds([]), []);
});

test('проверка порции', () => {
  assert.equal(validatePortion({ unit: null, grams: 150 }).ok, true);
  assert.equal(validatePortion({ unit: null, grams: 0 }).ok, false);
  assert.equal(validatePortion({ unit: null, grams: NaN }).ok, false);
  assert.equal(validatePortion({ unit: null, grams: 6000 }).ok, false);
  assert.equal(validatePortion({ unit: P[3].units[0], count: 0.5 }).ok, true);
  assert.equal(validatePortion({ unit: P[3].units[0], count: 0 }).ok, false);
  assert.equal(validatePortion({ unit: P[3].units[0], count: 101 }).ok, false);
});

test('порция в штуках проверяется по итоговому весу', () => {
  const piece = { label: 'шт', g: 50 };
  assert.equal(validatePortion({ unit: piece, count: 0.0001 }).ok, false);   // округлилось бы в 0 г
  assert.equal(validatePortion({ unit: piece, count: 0.02 }).ok, true);      // ровно 1 г
  assert.equal(validatePortion({ unit: { label: 'шт', g: 100 }, count: 51 }).ok, false); // 5100 г
  assert.equal(validatePortion({ unit: { label: 'шт', g: 100 }, count: 50 }).ok, true);
  assert.equal(validatePortion({ unit: null, grams: 0.5 }).ok, false);
  assert.match(validatePortion({ unit: { label: 'шт', g: 100 }, count: 51 }).error, /от 1 до 5000 г/);
});

test('«+» не выходит за самую большую порцию', () => {
  assert.equal(stepAmount(100, 1), 110);
  assert.equal(stepAmount(4995, 1), 5000);
  assert.equal(stepAmount(5000, 1), 5000);
  assert.equal(stepAmount(100, -1), 90);
  assert.equal(stepAmount(5, -1), 5);
  assert.equal(stepAmount(100, 1, { label: 'шт', g: 5 }), 100);   // не больше 100 штук
  assert.equal(stepAmount(10, 1, { label: 'шт', g: 500 }), 10);   // не больше 5000 г
  assert.equal(stepAmount(1, -1, { label: 'шт', g: 50 }), 0.5);
  assert.equal(stepAmount(0.5, 1, { label: 'шт', g: 50 }), 1);
});

test('поправили вес штуки - новая порция по новому весу, прошлые записи не меняются', () => {
  const was = { id: 'own', name: 'Сырок', kcal: 400, protein: 8, fat: 26, carbs: 33, units: [{ label: 'шт', g: 50 }] };
  const old = makeEntry({ product: was, unit: was.units[0], count: 2, now: at(17, 9, 0), id: 'o' });
  const now = { ...was, units: [{ label: 'шт', g: 80 }] };
  assert.deepEqual(defaultPortion(now, [old]), { unit: { label: 'шт', g: 80 }, count: 2, grams: 160 });
  assert.equal(old.grams, 100);
  assert.equal(old.unit.g, 50);
});

test('продукт из базы, а если его там нет - из записи', () => {
  assert.equal(findProduct('a', P, []).name, 'Гречка варёная');
  const gone = makeEntry({ product: { id: 'z', name: 'Старый продукт', kcal: 50, protein: 1, fat: 2, carbs: 3 }, grams: 100, now: at(18, 8, 0), id: 'q' });
  assert.deepEqual(findProduct('z', P, [gone]), { id: 'z', name: 'Старый продукт', kcal: 50, protein: 1, fat: 2, carbs: 3, units: [] });
  assert.equal(findProduct('nope', P, []), null);
});

test('записи складываются в итог дня', () => {
  const entries = [
    makeEntry({ product: P[0], grams: 200, now: at(18, 13, 0), id: '1' }),
    makeEntry({ product: P[4], unit: P[4].units[0], count: 2, now: at(18, 9, 0), id: '2' }),
    makeEntry({ product: P[1], grams: 150, now: at(17, 19, 0), id: '3' })
  ];
  const day = daySummary(entries, '2026-12-18');
  assert.deepEqual(day.items.map(e => e.id), ['2', '1']);
  assert.equal(day.kcal, 184 + 143);
  assert.equal(Math.round(day.protein * 10) / 10, 6.8 + 12.6);
  assert.equal(day.money, 0);
});

test('запись на выбранный день: дата из выбора, время и порядок создания - настоящие', () => {
  const e = makeEntry({ product: P[0], grams: 100, date: '2026-12-15', now: at(18, 9, 30), id: 'p1' });
  assert.equal(e.date, '2026-12-15');
  assert.equal(e.time, '09:30');
  assert.equal(e.createdAt, at(18, 9, 30).toISOString());
  assert.equal(makeEntry({ product: P[0], grams: 100, date: '', now: at(18, 9, 30), id: 'p2' }).date, '2026-12-18');
});

test('при правке записи день можно поменять, а без него - остаётся', () => {
  const e = makeEntry({ product: P[0], grams: 100, now: at(18, 9, 0), id: 'p3' });
  assert.equal(updateEntry(e, { grams: 100, date: '2026-12-16' }).date, '2026-12-16');
  assert.equal(updateEntry(e, { grams: 200 }).date, '2026-12-18');
});

test('подсказка про сухую крупу - только для варёных круп, макарон и бобовых', () => {
  for (const name of ['Гречка варёная', 'Рис белый варёный', 'Макароны варёные', 'Овсянка на воде', 'Манная каша на воде', 'Фасоль красная варёная', 'Нут варёный', 'Рис отварной']) {
    assert.equal(isCookedGrain(name), true, name);
  }
  for (const name of ['Яйцо куриное варёное', 'Курица грудка варёная', 'Колбаса варёная', 'Варенье', 'Вареники с картофелем', 'Картофель варёный', 'Гречка сухая', 'Макароны сухие', 'Рисовая бумага']) {
    assert.equal(isCookedGrain(name), false, name);
  }
});

const names = (q, options) => searchProducts(PRODUCTS, q, options).map(p => p.name);
const byName = n => PRODUCTS.find(p => p.name === n);

test('«сырок» не выдаёт салями, сырой фарш и блюда «с сыром»', () => {
  assert.deepEqual(names('сырок'), []);
  assert.ok(names('сыр')[0].startsWith('Сыр '));
  // Свой сырок находится как обычно.
  const own = { id: 'own', name: 'Сырок глазированный', kcal: 400, protein: 8, fat: 26, carbs: 33 };
  assert.deepEqual(searchProducts([own, ...PRODUCTS], 'сырок').map(p => p.name), ['Сырок глазированный']);
});

test('свежий огурец выше солёных, даже если солёные в избранном', () => {
  const salted = byName('Огурцы солёные').id;
  assert.equal(names('огурцы')[0], 'Огурец');
  assert.equal(names('огурцы', { favorites: [salted], recent: [salted] })[0], 'Огурец');
  assert.equal(names('огурцы солёные')[0], 'Огурцы солёные');
});

test('избранное не обгоняет более точное совпадение', () => {
  const fav = n => ({ favorites: [byName(n).id] });
  assert.ok(names('сыр', fav('Вареники с картошкой или сыром'))[0].startsWith('Сыр '));
  assert.ok(names('молоко', fav('Картофельное пюре на молоке'))[0].startsWith('Молоко'));
});

test('добавка в названии («с картошкой») не выше самого продукта', () => {
  assert.equal(names('картошка')[0], 'Картофель варёный');
  assert.equal(names('молоко')[0], 'Молоко 3,2%');
});

test('опечатки и переставленные буквы, без посторонних продуктов', () => {
  for (const q of ['грчека', 'гречкп', 'гречак']) {
    const found = names(q);
    assert.ok(found.length && found.every(n => n.startsWith('Гречка')), q);
  }
  assert.ok(names('курциа')[0].startsWith('Курица'));
  assert.equal(names('банна')[0], 'Банан');
  assert.equal(names('моркоь')[0], 'Морковь');
  // Того, чего в базе нет, опечатками не подменяем.
  for (const q of ['шаурма', 'плов', 'борщ', 'донер', 'пельмени', 'самса', 'кофе с молоком']) assert.deepEqual(names(q), [], q);
});

test('количество в запросе', () => {
  const cases = [
    ['гречка 200', 'гречка', 200, null],
    ['гречка 200 г', 'гречка', 200, 'g'],
    ['200 г гречки', 'гречки', 200, 'g'],
    ['200г гречки', 'гречки', 200, 'g'],
    ['2 яйца', 'яйца', 2, null],
    ['яйца 2 шт', 'яйца', 2, 'pcs'],
    ['банан 1 шт', 'банан', 1, 'pcs'],
    ['молоко 250 мл', 'молоко', 250, 'g'],
    ['мясо 0,5 кг', 'мясо', 500, 'g']
  ];
  for (const [q, text, value, unit] of cases) assert.deepEqual(parseQuery(q), { text, amount: { value, unit } }, q);
  // Проценты жирности, одно число и число в середине - не количество.
  for (const q of ['молоко 2,5%', 'молоко 3,2%', 'молоко 3,2', '200', 'фарш 80 20 сырой']) assert.equal(parseQuery(q).amount, null, q);
});

test('число из названия не принимаем за количество', () => {
  const fat = searchFood(PRODUCTS, 'сметана 20');
  assert.equal(fat.amount, null);
  assert.equal(fat.list[0].name, 'Сметана около 20%');
  assert.deepEqual(searchFood(PRODUCTS, 'сметана 20 г').amount, { value: 20, unit: 'g' });
  assert.equal(searchFood(PRODUCTS, '200 г гречки').list[0].name, 'Гречка варёная');
});

test('порция по количеству: штуки и граммы', () => {
  const egg = byName('Яйцо куриное сырое');
  assert.deepEqual(portionFromAmount(egg, { value: 2, unit: null }), { unit: egg.units[0], count: 2, grams: 100 });
  assert.deepEqual(portionFromAmount(egg, { value: 150, unit: null }), { unit: null, count: null, grams: 150 });
  assert.equal(portionFromAmount(byName('Банан'), { value: 1, unit: 'pcs' }).grams, 118);
  // «6 шт» наггетсов - одна порция из базы.
  const nuggets = byName('Наггетсы куриные');
  assert.deepEqual(portionFromAmount(nuggets, { value: 6, unit: 'pcs' }), { unit: nuggets.units[0], count: 1, grams: 96 });
  // У гречки штук нет - берём обычную порцию.
  assert.equal(portionFromAmount(byName('Гречка варёная'), { value: 2, unit: 'pcs' }), null);
  assert.equal(portionFromAmount(egg, null), null);
});

test('быстрая запись: хватает калорий или цены, пустую не сохраняем', () => {
  assert.ok(validateQuick({ name: 'Шаурма', price: 1200 }).ok);
  assert.ok(validateQuick({ name: 'Шаурма', kcal: 600 }).ok);
  assert.ok(validateQuick({ name: 'Вода', kcal: 0 }).ok);
  assert.ok(validateQuick({ name: 'Шаурма' }).errors.empty);
  assert.ok(validateQuick({ name: 'Шаурма', protein: 20 }).errors.empty);
  assert.ok(validateQuick({ name: '  ', kcal: 100 }).errors.name);
  assert.ok(validateQuick({ name: 'x', kcal: -1 }).errors.kcal);
  assert.ok(validateQuick({ name: 'x', kcal: NaN }).errors.kcal);
  assert.ok(validateQuick({ name: 'x', kcal: 100, fat: NaN }).errors.fat);
  assert.ok(validateQuick({ name: 'x', kcal: 100, grams: 0 }).errors.grams);
});

test('быстрая запись: неизвестное - null, а не ноль; правка сохраняет id', () => {
  const now = new Date(2026, 11, 20, 13, 5);
  const e = makeQuickEntry({ name: '  Шаурма  ', price: 1200, now, id: 'q1' });
  assert.deepEqual(
    [e.name, e.kcal, e.protein, e.fat, e.carbs, e.grams, e.price, e.date, e.time, e.quick],
    ['Шаурма', null, null, null, null, null, 1200, '2026-12-20', '13:05', true]
  );
  assert.equal(e.productId, undefined);
  assert.equal(portionText(e), '');
  const later = makeQuickEntry({ name: 'Шаурма', kcal: 650, price: 1200, date: '2026-12-19', old: e, now: new Date(2026, 11, 21) });
  assert.deepEqual([later.id, later.date, later.time, later.createdAt, later.kcal], ['q1', '2026-12-19', '13:05', e.createdAt, 650]);
});

test('быстрая запись: чего не хватает и что повторить', () => {
  assert.equal(missingNote({ kcal: null }), 'только цена');
  assert.equal(missingNote({ kcal: 500, protein: null, fat: null, carbs: null }), 'без БЖУ');
  assert.equal(missingNote({ kcal: 500, protein: 20, fat: null, carbs: null }), 'БЖУ не все');
  assert.equal(missingNote({ kcal: 500, protein: 0, fat: 0, carbs: 0 }), '');
  const q = (id, name, createdAt, date = '2026-12-20') => ({ id, name, createdAt, date, time: '13:00', quick: true, kcal: 1 });
  const list = [q('1', 'Шаурма', 'a'), q('2', 'Кофе с молоком', 'b'), q('3', 'шаурма ', 'c'), { id: '4', name: 'Гречка', date: '2026-12-20', createdAt: 'd' }];
  assert.deepEqual(recentQuick(list).map(e => e.id), ['3', '2']);
  assert.deepEqual(recentQuick(list, 'коф').map(e => e.id), ['2']);
  assert.deepEqual(recentProductIds(list.slice(0, 3)), []);
});

test('итоги дня с быстрыми записями', () => {
  const day = daySummary([
    { date: '2026-12-20', kcal: 500, protein: 20, fat: 10, carbs: 60, price: null },
    { date: '2026-12-20', kcal: null, protein: null, fat: null, carbs: null, price: 1200 },
    { date: '2026-12-20', kcal: 300, protein: null, fat: null, carbs: null, price: 400 }
  ], '2026-12-20');
  assert.deepEqual([day.kcal, day.protein, day.money, day.counted, day.noKcal, day.noMacros, day.priced], [800, 20, 1600, 2, 1, 2, 2]);
});

test('порции своего блюда пишутся по-русски', () => {
  const text = (count, label) => portionText({ unit: { label, g: 100 }, count, grams: 100 * count });
  assert.equal(text(1, 'порция'), '1 порция · 100 г');
  assert.equal(text(2, 'порция'), '2 порции · 200 г');
  assert.equal(text(0.5, 'порция'), '0,5 порции · 50 г');
  assert.equal(text(5, 'порция'), '5 порций · 500 г');
  assert.equal(text(11, 'порция'), `11 порций · ${(1100).toLocaleString('ru-RU')} г`);
  assert.equal(text(1, 'блюдо'), 'всё блюдо · 100 г');
  assert.equal(text(2, 'блюдо'), '2 блюда · 200 г');
  assert.equal(text(2, 'шт'), '2 шт · 200 г');
});
