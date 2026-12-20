// Все данные - только на этом устройстве, в хранилище браузера. Сервера нет.
// Хранилище передаётся параметром, поэтому всё это проверяют автотесты (tests/storage.test.js).
export const KEY = 'eda-i-byudzhet.v1';

export const emptyData = () => ({ version: 1, entries: [], favorites: [], custom: [], prices: {}, weights: [] });

const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);
const copy = d => JSON.parse(JSON.stringify(d));

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// Текст из хранилища -> данные. null - повреждён: пустыми данными его не подменяем,
// иначе первая же запись затрёт то, что ещё можно вытащить.
export function parseStored(raw) {
  let d;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(d)) return null;
  for (const key of ['entries', 'custom', 'weights']) {
    if (d[key] != null && !(Array.isArray(d[key]) && d[key].every(isObj))) return null;
  }
  if (d.favorites != null && !Array.isArray(d.favorites)) return null;
  if (d.prices != null && !isObj(d.prices)) return null;
  for (const [key, value] of Object.entries(emptyData())) {
    if (d[key] == null) d[key] = value;
  }
  return d;
}

// status: 'ok' | 'empty' (ещё ничего не сохраняли) | 'corrupt' | 'unavailable' (браузер не даёт читать).
export function readData(storage = browserStorage()) {
  let raw;
  try {
    raw = storage.getItem(KEY);
  } catch {
    return { status: 'unavailable', data: emptyData() };
  }
  if (raw == null) return { status: 'empty', data: emptyData() };
  const data = parseStored(raw);
  return data ? { status: 'ok', data } : { status: 'corrupt', data: emptyData(), raw };
}

export function writeData(data, storage = browserStorage()) {
  try {
    storage.setItem(KEY, JSON.stringify(data));
    return { ok: true };
  } catch (err) {
    const full = err?.name === 'QuotaExceededError' || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
    return { ok: false, reason: full ? 'quota' : 'unavailable' };
  }
}

// Одно изменение: берём то, что сейчас лежит в хранилище (его могла дописать другая вкладка),
// вносим только это изменение и записываем. change возвращает false, если менять уже нечего.
// Ответ: data - что теперь считать данными; pending - то, что не удалось записать (для копии в файл).
export function applyChange(current, change, storage = browserStorage()) {
  const read = readData(storage);
  if (read.status === 'corrupt') return { ok: false, reason: 'corrupt', data: current, pending: current };
  const fresh = read.status === 'ok' ? read.data : current;
  const next = copy(fresh);
  if (change(next) === false) return { ok: false, reason: 'gone', data: fresh };
  const written = writeData(next, storage);
  return written.ok ? { ok: true, data: next } : { ok: false, reason: written.reason, data: fresh, pending: next };
}
