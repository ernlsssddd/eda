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

// Окончания, которые отличают формы одного слова: «бананы» - «банан», «гречки» - «гречка».
const ENDINGS = ['ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ов', 'ев', 'ей', 'ой', 'ый', 'ий', 'ая', 'яя',
  'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ых', 'их', 'ым', 'им',
  'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'ь', 'й'];

// Основы слова: без окончания, а без окончания - ещё и без беглой гласной («огурец» - «огурцы»).
function bases(word) {
  if (word === 'яиц') return ['яйц'];
  const end = ENDINGS.find(e => word.length - e.length >= 3 && word.endsWith(e));
  if (end) return [word.slice(0, -end.length)];
  return word.length >= 5 && /(ец|ок)$/.test(word) ? [word, word.slice(0, -2) + word.slice(-1)] : [word];
}

// Одно и то же слово в другой форме. Короткие не берём: «сыр» и «сырой» - разные вещи.
const sameWord = (q, w) => (q.length >= 4 || q === 'яиц') && bases(q).some(b => bases(w).includes(b));

// Одна опечатка: лишняя, пропущенная или другая буква, либо соседние поменяны местами.
function oneTypo(a, b) {
  const d = a.length - b.length;
  if (Math.abs(d) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (d === 0) {
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [long, short] = d > 0 ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

// Не начальная форма слова: прилагательное или «с сыром». На такие опечатку не исправляем.
const NOT_BASE = /(ый|ий|ой|ая|яя|ое|ее|ые|ие|ом|ем|ами|ями|ах|ях)$/;
// Составные слова («сырокопчёная») по началу находим, только когда набрано больше первой части:
// иначе «сырок» выдавал бы салями.
const COMPOUND = /^сыро(копч|вял)/;
const PICKLED = /(^| )(солен|маринован|квашен)/;

// Косвенный падеж в названии («пюре на молоке», «вареники с картошкой») - это добавка, а не сам продукт.
const OBLIQUE = /(ой|ей|ом|ем|ами|ями|ах|ях|е|у|ю)$/;

// Насколько слово запроса похоже на слово продукта: очки и ступень (1 - то самое слово, 3 - где-то внутри).
function wordMatch(q, w) {
  if (w === q) return { score: 6, tier: 1 };
  if (sameWord(q, w)) return OBLIQUE.test(w) ? { score: 4, tier: 3 } : { score: 6, tier: 1 };
  if (COMPOUND.test(w) && q.length < 6) return null;
  if (w.startsWith(q)) return { score: 5, tier: 2 };
  if (q.length >= 4 && w.includes(q)) return { score: 2, tier: 3 };
  return null;
}

// Опечатку ищем, только если слово запроса не нашлось нигде. Первая буква должна совпасть;
// «сырок» не превращаем ни в «сырой», ни в «(с) сыром».
const typoMatch = (q, w) => (q.length >= 5 && q[0] === w[0] && (NOT_BASE.test(q) || !NOT_BASE.test(w)) && oneTypo(q, w)
  ? { score: 2, tier: 4 }
  : null);

// Каждое слово запроса должно найтись в названии или доп. словах продукта. Порядок: точные совпадения,
// потом по началу слова, потом остальное; солёное и маринованное - ниже свежего, если о нём не спрашивали.
// Избранное и недавнее поднимаются только внутри этих ступеней.
function rank(products, query, { favorites = [], recent = [] }, limit) {
  const q = words(query);
  if (!q.length) return [];
  const list = products.map((p, index) => {
    const nameWords = words(p.name);
    return { p, index, nameWords, all: nameWords.concat(words(p.alias)) };
  });
  const known = q.map(qw => list.some(item => item.all.some(w => wordMatch(qw, w))));
  const askedPickled = PICKLED.test(q.join(' '));
  const fav = new Set(favorites);
  const rec = new Set(recent);
  const found = [];
  for (const { p, index, nameWords, all } of list) {
    let score = 0;
    let tier = 1;
    const every = q.every((qw, n) => {
      let best = null;
      all.forEach((w, i) => {
        const m = known[n] ? wordMatch(qw, w) : typoMatch(qw, w);
        if (!m) return;
        // Первое слово названия весит больше всего, первое из доп. слов (второе имя продукта) - чуть меньше.
        const extra = i === 0 ? 3 : i === nameWords.length ? 2 : i < nameWords.length ? 1 : 0;
        const cur = { score: m.score + extra, tier: m.tier };
        if (!best || cur.tier < best.tier || (cur.tier === best.tier && cur.score > best.score)) best = cur;
      });
      if (!best) return false;
      score += best.score;
      tier = Math.max(tier, best.tier);
      return true;
    });
    if (!every) continue;
    if (fav.has(p.id)) score += 3;
    else if (rec.has(p.id)) score += 2;
    const pickled = !askedPickled && PICKLED.test(nameWords.join(' '));
    found.push({ p, score, tier, pickled, index });
  }
  found.sort((a, b) => a.tier - b.tier || a.pickled - b.pickled || b.score - a.score || a.index - b.index);
  return found.slice(0, limit).map(f => f.p);
}

const NUMBER = /^\d+([.,]\d+)?$/;

// «гречка 200», «200 г гречки», «яйца 2 шт»: что искать и сколько съели.
// amount: { value, unit: 'g' | 'pcs' | null }. Проценты («3,2%») - не количество.
export function parseQuery(query) {
  const tokens = String(query ?? '')
    .replace(/(\d)\s*(кг|мл|грамм[а-я]*|гр|г|шт[а-я]*)\.?(?![а-яa-z])/gi, '$1 $2 ')
    .split(/\s+/).filter(Boolean);
  const none = { text: tokens.join(' '), amount: null };
  const i = tokens.findIndex(t => NUMBER.test(t));
  if (i < 0) return none;
  const value = Number(tokens[i].replace(',', '.'));
  const word = (tokens[i + 1] ?? '').toLowerCase();
  let unit = null;
  let used = 1;
  let factor = 1;
  if (/^(г|гр|грамм[а-я]*|мл)$/.test(word)) [unit, used] = ['g', 2];
  else if (word === 'кг') [unit, used, factor] = ['g', 2, 1000];
  else if (/^шт[а-я]*$/.test(word)) [unit, used] = ['pcs', 2];
  else if (i !== 0 && (i !== tokens.length - 1 || /[.,]/.test(tokens[i]))) return none;
  const rest = [...tokens.slice(0, i), ...tokens.slice(i + used)];
  if (!rest.length || !(value > 0)) return none;
  return { text: rest.join(' '), amount: { value: value * factor, unit } };
}

// Поиск вместе с количеством из запроса. Число без «г» и «шт» сначала пробуем как часть названия:
// «сметана 20» - это жирность, а не 20 граммов.
export function searchFood(products, query, options = {}, limit = 40) {
  const parsed = parseQuery(query);
  if (!parsed.amount || parsed.amount.unit == null) {
    const list = rank(products, query, options, limit);
    if (list.length || !parsed.amount) return { list, amount: null, text: parsed.amount ? String(query).trim() : parsed.text };
  }
  return { list: rank(products, parsed.text, options, limit), amount: parsed.amount, text: parsed.text };
}

export const searchProducts = (products, query, options, limit) => searchFood(products, query, options, limit).list;

// Порция по количеству из запроса. Маленькое число без единиц - штуки, большое - граммы.
// null - посчитать нечем (штуки у продукта без штук).
export function portionFromAmount(product, amount) {
  if (!amount) return null;
  const { value, unit } = amount;
  const piece = product.units?.[0];
  if (unit === 'g' || (unit == null && value >= 10)) return { unit: null, count: null, grams: value };
  if (!piece) return null;
  // Штука в базе может быть «6 шт»: шесть наггетсов - это одна такая порция.
  const pack = piece.label.match(/^(\d+)\s*шт/);
  const count = pack ? Math.round((value / Number(pack[1])) * 100) / 100 : value;
  return { unit: piece, count, grams: gramsFor(piece, count) };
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

// Свои блюда с порциями: «2 порции», «всё блюдо». Штуки и ложки пишутся как есть.
const FORMS = { порция: ['порция', 'порции', 'порций'], блюдо: ['блюдо', 'блюда', 'блюд'] };
export const unitTitle = label => (label === 'блюдо' ? 'всё блюдо' : label);

function countText(count, label) {
  const forms = FORMS[label];
  if (!forms) return `${fmt1(count)} ${label}`;
  if (label === 'блюдо' && count === 1) return unitTitle(label);
  const m10 = count % 10, m100 = count % 100;
  let form = forms[2];
  if (!Number.isInteger(count)) form = forms[1];
  else if (m10 === 1 && m100 !== 11) form = forms[0];
  else if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) form = forms[1];
  return `${fmt1(count)} ${form}`;
}

// У быстрой записи веса может не быть - тогда пусто.
export function portionText(e) {
  if (!Number.isFinite(e.grams)) return '';
  if (e.unit && Number.isFinite(e.count)) return `${countText(e.count, e.unit.label)} · ${fmt1(e.grams)} г`;
  return `${fmt1(e.grams)} г`;
}

/* ---------- Быстрая запись: столовая, доставка, кофе - без базы продуктов ---------- */

export const QUICK_MAX_KCAL = 10000;
export const QUICK_MAX_MACRO = 1000;
const known = v => (Number.isFinite(v) ? v : null);
const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// Нужно название и хотя бы калории или цена. Остальное можно не знать. Пустое поле - null, мусор - NaN.
export function validateQuick({ name, kcal = null, price = null, protein = null, fat = null, carbs = null, grams = null }) {
  const errors = {};
  if (!cleanName(name)) errors.name = 'Как назвать запись?';
  if (kcal != null && !(kcal >= 0 && kcal <= QUICK_MAX_KCAL)) errors.kcal = `Калории: от 0 до ${QUICK_MAX_KCAL}. Не знаешь - оставь пустым.`;
  for (const [key, v] of Object.entries({ protein, fat, carbs })) {
    if (v != null && !(v >= 0 && v <= QUICK_MAX_MACRO)) errors[key] = `От 0 до ${QUICK_MAX_MACRO} г. Не знаешь - оставь пустым.`;
  }
  if (grams != null && !(grams >= MIN_GRAMS && grams <= MAX_GRAMS)) errors.grams = `Вес: от ${MIN_GRAMS} до ${MAX_GRAMS} г или пусто.`;
  if (kcal == null && price == null) errors.empty = 'Впиши хотя бы калории или цену.';
  return { ok: !Object.keys(errors).length, errors };
}

// Новая быстрая запись или правка старой (old). Чего не знаем - null, а не 0.
export function makeQuickEntry({ name, kcal, protein, fat, carbs, grams, price, date, time, now = new Date(), id, old = null }) {
  return {
    id: old?.id ?? id,
    quick: true,
    date: date || old?.date || dayKey(now),
    time: time || old?.time || timeOf(now),
    name: cleanName(name),
    grams: known(grams),
    unit: null,
    count: null,
    kcal: known(kcal),
    protein: known(protein),
    fat: known(fat),
    carbs: known(carbs),
    price: known(price),
    createdAt: old?.createdAt ?? now.toISOString()
  };
}

// Чего не знаем о записи - спокойно, в двух словах. Всё известно - пусто.
export function missingNote(e) {
  if (!Number.isFinite(e.kcal)) return 'только цена';
  const have = [e.protein, e.fat, e.carbs].filter(Number.isFinite).length;
  return have === 3 ? '' : have ? 'БЖУ не все' : 'без БЖУ';
}

// Прошлые быстрые записи, по одной на название, сначала новые - чтобы повторить в два касания.
export function recentQuick(entries, query = '', limit = 5) {
  const q = normalize(query);
  const seen = new Set();
  const out = [];
  for (const e of entries.filter(x => x.quick).sort(newestFirst)) {
    const key = normalize(e.name);
    if (seen.has(key) || (q && !key.includes(q))) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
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
