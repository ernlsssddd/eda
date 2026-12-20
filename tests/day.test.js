// Автотесты итогов дня и денег за неделю. Запуск: node --test
// Все записи здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, daySummary, isSunday, macroProgress, pickDay, remaining, weekRange, weekSpent, weekdayIndex } from '../app/js/day.js';

const e = (date, time, kcal, protein, price = null) => ({ date, time, name: 'еда', kcal, protein, fat: 1, carbs: 1, price });

test('дата дня по местному времени', () => {
  assert.equal(dayKey(new Date(2026, 11, 17, 23, 59)), '2026-12-17');
  assert.equal(dayKey(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
});

test('день недели: понедельник 0, воскресенье 6', () => {
  assert.equal(weekdayIndex('2026-12-14'), 0);
  assert.equal(weekdayIndex('2026-12-17'), 3);
  assert.equal(weekdayIndex('2026-12-20'), 6);
  assert.equal(isSunday('2026-12-20'), true);
  assert.equal(isSunday('2026-12-19'), false);
});

test('неделя - с понедельника по воскресенье', () => {
  assert.deepEqual(weekRange('2026-12-17'), { start: '2026-12-14', end: '2026-12-20' });
  assert.deepEqual(weekRange('2026-12-14'), { start: '2026-12-14', end: '2026-12-20' });
  assert.deepEqual(weekRange('2026-12-20'), { start: '2026-12-14', end: '2026-12-20' });
});

test('неделя через Новый год', () => {
  assert.deepEqual(weekRange('2027-01-01'), { start: '2026-12-28', end: '2027-01-03' });
});

test('итог дня: только записи этого дня, по времени', () => {
  const entries = [
    e('2026-12-17', '20:40', 1180, 50, 3900),
    e('2026-12-17', '14:00', 630, 20),
    e('2026-12-16', '14:00', 999, 99, 500)
  ];
  const d = daySummary(entries, '2026-12-17');
  assert.deepEqual(d.items.map(i => i.time), ['14:00', '20:40']);
  assert.equal(d.kcal, 1810);
  assert.equal(d.protein, 70);
  assert.equal(d.money, 3900);
});

test('на главном - выбранный прошлый день, будущий не бывает', () => {
  assert.equal(pickDay(null, '2026-12-17'), '2026-12-17');
  assert.equal(pickDay('2026-12-15', '2026-12-17'), '2026-12-15');
  assert.equal(pickDay('2026-12-17', '2026-12-17'), '2026-12-17');
  assert.equal(pickDay('2026-12-18', '2026-12-17'), '2026-12-17'); // часовой пояс сдвинулся назад
  assert.equal(pickDay('2026-02-31', '2026-12-17'), '2026-12-17');
});

test('записи с ценой: 0 ₸ - тоже цена, пустая - нет', () => {
  const d = daySummary([
    e('2026-12-17', '10:00', 100, 1, 0),
    e('2026-12-17', '11:00', 100, 1, 500),
    e('2026-12-17', '12:00', 100, 1, null),
    e('2026-12-17', '13:00', 100, 1)
  ], '2026-12-17');
  assert.equal(d.priced, 2);
  assert.equal(d.items.length, 4);
  assert.equal(d.money, 500);
});

test('пустой день - нули', () => {
  const d = daySummary([], '2026-12-17');
  assert.deepEqual([d.items.length, d.kcal, d.protein, d.money], [0, 0, 0, 0]);
});

test('деньги за неделю: без цены не считается, чужие недели не считаются', () => {
  const entries = [
    e('2026-12-13', '20:00', 100, 1, 7000),  // воскресенье прошлой недели
    e('2026-12-14', '13:00', 100, 1, 1500),  // понедельник
    e('2026-12-17', '14:00', 100, 1),        // без цены
    e('2026-12-20', '21:00', 100, 1, 4200),  // воскресенье этой недели
    e('2026-12-21', '13:00', 100, 1, 9000)   // понедельник следующей
  ];
  assert.equal(weekSpent(entries, '2026-12-17'), 5700);
  assert.equal(weekSpent(entries, '2026-12-20'), 5700);
  assert.equal(weekSpent(entries, '2026-12-21'), 9000);
});

test('остатки как в макете: пятница с доставкой', () => {
  const entries = [
    e('2026-12-14', '19:00', 0, 0, 10460),   // потрачено с понедельника по четверг
    e('2026-12-18', '14:00', 630, 20),
    e('2026-12-18', '17:30', 125, 7, 140),
    e('2026-12-18', '20:40', 1180, 50, 3900),
    e('2026-12-18', '20:40', 340, 4, 1100),
    e('2026-12-18', '23:10', 280, 3)
  ];
  const day = daySummary(entries, '2026-12-18');
  const left = remaining({ norm: { kcal: 2400, protein: 120 }, day, budgetWeek: 21000, spentWeek: weekSpent(entries, '2026-12-18') });
  assert.equal(left.kcal, -155);    // 155 ккал сверх нормы
  assert.equal(left.protein, 36);
  assert.equal(left.money, 5400);   // до воскресенья
});

test('бюджет не задан - остатка денег нет', () => {
  const left = remaining({ norm: { kcal: 2000, protein: 100 }, day: { kcal: 0, protein: 0 }, budgetWeek: null, spentWeek: 300 });
  assert.equal(left.money, null);
});

test('деньги сверх недели - отрицательный остаток', () => {
  const left = remaining({ norm: { kcal: 2000, protein: 100 }, day: { kcal: 0, protein: 0 }, budgetWeek: 10000, spentWeek: 11200 });
  assert.equal(left.money, -1200);
});

test('кружок БЖУ: остатки и заполнение', () => {
  const norm = { kcal: 2760, protein: 128, fat: 92, carbs: 355 };
  const day = { kcal: 512, protein: 56, fat: 100, carbs: 0 };
  const left = remaining({ norm, day, budgetWeek: null, spentWeek: 0 });
  assert.equal(left.fat, -8);      // 8 г сверх нормы
  assert.equal(left.carbs, 355);
  const [p, f, c] = macroProgress(norm, day);
  assert.deepEqual([p.key, f.key, c.key], ['protein', 'fat', 'carbs']);
  assert.equal(p.left, 72);
  assert.equal(p.share, 56 / 128);
  assert.equal(f.share, 1);        // сверх нормы - кольцо просто полное
  assert.equal(c.share, 0);
});

test('кружок БЖУ: пустой день и нулевая норма не ломают расчёт', () => {
  const rows = macroProgress({ protein: 100, fat: 0, carbs: 300 }, { protein: undefined, fat: 5, carbs: NaN });
  assert.deepEqual(rows.map(r => r.share), [0, 0, 0]);
  assert.deepEqual(rows.map(r => r.eaten), [0, 5, 0]);
});
