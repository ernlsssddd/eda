// Итоги недели и вес. Чистые функции - их проверяют автотесты (tests/week.test.js).
// Неделя - с понедельника по воскресенье. Вес - не больше одного взвешивания в день.
import { canSuggestLoss, carryManual, LIMITS } from './norm.js';
import { daySummary, weekdayIndex, weekRange } from './day.js';

const pad = n => String(n).padStart(2, '0');
const toUTC = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUTC = date => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

// День key, сдвинутый на n дней.
export function addDays(key, n) {
  const d = toUTC(key);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

// Все 7 дат недели, в которую входит key: с понедельника по воскресенье.
export function weekDays(key) {
  const { start } = weekRange(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

const round1 = x => Math.round(x * 10) / 10;
const avg = list => (list.length ? list.reduce((s, x) => s + x, 0) / list.length : null);

// Средний вес за дни с start по end. Нет взвешиваний - null.
export function weightAverage(weights, start, end) {
  const a = avg(weights.filter(w => w.date >= start && w.date <= end).map(w => w.kg));
  return a == null ? null : round1(a);
}

// Итоги недели, в которую входит key. today - сегодняшняя дата: дни после неё ещё не наступили.
// since - первый день с данными: дни до него не считаем в «дней с записями из N» (тогда ещё не пользовались).
// Средние калории и белок - по дням, где есть записи: пустой день не тянет среднее вниз.
// Записи «из будущего» (сменился часовой пояс или часы) видны в строке дня и в сумме,
// но в средние и в число дней не идут, пока этот день не наступил.
export function weekSummary({ entries = [], weights = [], key, today, since = null }) {
  const { start, end } = weekRange(key);
  const from = since != null && since > today ? today : since;
  const days = weekDays(key).map(date => {
    const d = daySummary(entries, date);
    return {
      date,
      count: d.items.length,
      kcal: d.kcal,
      protein: d.protein,
      money: d.money,
      priced: d.priced > 0,
      pricedCount: d.priced,
      counted: d.counted,
      noKcal: d.noKcal,
      noMacros: d.noMacros,
      future: date > today,
      before: from != null && date < from
    };
  });
  // Дни с калориями: день, где вписана только цена, в средние калории не идёт.
  const filled = days.filter(d => d.counted > 0 && !d.future);
  const moneyDays = days.filter(d => d.priced && !d.future);
  const moneyAvg = avg(moneyDays.map(d => d.money));
  const passed = days.filter(d => !d.future).length;
  const tracked = days.filter(d => !d.future && !d.before).length;
  const kcalAvg = avg(filled.map(d => d.kcal));
  const proteinAvg = avg(filled.map(d => d.protein));
  const weightAvg = weightAverage(weights, start, end);
  const prevStart = addDays(start, -7);
  const weightPrevAvg = weightAverage(weights, prevStart, addDays(start, -1));
  return {
    start,
    end,
    days,
    daysWithEntries: filled.length,
    daysPassed: passed,
    daysTracked: tracked,
    complete: passed === 7,
    kcal: days.reduce((s, d) => s + d.kcal, 0),
    kcalAvg: kcalAvg == null ? null : Math.round(kcalAvg),
    proteinAvg: proteinAvg == null ? null : Math.round(proteinAvg),
    money: days.reduce((s, d) => s + d.money, 0),
    moneyAvg: moneyAvg == null ? null : Math.round(moneyAvg),
    entriesCount: days.reduce((s, d) => s + d.count, 0),
    pricedCount: days.reduce((s, d) => s + d.pricedCount, 0),
    noKcalCount: days.reduce((s, d) => s + d.noKcal, 0),
    noMacrosCount: days.reduce((s, d) => s + d.noMacros, 0),
    // Сколько дней недели осталось, считая сегодня. Не эта неделя - 0.
    daysLeft: today >= start && today <= end ? 7 - weekdayIndex(today) : 0,
    weightAvg,
    weightPrevAvg,
    weightChange: weightAvg != null && weightPrevAvg != null ? round1(weightAvg - weightPrevAvg) : null,
    weighIns: weights.filter(w => w.date >= start && w.date <= end).length
  };
}

// Есть ли хоть что-то в неделе - чтобы не листать в пустое прошлое без конца.
export function firstDataDate({ entries = [], weights = [] }) {
  const dates = [...entries.map(e => e.date), ...weights.map(w => w.date)].filter(Boolean).sort();
  return dates[0] ?? null;
}

/* ---------- Вес ---------- */

export function validateWeight(kg) {
  const [min, max] = LIMITS.weight;
  if (!Number.isFinite(kg) || kg < min || kg > max) return { ok: false, error: `Вес: от ${min} до ${max} кг.` };
  return { ok: true };
}

// Записать вес на день date. Второе взвешивание за день заменяет первое. Список - по датам.
export function addWeight(weights, { date, kg }) {
  return [...weights.filter(w => w.date !== date), { date, kg: round1(kg) }]
    .sort((a, b) => a.date.localeCompare(b.date));
}

export const removeWeight = (weights, date) => weights.filter(w => w.date !== date);

// Последнее взвешивание или null.
export const latestWeight = weights => (weights.length ? weights[weights.length - 1] : null);

// Новый вес идёт в профиль: от него считается норма. Если при новом весе похудение не предлагаем,
// цель «похудеть» меняем на «держать вес» и говорим об этом (goalChanged). Ручные калории тогда
// тоже сбрасываем (manualReset): их ставили под похудение.
export function profileWithWeight(profile, kg) {
  const next = { ...profile, weight: round1(kg) };
  if (next.goal === 'lose' && !canSuggestLoss(next).ok) {
    const manual = carryManual(profile, 'maintain');
    return {
      profile: { ...next, goal: 'maintain', ...(manual.reset ? { manualKcal: null } : {}) },
      goalChanged: true,
      manualReset: manual.reset
    };
  }
  return { profile: next, goalChanged: false, manualReset: false };
}

// Ось графика веса: не больше четырёх делений, при любом разбросе.
export function weightAxis(kgs) {
  let lo = Math.min(...kgs), hi = Math.max(...kgs);
  if (hi - lo < 1) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.5;
    hi = mid + 0.5;
  }
  const step = [0.5, 1, 2, 5, 10, 20, 50].find(st => (hi - lo) / st <= 4) ?? 100;
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}
