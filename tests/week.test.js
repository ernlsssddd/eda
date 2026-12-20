// Автотесты итогов недели и веса. Запуск: node --test
// Все записи и веса здесь вымышленные.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addWeight, firstDataDate, latestWeight, profileWithWeight, removeWeight, validateWeight,
  weekDays, weekSummary, weightAverage, weightAxis
} from '../app/js/week.js';

const e = (date, kcal, protein, price = null) => ({ date, time: '13:00', name: 'еда', kcal, protein, fat: 1, carbs: 1, price });
const w = (date, kg) => ({ date, kg });

test('сдвиг даты через месяц и год', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-12-14', -7), '2026-12-07');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('дни недели: с понедельника по воскресенье, через Новый год', () => {
  assert.deepEqual(weekDays('2026-12-17'), [
    '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'
  ]);
  assert.equal(weekDays('2027-01-01')[0], '2026-12-28');
  assert.equal(weekDays('2027-01-01')[6], '2027-01-03');
});

test('итоги недели: по дням, средние - только по дням с записями', () => {
  const entries = [
    e('2026-12-14', 1000, 50, 1200),
    e('2026-12-14', 900, 40, 800),
    e('2026-12-16', 2100, 100),          // без цены
    e('2026-12-20', 2600, 90, 4500),
    e('2026-12-21', 5000, 10, 9999)      // следующая неделя
  ];
  const s = weekSummary({ entries, key: '2026-12-17', today: '2026-12-22' });
  assert.equal(s.start, '2026-12-14');
  assert.equal(s.end, '2026-12-20');
  assert.deepEqual(s.days.map(d => d.kcal), [1900, 0, 2100, 0, 0, 0, 2600]);
  assert.deepEqual(s.days.map(d => d.money), [2000, 0, 0, 0, 0, 0, 4500]);
  assert.deepEqual(s.days.map(d => d.priced), [true, false, false, false, false, false, true]);
  assert.equal(s.daysWithEntries, 3);
  assert.equal(s.kcal, 6600);
  assert.equal(s.kcalAvg, 2200);
  assert.equal(s.proteinAvg, 93);  // (90 + 100 + 90) / 3 = 93,3
  assert.equal(s.money, 6500);
  assert.equal(s.complete, true);
});

test('текущая неделя: будущие дни отмечены, прошедших дней меньше 7', () => {
  const s = weekSummary({ entries: [e('2026-12-15', 1500, 60)], key: '2026-12-17', today: '2026-12-17' });
  assert.deepEqual(s.days.map(d => d.future), [false, false, false, false, true, true, true]);
  assert.equal(s.daysPassed, 4);
  assert.equal(s.complete, false);
  assert.equal(s.daysWithEntries, 1);
});

test('дни до начала пользования не считаем в «дней с записями из N»', () => {
  const entries = [e('2026-12-17', 1500, 60)];
  const s = weekSummary({ entries, key: '2026-12-17', today: '2026-12-17', since: '2026-12-17' });
  assert.equal(s.daysTracked, 1);   // начал в четверг: «1 из 1», а не «1 из 4»
  assert.deepEqual(s.days.map(d => d.before), [true, true, true, false, false, false, false]);
  const past = weekSummary({ entries, key: '2026-12-17', today: '2026-12-25', since: '2026-12-16' });
  assert.equal(past.daysTracked, 5);  // со среды по воскресенье
  const all = weekSummary({ entries, key: '2026-12-17', today: '2026-12-25', since: '2026-12-01' });
  assert.equal(all.daysTracked, 7);
});

test('записи из будущего (сменили часовой пояс) не искажают средние и число дней', () => {
  const entries = [e('2026-12-18', 500, 20, 900)]; // «завтрашняя» запись
  const s = weekSummary({ entries, key: '2026-12-17', today: '2026-12-17', since: '2026-12-18' });
  assert.equal(s.daysTracked, 1);     // не «1 из 0»
  assert.equal(s.daysWithEntries, 0);
  assert.equal(s.kcalAvg, null);
  assert.equal(s.moneyAvg, null);
  assert.equal(s.kcal, 500);          // но в строке дня и в сумме она есть
  assert.equal(s.money, 900);
  const mixed = weekSummary({ entries: [e('2026-12-15', 2000, 80), ...entries], key: '2026-12-17', today: '2026-12-17', since: '2026-12-15' });
  assert.equal(mixed.kcalAvg, 2000);
  assert.equal(mixed.daysWithEntries, 1);
  assert.equal(mixed.daysTracked, 3);
});

test('полнота цен, деньги в среднем за день с ценами и сколько дней осталось', () => {
  const entries = [
    e('2026-12-14', 500, 10, 1000),
    e('2026-12-14', 500, 10),          // без цены
    e('2026-12-15', 500, 10),          // день совсем без цен в среднее не идёт
    e('2026-12-16', 500, 10, 0),       // 0 ₸ - цена известна
    e('2026-12-17', 500, 10, 2000)
  ];
  const s = weekSummary({ entries, key: '2026-12-17', today: '2026-12-17' });
  assert.equal(s.entriesCount, 5);
  assert.equal(s.pricedCount, 3);
  assert.equal(s.moneyAvg, 1000);      // (1000 + 0 + 2000) / 3
  assert.equal(s.daysLeft, 4);         // чт, пт, сб, вс
  assert.equal(weekSummary({ entries, key: '2026-12-17', today: '2026-12-25' }).daysLeft, 0);
});

test('пустая неделя: средних нет, деньги 0', () => {
  const s = weekSummary({ entries: [], weights: [], key: '2026-12-17', today: '2026-12-17' });
  assert.equal(s.kcalAvg, null);
  assert.equal(s.proteinAvg, null);
  assert.equal(s.money, 0);
  assert.equal(s.weightAvg, null);
  assert.equal(s.weightChange, null);
});

test('средний вес недели и разница с прошлой неделей', () => {
  const weights = [w('2026-12-08', 75), w('2026-12-12', 74.6), w('2026-12-15', 74.2), w('2026-12-18', 73.9)];
  const s = weekSummary({ weights, key: '2026-12-17', today: '2026-12-20' });
  assert.equal(s.weightAvg, 74.1);      // (74,2 + 73,9) / 2 = 74,05
  assert.equal(s.weightPrevAvg, 74.8);  // (75 + 74,6) / 2
  assert.equal(s.weightChange, -0.7);
  assert.equal(s.weighIns, 2);
});

test('нет взвешиваний на прошлой неделе - разницы нет', () => {
  const s = weekSummary({ weights: [w('2026-12-15', 74.2)], key: '2026-12-17', today: '2026-12-17' });
  assert.equal(s.weightAvg, 74.2);
  assert.equal(s.weightChange, null);
});

test('средний вес за период', () => {
  assert.equal(weightAverage([w('2026-12-01', 70), w('2026-12-02', 71)], '2026-12-01', '2026-12-07'), 70.5);
  assert.equal(weightAverage([w('2026-12-01', 70)], '2026-12-08', '2026-12-14'), null);
});

test('вес: второе взвешивание за день заменяет первое, список по датам', () => {
  let list = [];
  list = addWeight(list, { date: '2026-12-17', kg: 74.2 });
  list = addWeight(list, { date: '2026-12-15', kg: 74.6 });
  list = addWeight(list, { date: '2026-12-17', kg: 73.96 });
  assert.deepEqual(list, [w('2026-12-15', 74.6), w('2026-12-17', 74)]);
  assert.deepEqual(latestWeight(list), w('2026-12-17', 74));
  assert.deepEqual(removeWeight(list, '2026-12-17'), [w('2026-12-15', 74.6)]);
  assert.equal(latestWeight([]), null);
});

test('вес: границы как в профиле', () => {
  assert.equal(validateWeight(73.8).ok, true);
  assert.equal(validateWeight(30).ok, true);
  assert.equal(validateWeight(29.9).ok, false);
  assert.equal(validateWeight(301).ok, false);
  assert.equal(validateWeight(NaN).ok, false);
  assert.equal(validateWeight(null).ok, false);
});

test('новый вес идёт в профиль, цель не меняется', () => {
  const p = { sex: 'male', age: 25, height: 180, weight: 80, activity: 'light', goal: 'lose' };
  const r = profileWithWeight(p, 78.44);
  assert.equal(r.profile.weight, 78.4);
  assert.equal(r.profile.goal, 'lose');
  assert.equal(r.goalChanged, false);
});

test('при ИМТ ниже 18,5 похудение не предлагаем: цель становится «держать вес»', () => {
  const p = { sex: 'male', age: 25, height: 180, weight: 62, activity: 'light', goal: 'lose' };
  const r = profileWithWeight(p, 59);  // ИМТ 18,2
  assert.equal(r.profile.goal, 'maintain');
  assert.equal(r.goalChanged, true);
  const keep = profileWithWeight({ ...p, goal: 'gain' }, 59);
  assert.equal(keep.profile.goal, 'gain');
  assert.equal(keep.goalChanged, false);
});

test('первая дата с данными - чтобы не листать в пустое прошлое', () => {
  assert.equal(firstDataDate({ entries: [e('2026-12-16', 1, 1)], weights: [w('2026-12-15', 70)] }), '2026-12-15');
  assert.equal(firstDataDate({ entries: [], weights: [] }), null);
});

test('похудение пропало из-за веса - ручные калории тоже сбрасываются', () => {
  const p = { sex: 'male', age: 25, height: 180, weight: 62, activity: 'light', goal: 'lose', manualKcal: 1700 };
  const r = profileWithWeight(p, 59);
  assert.equal(r.profile.manualKcal, null);
  assert.equal(r.manualReset, true);
  assert.equal(profileWithWeight(p, 61).profile.manualKcal, 1700);
});

test('ось графика веса не ломается при любом разбросе', () => {
  for (const kgs of [[70, 70], [70, 71.2], [30, 300], [40, 265]]) {
    const { lo, hi, step } = weightAxis(kgs);
    assert.ok([lo, hi, step].every(Number.isFinite), String(kgs));
    assert.ok(lo <= Math.min(...kgs) && hi >= Math.max(...kgs), String(kgs));
    assert.ok((hi - lo) / step <= 6, String(kgs));
  }
  assert.equal(weightAxis([30, 300]).step, 100);
});

test('день, где вписана только цена, не идёт в средние калории, но идёт в деньги', () => {
  const price = { date: '2026-12-15', time: '13:00', name: 'обед', kcal: null, protein: null, fat: null, carbs: null, price: 1000, quick: true };
  const s = weekSummary({ entries: [e('2026-12-14', 2000, 100, 500), price], key: '2026-12-15', today: '2026-12-16', since: '2026-12-14' });
  assert.equal(s.kcalAvg, 2000);
  assert.equal(s.proteinAvg, 100);
  assert.equal(s.daysWithEntries, 1);
  assert.equal(s.kcal, 2000);
  assert.equal(s.money, 1500);
  assert.equal(s.moneyAvg, 750);
  assert.deepEqual([s.noKcalCount, s.noMacrosCount, s.entriesCount], [1, 1, 2]);
});
