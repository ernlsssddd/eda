// Копия всех данных в файл и восстановление из файла. Чистые функции - их проверяют автотесты (tests/backup.test.js).
// Файл - обычный JSON. Он остаётся у владельца: приложение никуда его не отправляет.
import { dayKey, isDate } from './day.js';

export const BACKUP_FORMAT = 'eda-i-byudzhet-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);

/* ---------- Проверка того, что лежит в файле ---------- */

// Не отрицательное число. Нуль разрешён: порции в 0 г приложение когда-то само могло записать.
const isNum = v => Number.isFinite(v) && v >= 0;
const optNum = v => v == null || isNum(v);
const optStr = v => v == null || typeof v === 'string';
const allOptNum = (o, keys) => keys.every(k => optNum(o[k]));
const NUTRIENTS = ['kcal', 'protein', 'fat', 'carbs'];
const goodPer100 = p => isObj(p) && NUTRIENTS.every(k => isNum(p[k]));
const goodUnit = u => u == null || (isObj(u) && typeof u.label === 'string' && isNum(u.g));
const unique = list => new Set(list).size === list.length;

// У быстрой записи калории могут быть неизвестны, но тогда должна быть цена.
const goodKcal = e => (e.quick === true ? optNum(e.kcal) && (isNum(e.kcal) || isNum(e.price)) : isNum(e.kcal));

const goodEntry = e => isObj(e) && isDate(e.date) && goodKcal(e) &&
  allOptNum(e, ['protein', 'fat', 'carbs', 'grams', 'count', 'price']) &&
  ['id', 'name', 'time', 'productId', 'createdAt'].every(k => optStr(e[k])) &&
  goodUnit(e.unit) && (e.per100 == null || goodPer100(e.per100));

const goodPart = p => isObj(p) && typeof p.name === 'string' && isNum(p.grams) && goodPer100(p.per100) && goodUnit(p.unit);

const goodCustom = c => goodPer100(c) && typeof c.id === 'string' && c.id !== '' && typeof c.name === 'string' &&
  (c.units == null || (Array.isArray(c.units) && c.units.every(u => isObj(u) && goodUnit(u)))) && optNum(c.servings) &&
  (c.kind !== 'dish' || (Array.isArray(c.parts) && c.parts.length > 0 && c.parts.every(goodPart)));

const goodWeight = w => isObj(w) && isDate(w.date) && Number.isFinite(w.kg) && w.kg > 0;

const goodPrice = r => isObj(r) && isNum(r.price) && allOptNum(r, ['grams', 'count']) &&
  (r.date == null || isDate(r.date)) && goodUnit(r.unit);

const goodProfile = p => isObj(p) && allOptNum(p, ['age', 'height', 'weight', 'budgetWeek', 'manualKcal', 'manualProtein']);

// Что может лежать в данных. Ничего из этого нет - файл пустой, восстанавливать нечего.
const PARTS = ['profile', 'entries', 'favorites', 'custom', 'weights', 'prices'];

// Имя файла: в нём есть слово backup - такие файлы не попадают в git (.gitignore).
export const backupFileName = (now = new Date()) => `eda-backup-${dayKey(now)}.json`;

export function makeBackup(data, now = new Date()) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, savedAt: now.toISOString(), data }, null, 1);
}

// Что лежит в данных - коротко, для подтверждения перед заменой.
export function backupStats(data = {}) {
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const dates = [...new Set(entries.map(e => e.date))].sort();
  return {
    entries: entries.length,
    days: dates.length,
    first: dates[0] ?? null,
    last: dates[dates.length - 1] ?? null,
    custom: Array.isArray(data.custom) ? data.custom.length : 0,
    weights: Array.isArray(data.weights) ? data.weights.length : 0,
    prices: isObj(data.prices) ? Object.keys(data.prices).length : 0,
    // Бюджет без анкеты тоже лежит в profile, но это ещё не профиль.
    hasProfile: isObj(data.profile) && data.profile.sex != null
  };
}

const fail = error => ({ ok: false, error });

// Разобрать текст файла. Битый или чужой файл не принимаем целиком: лучше отказ, чем половина данных.
export function parseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return fail('Файл пустой.');
  if (text.length > MAX_BACKUP_BYTES) return fail('Файл слишком большой - это не копия из приложения.');
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return fail('Это не копия из приложения: файл не читается.');
  }
  if (!isObj(file) || file.format !== BACKUP_FORMAT || !isObj(file.data)) {
    return fail('Это не копия из приложения «Еда и бюджет».');
  }
  if (!Number.isInteger(file.version) || file.version < 1) return fail('Файл повреждён: не понятна версия копии.');
  if (file.version > BACKUP_VERSION) {
    return fail('Копия сделана в более новой версии приложения. Обнови приложение и попробуй снова.');
  }
  const d = file.data;
  if (PARTS.every(key => d[key] == null)) return fail('В файле нет данных приложения.');
  for (const key of ['entries', 'favorites', 'custom', 'weights']) {
    if (d[key] != null && !Array.isArray(d[key])) return fail('Файл повреждён: часть данных не читается.');
  }
  if (d.prices != null && !(isObj(d.prices) && Object.values(d.prices).every(goodPrice))) {
    return fail('Файл повреждён: цены не читаются.');
  }
  if (d.profile != null && !goodProfile(d.profile)) return fail('Файл повреждён: профиль не читается.');
  const entries = d.entries ?? [];
  if (!entries.every(goodEntry) || !unique(entries.map(e => e.id).filter(id => id != null))) {
    return fail('Файл повреждён: записи еды не читаются.');
  }
  const weights = d.weights ?? [];
  if (!weights.every(goodWeight) || !unique(weights.map(w => w.date))) return fail('Файл повреждён: вес не читается.');
  const custom = d.custom ?? [];
  if (!custom.every(c => isObj(c) && goodCustom(c)) || !unique(custom.map(c => c.id))) {
    return fail('Файл повреждён: свои продукты не читаются.');
  }
  const favorites = d.favorites ?? [];
  if (!favorites.every(id => typeof id === 'string')) return fail('Файл повреждён: избранное не читается.');

  const data = {
    ...d,
    version: 1,
    entries,
    favorites: [...new Set(favorites)],
    custom,
    weights,
    prices: d.prices ?? {}
  };
  return { ok: true, data, savedAt: typeof file.savedAt === 'string' ? file.savedAt : null, stats: backupStats(data) };
}
