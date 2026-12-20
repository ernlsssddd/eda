// Автотесты хранилища: не терять и не затирать записи. Запуск: node --test
// Хранилище здесь поддельное, все данные вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, applyChange, emptyData, readData, writeData } from '../app/js/storage.js';

function fakeStorage(initial) {
  const map = new Map(initial == null ? [] : [[KEY, initial]]);
  return {
    fail: null, // имя ошибки записи
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      if (this.fail) throw Object.assign(new Error('нет'), { name: this.fail });
      map.set(k, v);
    },
    raw: () => map.get(KEY)
  };
}
const stored = d => fakeStorage(JSON.stringify(d));
const entry = id => ({ id, date: '2026-12-20', time: '13:00', name: 'еда', kcal: 100 });
const addEntry = id => d => { d.entries.push(entry(id)); };

test('чтение: пусто, норма, повреждено и «браузер не даёт» - разные ответы', () => {
  assert.equal(readData(fakeStorage()).status, 'empty');
  const ok = readData(stored({ version: 1, entries: [entry('a')] }));
  assert.equal(ok.status, 'ok');
  assert.deepEqual(ok.data.weights, []);          // чего не было в старых данных - по умолчанию
  assert.deepEqual(ok.data.prices, {});
  assert.equal(readData({ getItem() { throw new Error('SecurityError'); } }).status, 'unavailable');
  assert.equal(readData(null).status, 'unavailable');
});

test('повреждённое: ломаный JSON и чужая структура не считаются пустыми данными', () => {
  for (const raw of ['{не json', 'null', '[1]', '"текст"', '{"entries":"нет"}', '{"entries":[null]}', '{"prices":[]}', '{"favorites":{}}']) {
    const r = readData(fakeStorage(raw));
    assert.equal(r.status, 'corrupt', raw);
    assert.equal(r.raw, raw);
  }
});

test('повреждённое хранилище изменением не затирается', () => {
  const s = fakeStorage('{не json');
  const r = applyChange(emptyData(), addEntry('a'), s);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'corrupt');
  assert.equal(s.raw(), '{не json');
});

test('нет места: ничего не «записано», данные прежние, есть что выгрузить в файл', () => {
  const s = stored({ ...emptyData(), entries: [entry('a')] });
  s.fail = 'QuotaExceededError';
  const before = readData(s).data;
  const r = applyChange(before, addEntry('b'), s);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'quota');
  assert.deepEqual(r.data.entries.map(e => e.id), ['a']);
  assert.deepEqual(r.pending.entries.map(e => e.id), ['a', 'b']);
  assert.deepEqual(before.entries.map(e => e.id), ['a']);
  s.fail = 'SecurityError';
  assert.equal(writeData(before, s).reason, 'unavailable');
});

test('две вкладки: вес из одной не затирает еду из другой', () => {
  const s = fakeStorage();
  const tabA = readData(s).data;
  const tabB = readData(s).data;
  applyChange(tabB, addEntry('food'), s);
  const r = applyChange(tabA, d => { d.weights.push({ date: '2026-12-20', kg: 70 }); }, s);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.entries.map(e => e.id), ['food']);
  assert.equal(r.data.weights.length, 1);
});

test('удалённое в одной вкладке не возвращается из другой', () => {
  const s = stored({ ...emptyData(), entries: [entry('a'), entry('b')] });
  const old = readData(s).data;
  applyChange(old, d => { d.entries = d.entries.filter(e => e.id !== 'a'); }, s);
  const r = applyChange(old, addEntry('c'), s);
  assert.deepEqual(r.data.entries.map(e => e.id), ['b', 'c']);
});

test('поправить уже удалённое нельзя', () => {
  const s = stored(emptyData());
  const r = applyChange(emptyData(), d => d.entries.some(e => e.id === 'a'), s);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'gone');
});

test('хранилище пропало (стёр браузер) - пишем то, что было в памяти, плюс изменение', () => {
  const s = fakeStorage();
  const r = applyChange({ ...emptyData(), entries: [entry('a')] }, addEntry('b'), s);
  assert.deepEqual(JSON.parse(s.raw()).entries.map(e => e.id), ['a', 'b']);
  assert.equal(r.ok, true);
});
