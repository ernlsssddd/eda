// Экраны «Добавить», «Порция» и «Быстрая запись»: поиск, порция, цена, запись еды.
import { parseNumber } from './norm.js';
import { dayKey, isDate } from './day.js';
import {
  defaultPortion, findProduct, gramsFor, isCookedGrain, lastPortion, makeEntry, makeQuickEntry, missingNote,
  normalize, nutrientsFor, portionFromAmount, portionText, recentProductIds, recentQuick, searchFood, stepAmount,
  timeOf, unitTitle, updateEntry, validatePortion, validateQuick
} from './food.js';
import { PRODUCTS, SOURCE } from './products.js';
import { costFor, makePackPrice, packRate, priceRate, validatePackPrice, validatePrice } from './money.js';
import { makePart } from './custom.js';
import {
  allProducts, backToMain, capitalize, customById, data, dayWord, draft, esc, fmt, fmt1, fmtDate, goBack, newId,
  numStr, push, save, setUi, showErrors, shownDay, toast, ui
} from './core.js';

const PRESETS = [50, 100, 150, 200];

/* ---------- Добавление еды ---------- */

export const favoriteProducts = () => data.favorites.map(id => findProduct(id, allProducts(), data.entries)).filter(Boolean);
const per100Sub = p => `${fmt(p.kcal)} ккал · белок ${fmt1(p.protein)} г на 100 г`;

// «Как в прошлый раз»: порция и её калории. Продукт ещё не записывали - цифры на 100 г.
export function lastSub(p) {
  if (!lastPortion(data.entries, p.id)) return per100Sub(p);
  const next = defaultPortion(p, data.entries);
  return `${esc(portionText(next))} · ${fmt(nutrientsFor(p, next.grams).kcal)} ккал`;
}

const kindTag = p => {
  const c = customById(p.id);
  if (!c) return '';
  return `<i class="fr-tag">${c.kind === 'dish' ? 'моё блюдо' : 'мой продукт'}</i>`;
};

function foodRow(p, sub, showStar = true) {
  const star = showStar && data.favorites.includes(p.id) ? '<i class="fr-star" aria-label="в избранном">★</i>' : '';
  return `<button class="food-row" type="button" data-act="pick" data-id="${esc(p.id)}">
      <span class="fr-name">${esc(p.name)}${star}${kindTag(p)}</span>
      <span class="fr-sub num">${sub}</span>
    </button>`;
}

const OWN_ACTIONS = `
    <div class="own-actions">
      <button class="btn secondary" type="button" data-act="new-product">+ Свой продукт</button>
      <button class="btn secondary" type="button" data-act="new-dish">+ Своё блюдо</button>
    </div>`;

// Продукта для блюда нет - заводим его, не выходя из рецепта.
const NEW_PART = '<button class="btn secondary wide" type="button" data-act="new-product">+ Свой продукт</button>';
const OWN_SHOWN = 8;

// Кнопка «Быстрая запись» на экране одна: сверху, пока ничего не ищут, иначе под найденным.
const quickButton = (cls = 'secondary') =>
  `<button class="btn ${cls} wide quick-btn" type="button" data-act="quick">Быстрая запись<small>столовая, доставка, кофе</small></button>`;

const quickSub = e => [
  Number.isFinite(e.kcal) ? `${fmt(e.kcal)} ккал` : '',
  Number.isFinite(e.price) ? `${fmt(e.price)} ₸` : '',
  missingNote(e)
].filter(Boolean).join(' · ');

// Прошлые быстрые записи отдельным списком: в базу продуктов они не попадают.
function quickRows(list, act = 'quick-repeat', title = 'Быстрые записи') {
  if (!list.length) return '';
  return `<h2 class="list-h">${title}</h2><div class="food-list">${list.map(e => `
    <button class="food-row" type="button" data-act="${act}" data-id="${esc(e.id)}">
      <span class="fr-name">${esc(e.name)}</span>
      <span class="fr-sub num">${esc(quickSub(e))}</span>
    </button>`).join('')}</div>`;
}

// Под названием - порция из запроса («гречка 200»), иначе прошлая порция или цифры на 100 г.
function rowSub(p, amount, known) {
  const portion = portionFromAmount(p, amount);
  if (portion) return `${esc(portionText(portion))} · ${fmt(nutrientsFor(p, portion.grams).kcal)} ккал`;
  return known ? lastSub(p) : per100Sub(p);
}

// Для блюда ищем только продукты: блюдо внутри блюда не кладём.
export function resultsHTML(query) {
  const forDish = ui.forDish;
  const pool = forDish ? allProducts().filter(p => p.kind !== 'dish') : allProducts();
  const recent = forDish ? [] : recentProductIds(data.entries);
  const favorites = forDish ? [] : data.favorites;
  ui.amount = null;
  // Название для своего продукта или быстрой записи - из запроса, только если ничего не нашлось.
  ui.newName = '';
  if (normalize(query)) {
    const { list: found, amount, text } = searchFood(pool, query, { favorites, recent });
    const quick = forDish ? [] : recentQuick(data.entries, text, 3);
    ui.amount = amount;
    if (!found.length) {
      if (forDish) {
        ui.newName = capitalize(text);
        return `<p class="empty">Такого нет в базе. Выбери похожий или добавь свой - потом вернёшься к блюду.</p>${NEW_PART}`;
      }
      if (quick.length) return quickRows(quick) + quickButton() + OWN_ACTIONS;
      ui.newName = capitalize(text);
      return `<p class="empty">Такого нет в базе. Запиши быстро или добавь своё.</p>${quickButton('primary')}${OWN_ACTIONS}`;
    }
    const known = new Set([...recent, ...favorites]);
    const list = `<div class="food-list">${found.map(p => foodRow(p, rowSub(p, amount, known.has(p.id)))).join('')}</div>`;
    return forDish ? list + NEW_PART : list + quickRows(quick) + quickButton() + OWN_ACTIONS;
  }
  if (forDish) {
    return `<p class="empty">Начни вводить: рис, морковь, масло. Бери сырые и сухие - как клал в кастрюлю.</p>${NEW_PART}`;
  }
  const favs = favoriteProducts();
  const rec = recent.filter(id => !data.favorites.includes(id)).slice(0, 8)
    .map(id => findProduct(id, allProducts(), data.entries)).filter(Boolean);
  const mine = data.custom.filter(c => !data.favorites.includes(c.id) && !rec.some(r => r.id === c.id))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const own = ui.allOwn ? mine : mine.slice(0, OWN_SHOWN);
  let html = '';
  if (favs.length) html += `<h2 class="list-h">Избранное</h2><div class="food-list">${favs.map(p => foodRow(p, lastSub(p), false)).join('')}</div>`;
  if (rec.length) html += `<h2 class="list-h">Недавнее</h2><div class="food-list">${rec.map(p => foodRow(p, lastSub(p))).join('')}</div>`;
  if (own.length) html += `<h2 class="list-h">Моё</h2><div class="food-list">${own.map(p => foodRow(p, per100Sub(p))).join('')}</div>`;
  if (mine.length > own.length) html += `<button class="btn secondary wide" type="button" data-act="own-all">Показать все · ${mine.length}</button>`;
  html += quickRows(recentQuick(data.entries, '', 3));
  return quickButton() + (html || `<p class="empty">Начни вводить название: гречка, курица, банан. В базе ${PRODUCTS.length} продуктов.</p>`) + OWN_ACTIONS;
}

export function addView() {
  // Короткая подсказка - влезает и на 320px, и показывает, что вес можно писать прямо в поиске.
  const placeholder = ui.forDish ? 'Рис 200 г' : 'Гречка 200 г';
  return `
  <main class="screen sheet">
    <div class="search-top">
      <label class="box search-box"><input id="q" type="search" placeholder="${placeholder}" aria-label="Поиск продукта" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(ui.query ?? '')}"></label>
      <button class="chip" type="button" data-act="back">Отмена</button>
    </div>
    <div id="results">${resultsHTML(ui.query ?? '')}</div>
  </main>`;
}

// Штуки продукта. У старой записи штука могла пропасть из базы - тогда берём её из записи.
function unitsFor(product, unit) {
  const units = product.units ?? [];
  return unit && !units.some(u => u.label === unit.label) ? [...units, unit] : units;
}

const currentGrams = () => (ui.unit ? gramsFor(ui.unit, ui.count) : ui.grams);

function per100Now() {
  const entry = ui.entryId ? data.entries.find(e => e.id === ui.entryId) : null;
  return entry?.per100 ?? ui.product;
}

function resultHTML() {
  const grams = currentGrams();
  if (!Number.isFinite(grams) || grams <= 0) return '<b class="num">-</b> ккал';
  const n = nutrientsFor(per100Now(), grams);
  return `<b class="num">${fmt(n.kcal)}</b> ккал<span class="num">белок ${fmt1(n.protein)} г${ui.unit ? ` · ${fmt1(grams)} г` : ''}</span>`;
}

const amountSuffix = () => (ui.unit ? (ui.unit.label.startsWith('шт') ? 'шт' : '') : 'г');

function customSource(c) {
  if (c.kind !== 'dish') return 'Мой продукт: цифры с упаковки.';
  const names = c.parts.slice(0, 6).map(part => `${part.name} ${fmt1(part.grams)} г`).join(', ');
  const more = c.parts.length > 6 ? ` и ещё ${c.parts.length - 6}` : '';
  const weight = c.cookedGrams
    ? `Вес готового - ${fmt(c.cookedGrams)} г.`
    : 'Готовое блюдо не взвешено, поэтому цифры на 100 г примерные.';
  return `Моё блюдо: ${esc(names)}${more}. ${weight}${c.servings ? ` Порций: ${c.servings}.` : ''}`;
}

// День, в который пойдёт запись: выбранный в форме, у записи - её день, иначе открытый на главном.
const formDay = () => ui.date ?? (ui.entryId ? data.entries.find(e => e.id === ui.entryId)?.date : null) ?? shownDay();

export function submitLabel() {
  if (ui.entryId) return 'Сохранить';
  return recordLabel(formDay());
}

// И в уведомлении после записи: «за вчера», а с прошлого дня на сегодня - «на сегодня».
function savedWhen(date) {
  if (date !== dayKey()) return ` за ${dayWord(date)}`;
  return shownDay() === dayKey() ? '' : ' на сегодня';
}

// Что напишем на кнопке: открыт прошлый день, а записываем на сегодня - говорим это прямо.
function recordLabel(day) {
  if (day === dayKey()) return shownDay() === dayKey() ? 'Записать' : 'Записать на сегодня';
  return isDate(day) ? `Записать за ${dayWord(day, true)}` : 'Записать';
}

export function portionView() {
  const p = ui.product;
  const forDish = ui.forDish;
  const editing = Boolean(ui.entryId);
  const editingPart = forDish && ui.partIndex != null;
  const per100 = per100Now();
  const units = unitsFor(p, ui.unit);
  const custom = customById(p.id);
  const fav = data.favorites.includes(p.id);
  const idx = ui.unit ? units.findIndex(u => u.label === ui.unit.label) : -1;
  const amount = ui.unit ? ui.count : ui.grams;
  const unitSeg = units.length ? `
      <div class="seg unit-seg">
        <label><input type="radio" name="unit" value="-1"${idx === -1 ? ' checked' : ''}><span>граммы</span></label>
        ${units.map((u, i) => `<label><input type="radio" name="unit" value="${i}"${idx === i ? ' checked' : ''}><span>${esc(unitTitle(u.label))}</span></label>`).join('')}
      </div>` : '';
  // Номер в USDA нужен редко - он свёрнут.
  const source = custom
    ? `<p class="src">${customSource(custom)}</p>`
    : p.fdc
      ? `<details class="src src-more"><summary>Источник данных</summary><p>${SOURCE.name}, № ${esc(p.fdc)}.</p></details>`
      : '<p class="src">Цифры на 100 г сохранены в записи.</p>';
  const topActions = forDish ? '' : `
      <div class="top-actions">
        ${custom && !editing ? '<button class="chip" type="button" data-act="edit-custom">Изменить</button>' : ''}
        <button class="chip star${fav ? ' on' : ''}" type="button" data-act="fav" aria-pressed="${fav}">${fav ? '★ В избранном' : '☆ В избранное'}</button>
      </div>`;
  const buttons = forDish
    ? `${editingPart ? '<button class="btn secondary" type="button" data-act="remove-part">Убрать</button>' : ''}
      <button class="btn primary" type="submit" form="portion-form">${editingPart ? 'Сохранить' : 'Добавить в блюдо'}</button>`
    : `${editing ? '<button class="btn secondary" type="button" data-act="delete-entry">Удалить</button>' : ''}
      <button class="btn primary" type="submit" form="portion-form" id="portion-submit">${submitLabel()}</button>`;
  // Поле дня - только когда он важен: правим запись или записываем не на сегодня. Сегодня - без лишнего.
  const day = forDish ? null : formDay();
  const dayRow = !forDish && (editing || day !== dayKey())
    ? `<label class="time-row"><span>День</span><input type="date" name="date" max="${dayKey()}" value="${esc(day)}" aria-describedby="err-date"></label>
      <p class="err" id="err-date"></p>`
    : '';
  return `
  <main class="screen sheet">
    <header class="sheet-top">
      <button class="chip" type="button" data-act="back">← Назад</button>
      ${topActions}
    </header>
    <h1 class="p-name">${esc(p.name)}</h1>
    <p class="lead num">На 100 г: ${fmt(per100.kcal)} ккал · Б ${fmt1(per100.protein)} · Ж ${fmt1(per100.fat)} · У ${fmt1(per100.carbs)}</p>
    <form id="portion-form" class="portion" novalidate>
      ${unitSeg}
      <div class="stepper">
        <button class="step" type="button" data-act="step" data-dir="-1" aria-label="Меньше">−</button>
        <span class="box" data-box="amount"><input name="amount" inputmode="decimal" autocomplete="off" value="${esc(fmt1(amount))}" aria-label="Сколько" aria-describedby="err-amount"><i id="amount-unit">${amountSuffix()}</i></span>
        <button class="step" type="button" data-act="step" data-dir="1" aria-label="Больше">+</button>
      </div>
      <div class="presets" id="presets"${ui.unit ? ' hidden' : ''}>${PRESETS.map(g => `<button class="chip" type="button" data-act="preset" data-g="${g}" aria-pressed="${ui.grams === g}">${g} г</button>`).join('')}</div>
      <p class="err" id="err-amount"></p>
      <div class="p-result" id="p-result">${resultHTML()}</div>
      ${dayRow}
      ${forDish ? '' : `<label class="time-row"><span>Время</span><input type="time" name="time" value="${esc(ui.time ?? timeOf(new Date()))}"></label>`}
    </form>
    ${forDish ? '' : `<div class="price-block" id="price-block">${priceBlockHTML()}</div>`}
    ${p.note ? `<p class="src">${esc(p.note)}</p>` : ''}
    ${source}
    <div class="bar">${buttons}</div>
  </main>`;
}

// entry - правим запись; amount - количество из поиска («гречка 200»); preset и date - повтор прошлой записи.
// Во всех случаях только подставляем в форму, ничего не записываем.
export function openPortion(product, { entry = null, amount = null, preset = null, date = null } = {}) {
  const forDish = Boolean(ui.forDish);
  const portion = entry
    ? { unit: entry.unit ?? null, count: entry.unit ? entry.count : null, grams: entry.grams }
    : preset ?? portionFromAmount(product, amount) ?? defaultPortion(product, forDish ? [] : data.entries);
  setUi({ ...ui, product, entryId: entry?.id ?? null, partIndex: null, ...portion, time: entry?.time ?? null, date, forDish, packOpen: false });
  if (!forDish) initPrice(entry);
  push('portion', { forDish });
}

// Продукт записи: из базы, а если его там больше нет - из самой записи.
export const productOf = entry => findProduct(entry.productId, allProducts(), data.entries)
  ?? { id: entry.productId, name: entry.name, ...entry.per100 };

export const canRepeat = e => Boolean(e.quick || e.per100);

// Прошлую запись - на сегодня: та же еда и порция, вес и цену можно поправить перед записью.
export function repeatToday(entry) {
  setUi({});
  if (entry.quick) return openQuick({ ...quickDraft(entry), date: dayKey() });
  if (!canRepeat(entry)) return;
  const product = productOf(entry);
  // Штуку берём нынешнюю: её вес могли поправить.
  const unit = entry.unit ? product.units?.find(u => u.label === entry.unit.label) ?? entry.unit : null;
  openPortion(product, {
    preset: { unit, count: unit ? entry.count : null, grams: unit ? gramsFor(unit, entry.count) : entry.grams },
    date: dayKey()
  });
}

// Продукт в блюде: поправить вес или убрать.
export function openPart(i) {
  const part = draft?.parts[i];
  if (!part) return;
  const product = findProduct(part.productId, allProducts(), [])
    ?? { id: part.productId, name: part.name, ...part.per100, units: part.unit ? [part.unit] : [] };
  setUi({ ...ui, product, entryId: null, partIndex: i, unit: part.unit, count: part.count, grams: part.grams, forDish: true, packOpen: false });
  push('portion', { forDish: true });
}

export function refreshPortion() {
  const input = document.querySelector('#portion-form [name="amount"]');
  if (!input) return;
  document.getElementById('amount-unit').textContent = amountSuffix();
  document.getElementById('p-result').innerHTML = resultHTML();
  const presets = document.getElementById('presets');
  presets.hidden = Boolean(ui.unit);
  for (const b of presets.children) b.setAttribute('aria-pressed', String(ui.grams === Number(b.dataset.g)));
  const priceInput = document.querySelector('#price-block [name="price"]');
  if (priceInput && !ui.price?.typed) {
    const v = currentPrice();
    priceInput.value = v == null ? '' : String(v);
  }
}

/* ---------- Цена порции ---------- */

const pieceUnits = p => (p.units ?? []).filter(u => u.label.startsWith('шт'));

// Что сейчас вписано в блоке «Цена упаковки»: ошибки или готовая цена.
function readPack() {
  const unit = ui.pack.unit >= 0 ? pieceUnits(ui.product)[ui.pack.unit] ?? null : null;
  const price = parseNumber(ui.pack.price);
  const amount = parseNumber(ui.pack.amount);
  const check = validatePackPrice({ price, amount, unit });
  return check.ok ? { ok: true, record: makePackPrice({ price, amount, unit }) } : { ok: false, errors: check.errors };
}

// Блок открыт и в нём вписали что-то своё (не то, что было сохранено, и не стёрли всё).
const packTouched = () => Boolean(ui.packOpen && (ui.pack.price.trim() || ui.pack.amount.trim()) &&
  (ui.pack.price !== ui.packInitial.price || ui.pack.amount !== ui.packInitial.amount || ui.pack.unit !== ui.packInitial.unit));

// Ещё не сохранённая цена упаковки: по ней сразу показываем стоимость порции.
function pendingPack() {
  if (!packTouched()) return null;
  const r = readPack();
  return r.ok ? r.record : null;
}

// Цена порции: вписанная руками, иначе - по цене за грамм (упаковка, продукты блюда, прошлый раз).
const currentPrice = () => (ui.price?.typed
  ? ui.price.value
  : costFor(pendingPack() ? packRate(pendingPack()) : ui.rateInfo?.rate ?? null, currentGrams()));

export function initPrice(entry) {
  ui.rateInfo = entry
    ? (Number.isFinite(entry.price) && entry.grams > 0 ? { rate: entry.price / entry.grams, from: 'entry' } : { rate: null, from: null })
    : priceRate(ui.product, { prices: data.prices, entries: data.entries });
  ui.price = { typed: false, value: null };
  const rec = data.prices[ui.product.id];
  const unitIdx = rec?.unit ? pieceUnits(ui.product).findIndex(u => u.label === rec.unit.label) : -1;
  ui.pack = rec
    ? { price: String(rec.price), amount: String(unitIdx >= 0 ? rec.count : rec.grams).replace('.', ','), unit: unitIdx }
    : { price: '', amount: '', unit: -1 };
  ui.packInitial = { ...ui.pack };
}

export function priceNote() {
  const r = ui.rateInfo ?? {};
  const isDish = customById(ui.product.id)?.kind === 'dish';
  const link = label => (isDish ? '' : ` <button class="link" type="button" data-act="pack-toggle">${label}</button>`);
  if (!ui.price?.typed && pendingPack()) return 'По этой цене упаковки. Запомнится вместе с записью.';
  if (ui.price?.typed) {
    return ui.price.value == null ? `Без цены: в деньги не пойдёт.${link('Цена упаковки')}` : `Своя сумма для этой записи.${link('Цена упаковки')}`;
  }
  if (r.from === 'pack') {
    const p = r.pack;
    const amount = p.unit ? `${fmt1(p.count)} ${esc(p.unit.label)}` : `${fmt1(p.grams)} г`;
    // Не просто «Изменить»: такая кнопка наверху есть у своего продукта.
    return `По цене упаковки: ${fmt(p.price)} ₸ за ${amount}, цена от ${esc(fmtDate(p.date))}.${link('Изменить цену')}`;
  }
  if (r.from === 'dish') return `По ценам продуктов: ${fmt(r.cost)} ₸ за всё блюдо (${fmt(r.total)} г).`;
  if (r.from === 'last') return `Как в прошлый раз (${esc(fmtDate(r.last.date))}): ${fmt(r.last.price)} ₸ за ${fmt1(r.last.grams)} г.${link('Цена упаковки')}`;
  if (r.from === 'entry') return `Цена этой записи.${link('Цена упаковки')}`;
  if (r.partial) {
    return `Без цены: ${esc(r.partial.missing.join(', '))}. Остальные продукты - ${fmt(r.partial.cost)} ₸ за всё блюдо, это не вся стоимость. Можно вписать сумму.`;
  }
  return isDish
    ? 'Необязательно. У продуктов блюда нет цен - можно вписать сумму.'
    : 'Необязательно. Доставка - впиши сумму. Из магазина - <button class="link" type="button" data-act="pack-toggle">укажи цену упаковки</button>, дальше посчитается само.';
}

function packHTML() {
  if (!ui.packOpen) return '';
  const pieces = pieceUnits(ui.product);
  const pk = ui.pack;
  const unitSeg = pieces.length ? `
      <div class="seg unit-seg">
        <label><input type="radio" name="packUnit" value="-1"${pk.unit < 0 ? ' checked' : ''}><span>в граммах</span></label>
        ${pieces.map((u, i) => `<label><input type="radio" name="packUnit" value="${i}"${pk.unit === i ? ' checked' : ''}><span>${esc(u.label)}</span></label>`).join('')}
      </div>` : '';
  const inPieces = pk.unit >= 0;
  return `
      <div class="pack">
        <div class="label">Цена упаковки</div>
        ${unitSeg}
        <div class="pack-row">
          <span class="box" data-box="packPrice"><input name="packPrice" inputmode="numeric" autocomplete="off" placeholder="900" value="${esc(pk.price)}" aria-label="Цена упаковки, тенге" aria-describedby="err-packPrice"><i>₸</i></span>
          <span class="pack-for">за</span>
          <span class="box" data-box="packAmount"><input name="packAmount" inputmode="decimal" autocomplete="off" placeholder="${inPieces ? '10' : '800'}" value="${esc(pk.amount)}" aria-label="${inPieces ? 'Штук в упаковке' : 'Граммов в упаковке'}" aria-describedby="err-packAmount"><i>${inPieces ? 'шт' : 'г'}</i></span>
        </div>
        <p class="err" id="err-packPrice"></p>
        <p class="err" id="err-packAmount"></p>
        <p class="note">${isCookedGrain(ui.product.name) ? 'Варёное весит в 2-3 раза больше сухого. Цену пачки лучше ставить на сухую крупу и записывать сухой вес. Или сделай своё блюдо - его цена посчитается по продуктам.' : 'Молоко и сок: 1 л - это примерно 1000 г.'}</p>
        <div class="actions">
          <button class="btn primary small" type="button" data-act="pack-save">Запомнить цену</button>
          ${data.prices[ui.product.id] ? '<button class="btn secondary small" type="button" data-act="pack-remove">Убрать цену</button>' : ''}
        </div>
      </div>`;
}

function priceBlockHTML() {
  const price = currentPrice();
  return `
      <label class="price-row"><span>Цена</span>
        <span class="box price-box" data-box="price"><input name="price" inputmode="numeric" autocomplete="off" placeholder="нет" value="${price == null ? '' : esc(String(price))}" aria-describedby="err-price"><i>₸</i></span>
      </label>
      <p class="err" id="err-price"></p>
      <p class="price-note" id="price-note">${priceNote()}</p>
      ${packHTML()}`;
}

export function refreshPriceBlock() {
  const block = document.getElementById('price-block');
  if (block) block.innerHTML = priceBlockHTML();
}

export function togglePack() {
  ui.packOpen = !ui.packOpen;
  refreshPriceBlock();
  if (ui.packOpen) {
    const input = document.querySelector('[name="packPrice"]');
    input?.closest('.pack').scrollIntoView({ block: 'center', behavior: 'smooth' });
    input?.focus({ preventScroll: true });
  }
}

// Цена и её подпись - без перерисовки полей упаковки, чтобы не сбить ввод.
function refreshPrice() {
  const input = document.querySelector('#price-block [name="price"]');
  if (!input) return;
  const price = currentPrice();
  input.value = price == null ? '' : String(price);
  document.getElementById('price-note').innerHTML = priceNote();
}

// Печатают в блоке упаковки - порция пересчитывается сразу. Готовая цена упаковки главнее суммы,
// вписанной до этого руками.
export function onPackInput() {
  showErrors(['packPrice', 'packAmount'], {});
  if (pendingPack()) ui.price = { typed: false, value: null };
  refreshPrice();
}

export function savePack() {
  const p = ui.product;
  const r = readPack();
  showErrors(['packPrice', 'packAmount'], r.errors ?? {});
  if (!r.ok) return;
  if (!save(d => { d.prices[p.id] = r.record; }, savePack)) return;
  ui.rateInfo = priceRate(p, { prices: data.prices, entries: data.entries });
  ui.price = { typed: false, value: null };
  ui.packInitial = { ...ui.pack };
  ui.packOpen = false;
  refreshPriceBlock();
  toast('Цена запомнена. Дальше стоимость порции посчитается сама.');
}

export function removePack() {
  const id = ui.product.id;
  if (!save(d => { delete d.prices[id]; }, removePack)) return;
  const entry = ui.entryId ? data.entries.find(e => e.id === ui.entryId) : null;
  initPrice(entry);
  ui.packOpen = false;
  refreshPriceBlock();
  toast('Цена упаковки убрана');
}

export function setAmount(value) {
  if (ui.unit) ui.count = value;
  else ui.grams = value;
  const input = document.querySelector('#portion-form [name="amount"]');
  if (input) input.value = Number.isFinite(value) ? fmt1(value) : '';
  showErrors(['amount'], {});
  refreshPortion();
}

export function step(dir) {
  setAmount(stepAmount(ui.unit ? ui.count : ui.grams, dir, ui.unit));
}

export function changeUnit(value) {
  const units = unitsFor(ui.product, ui.unit);
  const grams = currentGrams();
  const i = Number(value);
  if (i < 0) {
    ui.unit = null;
    ui.count = null;
    ui.grams = Number.isFinite(grams) && grams > 0 ? grams : 100;
    setAmount(ui.grams);
  } else {
    ui.unit = units[i];
    ui.count = 1;
    setAmount(1);
  }
}

export function submitPortion(form) {
  const amount = parseNumber(form.elements.namedItem('amount').value);
  if (ui.unit) ui.count = amount;
  else ui.grams = amount;
  const portion = { unit: ui.unit, count: ui.count, grams: currentGrams() };
  const check = validatePortion(portion);
  if (!check.ok) {
    showErrors(['amount'], { amount: check.error });
    return;
  }
  if (ui.forDish) return savePart(portion);
  // Открытый и заполненный блок «Цена упаковки» сохраняем вместе с записью. Заполнен наполовину
  // или с ошибкой - показываем ошибку и ничего не теряем.
  let pack = null;
  if (packTouched()) {
    const r = readPack();
    showErrors(['packPrice', 'packAmount'], r.errors ?? {});
    if (!r.ok) {
      const bad = document.querySelector(`[name="${r.errors.packPrice ? 'packPrice' : 'packAmount'}"]`);
      bad?.closest('.pack').scrollIntoView({ block: 'center', behavior: 'smooth' });
      bad?.focus({ preventScroll: true });
      return;
    }
    pack = r.record;
  }
  const price = currentPrice();
  const priceCheck = validatePrice(price);
  if (!priceCheck.ok) {
    showErrors(['price'], { price: priceCheck.error });
    document.querySelector('[name="price"]')?.focus();
    return;
  }
  const dateInput = form.elements.namedItem('date');
  const date = dateInput ? dateInput.value : dayKey();
  if (dateInput && !(isDate(date) && date <= dayKey())) {
    showErrors(['date'], { date: 'Выбери день не позже сегодняшнего.' });
    dateInput.focus();
    return;
  }
  // Записываем на сегодня и время не трогали - берём время нажатия, а не открытия формы.
  const time = !ui.entryId && !dateInput && ui.time == null ? '' : form.elements.namedItem('time').value;
  const retry = () => document.getElementById('portion-form')?.requestSubmit();
  const productId = ui.product.id;
  let entry;
  const ok = save(d => {
    if (ui.entryId) {
      const i = d.entries.findIndex(e => e.id === ui.entryId);
      if (i < 0) return false;
      entry = updateEntry(d.entries[i], { ...portion, time, date, price });
      d.entries[i] = entry;
    } else {
      entry = makeEntry({ product: ui.product, ...portion, time, date, price, id: newId() });
      d.entries.push(entry);
    }
    if (pack) d.prices[productId] = pack;
  }, retry);
  if (!ok) return;
  const money = Number.isFinite(entry.price) ? `, ${fmt(entry.price)} ₸` : '';
  const when = savedWhen(entry.date);
  const message = `${ui.entryId ? 'Сохранено' : 'Записано'}${when}: ${entry.name}, ${portionText(entry)}${money}${pack ? '. Цену упаковки запомнили' : ''}`;
  setUi({});
  backToMain();
  toast(message);
}

function savePart(portion) {
  if (!draft) return backToMain();
  const part = makePart(ui.product, portion);
  if (ui.partIndex != null) {
    draft.parts[ui.partIndex] = part;
    goBack(1, 'dish');
  } else {
    draft.parts.push(part);
    goBack(2, 'dish');
  }
}

export function removePart() {
  if (!draft) return backToMain();
  draft.parts.splice(ui.partIndex, 1);
  goBack(1, 'dish');
}

export function deleteEntry() {
  const entry = data.entries.find(e => e.id === ui.entryId);
  if (!entry) return backToMain();
  if (!confirm(`Удалить запись «${[entry.name, portionText(entry)].filter(Boolean).join(', ')}»?`)) return;
  if (!save(d => { d.entries = d.entries.filter(e => e.id !== entry.id); }, deleteEntry)) return;
  setUi({});
  backToMain();
  toast('Запись удалена');
}

export function toggleFavorite() {
  const id = ui.product.id;
  const on = !data.favorites.includes(id);
  const ok = save(d => {
    d.favorites = d.favorites.filter(x => x !== id);
    if (on) d.favorites.push(id);
  }, toggleFavorite);
  if (!ok) return;
  const btn = document.querySelector('[data-act="fav"]');
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? '★ В избранном' : '☆ В избранное';
  toast(on ? 'Добавлено в избранное. Оно на главном экране.' : 'Убрано из избранного');
}

/* ---------- Быстрая запись: что знаем, то и пишем ---------- */

const QUICK_NUMBERS = ['kcal', 'price', 'protein', 'fat', 'carbs', 'grams'];
export const QUICK_FIELDS = ['name', ...QUICK_NUMBERS, 'date', 'time'];

// Поля формы - строки; пустое так и остаётся пустым.
export function quickDraft(entry = null, name = '') {
  return {
    id: null,
    name: entry?.name ?? name,
    ...Object.fromEntries(QUICK_NUMBERS.map(k => [k, numStr(entry?.[k])])),
    date: null,
    time: null
  };
}

export function openQuick(draftFields) {
  ui.quick = draftFields;
  ui.entryId = draftFields.id;
  push('quick');
}

// Новая запись с экрана «Добавить». Нечаянно нажал «назад» - введённые цифры не теряем.
export function newQuick() {
  if (ui.quick && !ui.quick.id && (ui.quick.kcal || ui.quick.price)) return openQuick(ui.quick);
  const fresh = quickDraft(null, ui.newName ?? '');
  if (fresh.name && ui.amount?.unit === 'g') fresh.grams = numStr(ui.amount.value);
  openQuick(fresh);
}

const quickDay = () => ui.quick.date ?? shownDay();

export const quickLabel = () => (ui.quick.id ? 'Сохранить' : recordLabel(quickDay()));

function quickField(name, label, unit, mode = 'decimal') {
  return `
      <div>
        <label class="field"><span class="label">${label}</span>
          <span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" value="${esc(ui.quick[name])}" aria-describedby="err-${name}"><i>${unit}</i></span>
        </label>
        <p class="err" id="err-${name}"></p>
      </div>`;
}

export function quickView() {
  const q = ui.quick;
  const editing = Boolean(q.id);
  const more = QUICK_NUMBERS.slice(2).some(k => q[k]);
  return `
  <main class="screen sheet">
    <header class="sheet-top"><button class="chip" type="button" data-act="back">← Назад</button></header>
    <h1 class="p-name">Быстрая запись</h1>
    <p class="lead">Хватит калорий или цены. Калории на глаз - это оценка. Пустое - «не знаю», не ноль.</p>
    <form id="quick-form" class="edit-form" novalidate>
      <div>
        <label class="field"><span class="label">Что это</span>
          <span class="box text" data-box="name"><input name="name" autocomplete="off" maxlength="60" placeholder="Например, шаурма" value="${esc(q.name)}" aria-describedby="err-name"></span>
        </label>
        <p class="err" id="err-name"></p>
      </div>
      <div>
        <div class="quick-pair">
          ${quickField('kcal', 'Калории за порцию', 'ккал')}
          ${quickField('price', 'Цена', '₸', 'numeric')}
        </div>
        <p class="err" id="err-empty" data-box="empty"></p>
      </div>
      <details class="card quick-more"${more || editing ? ' open' : ''}>
        <summary>БЖУ, вес, день и время</summary>
        <div class="card-body">
          <div class="quick-macros">
            ${quickField('protein', 'Белки', 'г')}
            ${quickField('fat', 'Жиры', 'г')}
            ${quickField('carbs', 'Углев.', 'г')}
          </div>
          ${quickField('grams', 'Вес порции', 'г')}
          <label class="time-row"><span>День</span><input type="date" name="date" max="${dayKey()}" value="${esc(quickDay())}" aria-describedby="err-date"></label>
          <p class="err" id="err-date"></p>
          <label class="time-row"><span>Время</span><input type="time" name="time" value="${esc(q.time ?? timeOf(new Date()))}"></label>
        </div>
      </details>
    </form>
    ${editing ? '' : quickRows(recentQuick(data.entries), 'quick-fill', 'Раньше записывал')}
    <div class="bar">
      ${editing ? '<button class="btn secondary" type="button" data-act="delete-entry">Удалить</button>' : ''}
      <button class="btn primary" type="submit" form="quick-form" id="quick-submit">${quickLabel()}</button>
    </div>
  </main>`;
}

export function submitQuick(form) {
  const q = ui.quick;
  const raw = name => form.elements.namedItem(name).value;
  const n = Object.fromEntries(QUICK_NUMBERS.map(k => [k, parseNumber(raw(k))]));
  const errors = { ...validateQuick({ name: raw('name'), ...n }).errors };
  const price = validatePrice(n.price);
  if (!price.ok) errors.price = price.error;
  const date = raw('date');
  if (!(isDate(date) && date <= dayKey())) errors.date = 'Выбери день не позже сегодняшнего.';
  showErrors(['name', ...QUICK_NUMBERS, 'empty', 'date'], errors);
  const first = Object.keys(errors)[0];
  if (first) {
    // Ошибка в свёрнутой части - раскрываем, чтобы её было видно.
    if (!['name', 'kcal', 'price', 'empty'].includes(first)) form.querySelector('details').open = true;
    form.elements.namedItem(first === 'empty' ? 'kcal' : first)?.focus();
    return;
  }
  // Записываем на сегодня и время не трогали - берём время нажатия.
  const time = !q.id && q.time == null && date === dayKey() ? '' : raw('time');
  const fields = { name: raw('name'), ...n, date, time };
  const retry = () => document.getElementById('quick-form')?.requestSubmit();
  let entry;
  const ok = save(d => {
    if (q.id) {
      const i = d.entries.findIndex(e => e.id === q.id);
      if (i < 0) return false;
      entry = makeQuickEntry({ ...fields, old: d.entries[i] });
      d.entries[i] = entry;
    } else {
      entry = makeQuickEntry({ ...fields, id: newId() });
      d.entries.push(entry);
    }
  }, retry);
  if (!ok) return;
  const when = savedWhen(entry.date);
  const message = `${q.id ? 'Сохранено' : 'Записано'}${when}: ${entry.name}, ${quickSub(entry)}`;
  setUi({});
  backToMain();
  toast(message);
}
