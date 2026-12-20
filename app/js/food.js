// Запись еды: поиск по базе, порции в граммах и штуках, недавнее, избранное.
// Чистые функции - их проверяют автотесты (tests/food.test.js).
import { dayKey } from './day.js';

export const round1 = x => Math.round(x * 10) / 10;
export const MIN_GRAMS = 1;
export const MAX_GRAMS = 5000;
export const MAX_COUNT = 100;

// Для поиска: строчные буквы, ё = е, знаки препинания - пробелы.
export function normalize(s) {
  return String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9%]+/g, ' ').trim();
}
const words = s => normalize(s).split(' ').filter(Boolean);

// «бананы» находит «банан», «помидоры» - «помидор». «Огурцы» - «огурец» так не найти,
// для этого у продукта есть доп. слова. Короткие основы не берём: «греч» нашла бы «греческий».
function stems(q) {
  const out = [];
  if (q.length >= 5) out.push(q.slice(0, -1));
  if (q.length >= 7) out.push(q.slice(0, -2));
  return out;
}

function wordScore(q, w) {
  if (w === q) return 6;
  if (w.startsWith(q)) return 5;
  if (stems(q).some(s => w.startsWith(s))) return 3;
  if (q.length >= 4 && w.includes(q)) return 2;
  return 0;
}

// Каждое слово запроса должно найтись в названии или доп. словах продукта.
// Выше: совпало первое слово названия, избранное, недавнее. При равенстве - порядок в базе.
export function searchProducts(products, query, { favorites = [], recent = [] } = {}, limit = 40) {
  const q = words(query);
  if (!q.length) return [];
  const fav = new Set(favorites);
  const rec = new Set(recent);
  const found = [];
  products.forEach((p, index) => {
    const nameWords = words(p.name);
    const all = nameWords.concat(words(p.alias));
    let score = 0;
    for (const qw of q) {
      let best = 0;
      all.forEach((w, i) => {
        let s = wordScore(qw, w);
        if (s && i < nameWords.length) s += i === 0 ? 3 : 1;
        best = Math.max(best, s);
      });
      if (!best) return;
      score += best;
    }
    if (fav.has(p.id)) score += 3;
    else if (rec.has(p.id)) score += 2;
    found.push({ p, score, index });
  });
  found.sort((a, b) => b.score - a.score || a.index - b.index);
  return found.slice(0, limit).map(f => f.p);
}

// Калории и БЖУ порции: цифры на 100 г × граммы.
export function nutrientsFor(per100, grams) {
  const k = grams / 100;
  return {
    kcal: round1(per100.kcal * k),
    protein: round1(per100.protein * k),
    fat: round1(per100.fat * k),
    carbs: round1(per100.carbs * k)
  };
}

export const gramsFor = (unit, count) => round1(unit.g * count);

// Порция: { unit: {label, g} или null, count: штук или null, grams }.
// Границы - по итоговому весу, в каких бы единицах его ни вводили.
export function validatePortion({ unit, count, grams }) {
  if (unit) {
    if (!Number.isFinite(count) || count <= 0 || count > MAX_COUNT) {
      return { ok: false, error: `Введи количество больше нуля и не больше ${MAX_COUNT}.` };
    }
    grams = gramsFor(unit, count);
  }
  if (!Number.isFinite(grams) || grams < MIN_GRAMS || grams > MAX_GRAMS) {
    const range = `от ${MIN_GRAMS} до ${MAX_GRAMS} г`;
    return { ok: false, error: unit ? `Порция - ${range}, а здесь ${fmt1(grams)} г.` : `Введи вес ${range}.` };
  }
  return { ok: true };
}

// «−» и «+»: граммы - по 10, штуки - по одной (меньше одной - половинка).
// «+» не выходит за самую большую порцию.
export function stepAmount(cur, dir, unit = null) {
  if (unit) {
    const c = Number.isFinite(cur) ? cur : 1;
    if (dir < 0) return c > 1 ? Math.ceil(c) - 1 : 0.5;
    return Math.min(Math.floor(c) + 1, MAX_COUNT, Math.max(1, Math.floor(MAX_GRAMS / unit.g)));
  }
  const g = Number.isFinite(cur) ? cur : 100;
  if (dir < 0) return Math.max(5, Math.ceil(g / 10) * 10 - 10);
  return Math.min(Math.floor(g / 10) * 10 + 10, MAX_GRAMS);
}

const pad = n => String(n).padStart(2, '0');
export const timeOf = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const per100Of = p => ({ kcal: p.kcal, protein: p.protein, fat: p.fat, carbs: p.carbs });

// Варёная крупа, макароны, бобовые: пачку покупают сухой, а весит готовое в 2-3 раза больше.
const GRAIN = /^(гречк|рис|овсян|овес|макарон|лапша|спагетти|булгур|перловк|пшен|кускус|киноа|чечевиц|фасол|нут|горох|манн)[а-я]*( |$)/;
export function isCookedGrain(name) {
  const s = normalize(name);
  return GRAIN.test(s) && /вар[е]?н|на воде|каша/.test(s);
}

// Новая запись. Цифры на 100 г сохраняются в записи: если базу поправят, прошлые дни не изменятся.
// date - день, в который записываем (по умолчанию - сегодня).
export function makeEntry({ product, unit = null, count = null, grams, time, date, price = null, now = new Date(), id }) {
  const g = unit ? gramsFor(unit, count) : grams;
  const per100 = per100Of(product);
  return {
    id,
    date: date || dayKey(now),
    time: time || timeOf(now),
    productId: product.id,
    name: product.name,
    grams: g,
    unit: unit ? { label: unit.label, g: unit.g } : null,
    count: unit ? count : null,
    per100,
    ...nutrientsFor(per100, g),
    price: Number.isFinite(price) ? price : null,
    createdAt: now.toISOString()
  };
}

// Поправить порцию, день, время или цену у существующей записи. Цену не передали - остаётся прежней.
export function updateEntry(entry, { unit = null, count = null, grams, time, date, price }) {
  const g = unit ? gramsFor(unit, count) : grams;
  return {
    ...entry,
    date: date || entry.date,
    time: time || entry.time,
    grams: g,
    unit: unit ? { label: unit.label, g: unit.g } : null,
    count: unit ? count : null,
    ...nutrientsFor(entry.per100, g),
    price: price === undefined ? entry.price ?? null : Number.isFinite(price) ? price : null
  };
}

const fmt1 = n => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 1 });

export function portionText(e) {
  if (e.unit && Number.isFinite(e.count)) return `${fmt1(e.count)} ${e.unit.label} · ${fmt1(e.grams)} г`;
  return `${fmt1(e.grams)} г`;
}

const newestFirst = (a, b) =>
  String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) ||
  `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`);

// Как в прошлый раз: порция из последней записи этого продукта.
export function lastPortion(entries, productId) {
  const last = entries.filter(e => e.productId === productId).sort(newestFirst)[0];
  if (!last) return null;
  return { unit: last.unit ?? null, count: last.unit ? last.count : null, grams: last.grams };
}

// Порция по умолчанию: как в прошлый раз, иначе 1 штука, иначе 100 г.
export function defaultPortion(product, entries) {
  const last = lastPortion(entries, product.id);
  if (last) {
    if (!last.unit) return last;
    // Штуку берём нынешнюю (её вес могли поправить), количество - как в прошлый раз.
    // Штука могла исчезнуть из базы - тогда считаем в граммах.
    const now = (product.units ?? []).find(u => u.label === last.unit.label);
    if (!now) return { unit: null, count: null, grams: last.grams };
    return { unit: now, count: last.count, grams: gramsFor(now, last.count) };
  }
  const unit = product.units?.[0];
  return unit ? { unit, count: 1, grams: unit.g } : { unit: null, count: null, grams: 100 };
}

// Недавнее: разные продукты из последних записей, сначала новые.
export function recentProductIds(entries, limit = 12) {
  const ids = [];
  for (const e of [...entries].sort(newestFirst)) {
    if (e.productId && !ids.includes(e.productId)) ids.push(e.productId);
    if (ids.length >= limit) break;
  }
  return ids;
}

// Продукт по номеру: из базы, а если его там нет - по последней записи (цифры в ней сохранены).
export function findProduct(id, products, entries) {
  const p = products.find(x => x.id === id);
  if (p) return p;
  const last = entries.filter(e => e.productId === id).sort(newestFirst)[0];
  if (!last) return null;
  return { id, name: last.name, ...last.per100, units: last.unit ? [last.unit] : [] };
}
