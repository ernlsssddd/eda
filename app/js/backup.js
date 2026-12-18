// Копия всех данных в файл и восстановление из файла. Чистые функции - их проверяют автотесты (tests/backup.test.js).
// Файл - обычный JSON. Он остаётся у владельца: приложение никуда его не отправляет.
import { dayKey } from './day.js';

export const BACKUP_FORMAT = 'eda-i-byudzhet-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);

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
    hasProfile: isObj(data.profile)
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
  if (!Number.isInteger(file.version) || file.version > BACKUP_VERSION) {
    return fail('Копия сделана в более новой версии приложения. Обнови приложение и попробуй снова.');
  }
  const d = file.data;
  for (const key of ['entries', 'favorites', 'custom', 'weights']) {
    if (d[key] != null && !Array.isArray(d[key])) return fail('Файл повреждён: часть данных не читается.');
  }
  if (d.prices != null && !isObj(d.prices)) return fail('Файл повреждён: цены не читаются.');
  if (d.profile != null && !isObj(d.profile)) return fail('Файл повреждён: профиль не читается.');
  const badEntry = (d.entries ?? []).some(e => !isObj(e) || !DATE.test(String(e.date)) || !Number.isFinite(e.kcal));
  if (badEntry) return fail('Файл повреждён: записи еды не читаются.');
  const badWeight = (d.weights ?? []).some(w => !isObj(w) || !DATE.test(String(w.date)) || !Number.isFinite(w.kg));
  if (badWeight) return fail('Файл повреждён: вес не читается.');
  if ((d.custom ?? []).some(c => !isObj(c) || typeof c.id !== 'string')) return fail('Файл повреждён: свои продукты не читаются.');

  const data = {
    ...d,
    version: 1,
    entries: d.entries ?? [],
    favorites: d.favorites ?? [],
    custom: d.custom ?? [],
    weights: d.weights ?? [],
    prices: d.prices ?? {}
  };
  return { ok: true, data, savedAt: typeof file.savedAt === 'string' ? file.savedAt : null, stats: backupStats(data) };
}
