// Итоги дня и недели. Чистые функции - их проверяют автотесты (tests/day.test.js).
// Дата записи - строка «ГГГГ-ММ-ДД» по времени телефона. Неделя - с понедельника по воскресенье.

const pad = n => String(n).padStart(2, '0');

// Сегодняшняя (или заданная) дата строкой по местному времени.
export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const toUTC = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUTC = date => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

// Настоящая ли это дата: «2026-02-31» - нет.
export function isDate(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && fromUTC(toUTC(key)) === key;
}

// Какой день показан на главном: выбранный прошлый, иначе сегодня. Будущие не показываем.
export const pickDay = (selected, today = dayKey()) => (isDate(selected) && selected < today ? selected : today);

// 0 - понедельник ... 6 - воскресенье.
export function weekdayIndex(key) {
  return (toUTC(key).getUTCDay() + 6) % 7;
}

export const isSunday = key => weekdayIndex(key) === 6;

export function weekRange(key) {
  const start = toUTC(key);
  start.setUTCDate(start.getUTCDate() - weekdayIndex(key));
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return { start: fromUTC(start), end: fromUTC(end) };
}

const num = v => (Number.isFinite(v) ? v : 0);

// Записи за день по времени и их сумма. Запись без цены в деньги не идёт.
export function daySummary(entries, key) {
  const items = entries
    .filter(e => e.date === key)
    .sort((a, b) => String(a.time ?? '').localeCompare(String(b.time ?? '')));
  const totals = items.reduce((s, e) => ({
    kcal: s.kcal + num(e.kcal),
    protein: s.protein + num(e.protein),
    fat: s.fat + num(e.fat),
    carbs: s.carbs + num(e.carbs),
    money: s.money + num(e.price)
  }), { kcal: 0, protein: 0, fat: 0, carbs: 0, money: 0 });
  // Сколько записей с известной ценой: 0 ₸ - тоже цена, «не вписана» - нет.
  const priced = items.filter(e => Number.isFinite(e.price)).length;
  // Быстрые записи бывают без калорий или без БЖУ: в суммы они не идут, и об этом надо сказать.
  const counted = items.filter(e => Number.isFinite(e.kcal)).length;
  const noMacros = items.filter(e => !MACROS.every(k => Number.isFinite(e[k]))).length;
  return { items, priced, counted, noKcal: items.length - counted, noMacros, ...totals };
}

// Сколько потрачено за неделю (понедельник - воскресенье), в которую входит день key.
export function weekSpent(entries, key) {
  const { start, end } = weekRange(key);
  return entries.reduce((s, e) => (e.date >= start && e.date <= end ? s + num(e.price) : s), 0);
}

// Остатки: калории и белок - на сегодня, деньги - до конца недели. Минус - значит сверх.
// Если бюджет не задан, остатка денег нет (null).
export function remaining({ norm, day, budgetWeek, spentWeek }) {
  return {
    kcal: norm.kcal - day.kcal,
    protein: norm.protein - day.protein,
    fat: norm.fat - day.fat,
    carbs: norm.carbs - day.carbs,
    money: Number.isFinite(budgetWeek) ? budgetWeek - spentWeek : null
  };
}

// Для кружка БЖУ: сколько съедено, сколько осталось и какая доля нормы заполнена (от 0 до 1).
export const MACROS = ['protein', 'fat', 'carbs'];
export function macroProgress(norm, day) {
  return MACROS.map(key => {
    const eaten = num(day[key]);
    const goal = num(norm[key]);
    return { key, eaten, norm: goal, left: goal - eaten, share: goal > 0 ? Math.min(1, eaten / goal) : 0 };
  });
}
