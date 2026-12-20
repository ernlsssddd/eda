// Автотесты копии в файл и восстановления. Запуск: node --test
// Все данные здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_FORMAT, backupFileName, backupStats, makeBackup, parseBackup } from '../app/js/backup.js';
import { makeEntry } from '../app/js/food.js';
import { makeCustomProduct, makeDish, makePart } from '../app/js/custom.js';
import { makePackPrice } from '../app/js/money.js';

const sample = () => ({
  version: 1,
  profile: { sex: 'female', age: 30, height: 165, weight: 60, activity: 'mid', goal: 'maintain', budgetWeek: 15000 },
  entries: [
    { id: 'a', date: '2026-12-15', time: '13:00', name: 'Гречка', kcal: 184, protein: 6.8, fat: 1.9, carbs: 35, price: 120 },
    { id: 'b', date: '2026-12-17', time: '19:00', name: 'Пицца', kcal: 800, protein: 30, fat: 30, carbs: 90, price: 3500 },
    { id: 'c', date: '2026-12-17', time: '21:00', name: 'Чай', kcal: 0, protein: 0, fat: 0, carbs: 0, price: null }
  ],
  favorites: ['usda-1'],
  custom: [{ id: 'own-1', kind: 'product', name: 'Сырок', kcal: 400, protein: 8, fat: 26, carbs: 33 }],
  prices: { 'usda-1': { price: 900, grams: 800, date: '2026-12-15' } },
  weights: [{ date: '2026-12-15', kg: 60.2 }]
});

test('имя файла - с датой и словом backup (такие файлы не идут в git)', () => {
  assert.equal(backupFileName(new Date(2026, 11, 17, 22, 0)), 'eda-backup-2026-12-17.json');
});

test('сохранили и восстановили - данные те же', () => {
  const data = sample();
  const text = makeBackup(data, new Date('2026-12-17T10:00:00Z'));
  const r = parseBackup(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, data);
  assert.equal(r.savedAt, '2026-12-17T10:00:00.000Z');
  assert.equal(JSON.parse(text).format, BACKUP_FORMAT);
});

test('что в копии: записи, дни, период, свои продукты, вес, цены', () => {
  assert.deepEqual(backupStats(sample()), {
    entries: 3, days: 2, first: '2026-12-15', last: '2026-12-17', custom: 1, weights: 1, prices: 1, hasProfile: true
  });
  assert.deepEqual(backupStats({}), {
    entries: 0, days: 0, first: null, last: null, custom: 0, weights: 0, prices: 0, hasProfile: false
  });
});

test('старая копия без веса - вес становится пустым списком', () => {
  const data = sample();
  delete data.weights;
  const r = parseBackup(makeBackup(data));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.weights, []);
});

test('чужой, пустой и битый файл не принимаем', () => {
  assert.equal(parseBackup('').ok, false);
  assert.equal(parseBackup('{не json').ok, false);
  assert.equal(parseBackup('[1,2,3]').ok, false);
  assert.equal(parseBackup(JSON.stringify({ entries: [] })).ok, false);
  assert.equal(parseBackup(JSON.stringify({ format: 'другое', version: 1, data: {} })).ok, false);
});

test('копия из более новой версии - просим обновить приложение', () => {
  const r = parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, data: {} }));
  assert.equal(r.ok, false);
  assert.match(r.error, /новой версии/);
});

test('повреждённые части - отказ целиком, без половины данных', () => {
  const bad = patch => {
    const data = { ...sample(), ...patch };
    return parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, data })).ok;
  };
  assert.equal(bad({ entries: 'нет' }), false);
  assert.equal(bad({ entries: [{ date: '17.12.2026', kcal: 100 }] }), false);
  assert.equal(bad({ entries: [{ date: '2026-12-17', kcal: 'сто' }] }), false);
  assert.equal(bad({ weights: [{ date: '2026-12-17', kg: null }] }), false);
  assert.equal(bad({ prices: [] }), false);
  assert.equal(bad({ profile: 'я' }), false);
  assert.equal(bad({ custom: [{ name: 'без id' }] }), false);
});

const file = data => JSON.stringify({ format: BACKUP_FORMAT, version: 1, data });

test('невозможные даты, минусы, пустые блюда и повторы id не принимаем', () => {
  const bad = patch => parseBackup(file({ ...sample(), ...patch })).ok;
  const [a] = sample().entries;
  const [own] = sample().custom;
  assert.equal(bad({}), true);
  assert.equal(bad({ entries: [{ ...a, date: '2026-02-31' }] }), false);
  assert.equal(bad({ entries: [{ ...a, date: '2026-13-01' }] }), false);
  assert.equal(bad({ entries: [{ ...a, kcal: -5 }] }), false);
  assert.equal(bad({ entries: [{ ...a, price: -1 }] }), false);
  assert.equal(bad({ entries: [{ ...a, per100: { kcal: -1, protein: 1, fat: 1, carbs: 1 } }] }), false);
  assert.equal(bad({ entries: [a, a] }), false);
  assert.equal(bad({ weights: [{ date: '2026-12-15', kg: -60 }] }), false);
  assert.equal(bad({ weights: [{ date: '2026-02-31', kg: 60 }] }), false);
  assert.equal(bad({ weights: [{ date: '2026-12-15', kg: 60 }, { date: '2026-12-15', kg: 61 }] }), false);
  assert.equal(bad({ prices: { x: { price: -900, grams: 800 } } }), false);
  assert.equal(bad({ prices: { x: { price: 900, grams: 800, date: '<img>' } } }), false);
  assert.equal(bad({ profile: { ...sample().profile, weight: -60 } }), false);
  assert.equal(bad({ custom: [own, own] }), false);
  assert.equal(bad({ custom: [{ ...own, kcal: -1 }] }), false);
  assert.equal(bad({ custom: [{ ...own, kind: 'dish', parts: [] }] }), false);
  assert.equal(bad({ favorites: [1] }), false);
});

test('пустые данные без структуры не восстанавливаем, пустое приложение с анкетой - можно', () => {
  assert.equal(parseBackup(file({})).ok, false);
  assert.equal(parseBackup(file({ version: 1 })).ok, false);
  assert.equal(parseBackup(file({ entries: [] })).ok, true);
});

test('копия из того, что пишет само приложение, восстанавливается без изменений', () => {
  const now = new Date(2026, 11, 19, 13, 0);
  const eggs = makeCustomProduct({ name: 'Яйца свои', kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, pieceGrams: 50 }, { id: 'c-1', now });
  const dish = makeDish({ name: 'Омлет', parts: [makePart(eggs, { unit: eggs.units[0], count: 2 })] }, { id: 'c-2', now });
  const data = {
    version: 1,
    introSkipped: true,
    entries: [
      makeEntry({ product: eggs, unit: eggs.units[0], count: 2, now, id: '1', price: 120 }),
      makeEntry({ product: dish, grams: 150, now, id: '2' }),
      // Такую порцию в 0 г прежняя версия могла записать из-за ошибки в штуках.
      makeEntry({ product: eggs, unit: eggs.units[0], count: 0.0001, now, id: '3' })
    ],
    favorites: ['c-1'],
    custom: [eggs, dish],
    prices: { 'c-1': makePackPrice({ price: 700, amount: 10, unit: eggs.units[0], now }) },
    weights: [{ date: '2026-12-19', kg: 70 }]
  };
  const r = parseBackup(makeBackup(data, now));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, JSON.parse(JSON.stringify(data)));
});

test('бюджет без анкеты переживает копию и не считается профилем', () => {
  const data = { ...sample(), profile: { budgetWeek: 21000 } };
  const r = parseBackup(makeBackup(data, new Date(2026, 11, 20, 12, 0)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.profile, { budgetWeek: 21000 });
  assert.equal(r.stats.hasProfile, false);
});

test('быстрая запись в копии: калорий может не быть, если есть цена', () => {
  const quick = { id: 'q', quick: true, date: '2026-12-17', time: '13:00', name: 'Шаурма', kcal: null, protein: null, fat: null, carbs: null, grams: null, price: 1200 };
  const data = sample();
  data.entries.push(quick);
  const back = parseBackup(makeBackup(data, new Date('2026-12-17T10:00:00Z')));
  assert.ok(back.ok);
  assert.equal(back.data.entries.at(-1).kcal, null);
  for (const bad of [{ ...quick, price: null }, { ...quick, kcal: '600' }, { ...quick, quick: false }]) {
    const copy = sample();
    copy.entries.push(bad);
    assert.equal(parseBackup(makeBackup(copy)).ok, false);
  }
});

test('порции блюда переживают копию, мусор вместо числа порций - отказ', () => {
  const per100 = { kcal: 100, protein: 1, fat: 1, carbs: 1 };
  const dish = servings => ({
    id: 'c-1', kind: 'dish', name: 'Суп', ...per100, servings,
    units: [{ label: 'порция', g: 250 }], parts: [{ name: 'Рис', grams: 250, per100 }]
  });
  const ok = parseBackup(makeBackup({ custom: [dish(4)] }));
  assert.ok(ok.ok);
  assert.equal(ok.data.custom[0].servings, 4);
  assert.equal(parseBackup(makeBackup({ custom: [dish('много')] })).ok, false);
});

test('каждый модуль приложения берёт только то, что другой модуль отдаёт', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../app/js/', import.meta.url);
  const src = f => readFileSync(new URL(f, dir), 'utf8');
  for (const f of readdirSync(dir)) {
    for (const m of src(f).matchAll(/^import \{([\s\S]*?)\} from '\.\/([^']+)';/gm)) {
      for (const name of m[1].split(',').map(s => s.trim()).filter(Boolean)) {
        assert.match(src(m[2]), new RegExp(`^export (async )?(const|let|function) ${name}(?![\\w$])`, 'm'), `${f}: ${name} из ${m[2]}`);
      }
    }
  }
});
