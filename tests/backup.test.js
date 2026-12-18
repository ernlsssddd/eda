// Автотесты копии в файл и восстановления. Запуск: node --test
// Все данные здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_FORMAT, backupFileName, backupStats, makeBackup, parseBackup } from '../app/js/backup.js';

const sample = () => ({
  version: 1,
  profile: { sex: 'female', age: 30, height: 165, weight: 60, activity: 'mid', goal: 'maintain', budgetWeek: 15000 },
  entries: [
    { id: 'a', date: '2026-12-15', time: '13:00', name: 'Гречка', kcal: 184, protein: 6.8, fat: 1.9, carbs: 35, price: 120 },
    { id: 'b', date: '2026-12-17', time: '19:00', name: 'Пицца', kcal: 800, protein: 30, fat: 30, carbs: 90, price: 3500 },
    { id: 'c', date: '2026-12-17', time: '21:00', name: 'Чай', kcal: 0, protein: 0, fat: 0, carbs: 0, price: null }
  ],
  favorites: ['usda-1'],
  custom: [{ id: 'own-1', kind: 'product', name: 'Сырок' }],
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
