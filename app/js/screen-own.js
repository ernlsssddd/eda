// Свой продукт и своё блюдо.
import { parseNumber } from './norm.js';
import { defaultPortion, findProduct, portionText } from './food.js';
import { dishCost, makePackPrice, packRate, repackPieces, validatePackPrice } from './money.js';
import {
  dishNutrition, energyMismatch, makeCustomProduct, makeDish, MAX_SERVINGS, validateCustomProduct, validateDish
} from './custom.js';
import {
  allProducts, backToMain, customById, data, depth, draft, esc, fmt, fmt1, fmtDate, goBack, newId, numStr, push,
  render, save, setDraft, setScreen, setUi, showErrors, toast, ui
} from './core.js';
import { initPrice } from './screen-add.js';

/* ---------- Свой продукт и своё блюдо ---------- */

export const MACROS = ['kcal', 'protein', 'fat', 'carbs'];
export const PRODUCT_FIELDS = ['name', ...MACROS, 'pieceGrams', 'packPrice', 'packAmount', 'packUnit'];

export function productDraft(c = null, name = '') {
  const rec = c ? data.prices[c.id] : null;
  // Цену вводили за штуки - так и показываем, а не пересчётом в граммы.
  const pieces = Boolean(rec?.unit && c.units?.length);
  const pack = {
    packPrice: rec ? String(rec.price) : '',
    packAmount: rec ? numStr(pieces ? rec.count : rec.grams) : '',
    packUnit: pieces ? 'pcs' : 'g'
  };
  return {
    kind: 'product',
    id: c?.id ?? null,
    name: c?.name ?? name,
    kcal: numStr(c?.kcal), protein: numStr(c?.protein), fat: numStr(c?.fat), carbs: numStr(c?.carbs),
    pieceGrams: numStr(c?.units?.[0]?.g),
    ...pack,
    packInitial: { ...pack },
    packDate: rec?.date ?? null
  };
}

// Цифры продукта могли поправить после сохранения блюда - берём свежие, если продукт ещё есть.
function refreshPart(part) {
  const p = findProduct(part.productId, allProducts(), []);
  return p
    ? { ...part, name: p.name, per100: { kcal: p.kcal, protein: p.protein, fat: p.fat, carbs: p.carbs } }
    : { ...part };
}

export function dishDraft(c = null, name = '') {
  return {
    kind: 'dish',
    id: c?.id ?? null,
    name: c?.name ?? name,
    parts: c ? c.parts.map(refreshPart) : [],
    cookedGrams: numStr(c?.cookedGrams),
    servings: numStr(c?.servings)
  };
}

const draftHasContent = d => (d.kind === 'dish' ? d.parts.length > 0 : MACROS.some(k => d[k].trim()));

// Новый продукт или блюдо. Недоделанный черновик (случайно нажал «назад») не теряем.
export function openNewCustom(kind) {
  const name = ui.newName ?? '';
  if (ui.forDish && draft?.kind === 'dish') {
    // Новый продукт из поиска ингредиентов: блюдо откладываем и вернёмся к нему.
    const dish = draft;
    setDraft(dish.child && draftHasContent(dish.child) ? dish.child : productDraft(null, name));
    draft.parent = dish;
    push('product', { forDish: true });
    return;
  }
  if (!(draft?.kind === kind && !draft.id && draftHasContent(draft))) {
    setDraft(kind === 'dish' ? dishDraft(null, name) : productDraft(null, name));
  }
  push(kind);
}

function textField(name, label, placeholder) {
  return `
      <div>
        <label class="field"><span class="label">${label}</span>
          <span class="box text" data-box="${name}"><input name="${name}" autocomplete="off" maxlength="60" placeholder="${placeholder}" value="${esc(draft[name])}" aria-describedby="err-${name}"></span>
        </label>
        <p class="err" id="err-${name}"></p>
      </div>`;
}

function numBox(name, unit, { label = '', mode = 'decimal', placeholder = '', aria = '', suffixId = '' } = {}) {
  const box = `<span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" placeholder="${placeholder}" value="${esc(draft[name])}" aria-describedby="err-${name}"${label ? '' : ` aria-label="${aria || unit}"`}><i${suffixId ? ` id="${suffixId}"` : ''}>${unit}</i></span>`;
  return label ? `<label class="field"><span class="label">${label}</span>${box}</label>` : box;
}

export function energyNote() {
  const n = Object.fromEntries(MACROS.map(k => [k, parseNumber(draft[k])]));
  const expected = energyMismatch(n);
  return expected == null ? '' : `По белкам, жирам и углеводам выходит около ${fmt(expected)} ккал на 100 г. Проверь цифры - сохранить можно и так.`;
}

export function productView() {
  const d = draft;
  const editing = Boolean(d.id);
  return `
  <main class="screen sheet">
    <header class="sheet-top"><button class="chip" type="button" data-act="back">← Назад</button></header>
    <h1 class="p-name">${editing ? 'Мой продукт' : 'Новый продукт'}</h1>
    <p class="lead">Цифры - с упаковки, на 100 г.</p>
    <form id="product-form" class="edit-form" novalidate>
      ${textField('name', 'Название', 'Например, сырок глазированный')}
      <div>
        ${numBox('kcal', 'ккал', { label: 'Калории на 100 г' })}
        <p class="err" id="err-kcal"></p>
      </div>
      <div>
        <div class="row3">
          ${numBox('protein', 'г', { label: 'Белки' })}
          ${numBox('fat', 'г', { label: 'Жиры' })}
          ${numBox('carbs', 'г', { label: 'Углеводы' })}
        </div>
        <p class="err" id="err-protein"></p>
        <p class="err" id="err-fat"></p>
        <p class="err" id="err-carbs"></p>
        <p class="note" id="note-energy">${energyNote()}</p>
      </div>
      <div>
        ${numBox('pieceGrams', 'г', { label: 'Вес 1 штуки <span class="opt">- если ешь штуками</span>' })}
        <p class="err" id="err-pieceGrams"></p>
      </div>
      <fieldset>
        <legend>Цена упаковки <span class="opt">- необязательно</span></legend>
        <div class="seg unit-seg" id="pack-unit"${hasPiece() || d.packUnit === 'pcs' ? '' : ' hidden'}>
          <label><input type="radio" name="packUnit" value="g"${d.packUnit === 'g' ? ' checked' : ''}><span>в граммах</span></label>
          <label><input type="radio" name="packUnit" value="pcs"${d.packUnit === 'pcs' ? ' checked' : ''}><span>в штуках</span></label>
        </div>
        <div class="pack-row">
          ${numBox('packPrice', '₸', { mode: 'numeric', placeholder: '900', aria: 'Цена упаковки, тенге' })}
          <span class="pack-for">за</span>
          ${numBox('packAmount', d.packUnit === 'pcs' ? 'шт' : 'г', { placeholder: d.packUnit === 'pcs' ? '10' : '800', aria: 'Сколько в упаковке', suffixId: 'pack-suffix' })}
        </div>
        <p class="err" id="err-packPrice"></p>
        <p class="err" id="err-packAmount"></p>
        <p class="note">${d.packDate ? `Цена от ${esc(fmtDate(d.packDate))}. ` : ''}Стоимость порции посчитается сама.</p>
      </fieldset>
    </form>
    <div class="bar">
      ${editing ? '<button class="btn secondary" type="button" data-act="delete-custom">Удалить</button>' : ''}
      <button class="btn primary" type="submit" form="product-form">Сохранить</button>
    </div>
  </main>`;
}

export const hasPiece = () => parseNumber(draft.pieceGrams) > 0;

// Переключили «граммы - штуки»: число от других единиц не переносим.
export function changePackUnit() {
  const pcs = draft.packUnit === 'pcs';
  draft.packAmount = draft.packUnit === draft.packInitial.packUnit ? draft.packInitial.packAmount : '';
  const input = document.querySelector('#product-form [name="packAmount"]');
  input.value = draft.packAmount;
  input.placeholder = pcs ? '10' : '800';
  document.getElementById('pack-suffix').textContent = pcs ? 'шт' : 'г';
  showErrors(['packAmount'], {});
}

function focusFirstError(fields, errors) {
  const first = fields.find(f => errors[f]);
  const input = first && document.querySelector(`[name="${first}"]`);
  if (input) {
    input.closest('div, fieldset')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
  } else if (errors.parts) document.getElementById('err-parts')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function submitProduct() {
  const d = draft;
  const fields = {
    name: d.name,
    ...Object.fromEntries(MACROS.map(k => [k, parseNumber(d[k])])),
    pieceGrams: parseNumber(d.pieceGrams)
  };
  const { errors } = validateCustomProduct(fields);
  const packPrice = parseNumber(d.packPrice);
  const packAmount = parseNumber(d.packAmount);
  const packFilled = Boolean(d.packPrice.trim() || d.packAmount.trim());
  const packChanged = ['packPrice', 'packAmount', 'packUnit'].some(k => d[k] !== d.packInitial[k]);
  const unit = d.packUnit === 'pcs' && fields.pieceGrams > 0 ? { label: 'шт', g: fields.pieceGrams } : null;
  if (packFilled && packChanged) {
    Object.assign(errors, validatePackPrice({ price: packPrice, amount: packAmount, unit }).errors);
    if (d.packUnit === 'pcs' && !unit) errors.pieceGrams ??= 'Цена вписана за штуки: укажи вес штуки или выбери «в граммах».';
  }
  showErrors(PRODUCT_FIELDS, errors);
  if (Object.keys(errors).length) return focusFirstError(PRODUCT_FIELDS, errors);

  const old = d.id ? customById(d.id) : null;
  const product = makeCustomProduct(fields, { id: `c-${newId()}`, old });
  saveCustom(product, old, 'product-form', d => {
    if (packChanged) {
      if (packFilled) d.prices[product.id] = makePackPrice({ price: packPrice, amount: packAmount, unit });
      else delete d.prices[product.id];
    } else if (d.prices[product.id]) {
      d.prices[product.id] = repackPieces(d.prices[product.id], product.units);
    }
  });
}

export function dishSumHTML() {
  const d = draft;
  if (!d.parts.length) return '<p class="muted">Добавь продукты - здесь появятся калории блюда.</p>';
  const cooked = parseNumber(d.cookedGrams);
  const n = dishNutrition(d.parts, Number.isFinite(cooked) && cooked > 0 ? cooked : null);
  const servings = parseNumber(d.servings);
  const oneServing = Number.isInteger(servings) && servings >= 1 && servings <= MAX_SERVINGS
    ? `<p class="num">1 порция: ${fmt(n.total.kcal / servings)} ккал, ${fmt(n.grams / servings)} г.</p>`
    : '';
  const cost = dishCost(d.parts, id => packRate(data.prices[id]));
  let costLine = 'Цен у продуктов нет. Сумму можно вписать при записи порции.';
  if (cost.cost != null) {
    costLine = cost.missing.length
      ? `По ценам части продуктов: ${fmt(cost.cost)} ₸ - это не вся стоимость. Без цены: ${esc(cost.missing.join(', '))}.`
      : `По ценам продуктов: ${fmt(cost.cost)} ₸ за всё блюдо.`;
  }
  return `
        <div class="p-result"><b class="num">${fmt(n.per100.kcal)}</b> ккал на 100 г<span class="num">Б ${fmt1(n.per100.protein)} · Ж ${fmt1(n.per100.fat)} · У ${fmt1(n.per100.carbs)} г</span></div>
        <p class="num">Всё блюдо: ${fmt(n.total.kcal)} ккал, ${fmt(n.grams)} г${n.grams !== n.rawGrams ? ` (продукты - ${fmt(n.rawGrams)} г)` : ''}.</p>
        ${oneServing}
        <p class="num">${costLine}</p>`;
}

export function dishView() {
  const d = draft;
  const editing = Boolean(d.id);
  const parts = d.parts.length
    ? `<div class="food-list">${d.parts.map((part, i) => `
          <button class="food-row" type="button" data-act="edit-part" data-i="${i}">
            <span class="fr-name">${esc(part.name)}</span>
            <span class="fr-sub num">${esc(portionText(part))} · ${fmt((part.per100.kcal * part.grams) / 100)} ккал</span>
          </button>`).join('')}</div>`
    : '';
  return `
  <main class="screen sheet">
    <header class="sheet-top"><button class="chip" type="button" data-act="back">← Назад</button></header>
    <h1 class="p-name">${editing ? 'Моё блюдо' : 'Новое блюдо'}</h1>
    <p class="lead">Сложи продукты, как клал в кастрюлю.</p>
    <form id="dish-form" class="edit-form" novalidate>
      ${textField('name', 'Название', 'Например, плов домашний')}
      <div>
        <div class="label">Продукты</div>
        ${parts}
        <button class="btn secondary wide" type="button" data-act="add-part">+ Добавить продукт</button>
        <p class="err" id="err-parts"></p>
      </div>
      <div>
        ${numBox('cookedGrams', 'г', { label: 'Вес готового блюда <span class="opt">- по желанию</span>' })}
        <p class="err" id="err-cookedGrams"></p>
        <details class="why">
          <summary>Зачем взвешивать?</summary>
          <p class="note">Взвесь кастрюлю с едой и вычти вес пустой. Не взвесил - считаем по весу продуктов, но при варке вес меняется: крупа впитывает воду, мясо ужаривается. Тогда цифры на 100 г примерные.</p>
        </details>
      </div>
      <div>
        ${numBox('servings', 'порц.', { label: 'Порций в блюде <span class="opt">- по желанию</span>', mode: 'numeric' })}
        <p class="err" id="err-servings"></p>
        <p class="note">Тогда можно записать порцию, половину или всё блюдо.</p>
      </div>
      <div class="dish-sum" id="dish-sum">${dishSumHTML()}</div>
    </form>
    <div class="bar">
      ${editing ? '<button class="btn secondary" type="button" data-act="delete-custom">Удалить</button>' : ''}
      <button class="btn primary" type="submit" form="dish-form">Сохранить</button>
    </div>
  </main>`;
}

export function submitDish() {
  const d = draft;
  const fields = { name: d.name, parts: d.parts, cookedGrams: parseNumber(d.cookedGrams), servings: parseNumber(d.servings) };
  const { ok, errors } = validateDish(fields);
  showErrors(['name', 'parts', 'cookedGrams', 'servings'], errors);
  if (!ok) return focusFirstError(['name', 'parts', 'cookedGrams', 'servings'], errors);
  const old = d.id ? customById(d.id) : null;
  saveCustom(makeDish(fields, { id: `c-${newId()}`, old }), old, 'dish-form');
}

// Сохранили новое - сразу к порции. Поправили старое - назад к его порции.
function saveCustom(item, old, formId, extra) {
  const dish = draft?.parent ?? null; // продукт заводили из блюда
  const ok = save(d => {
    const i = d.custom.findIndex(c => c.id === item.id);
    if (i < 0) d.custom.push(item);
    else d.custom[i] = item;
    extra?.(d);
  }, () => document.getElementById(formId)?.requestSubmit());
  if (!ok) return;
  setDraft(null);
  if (dish) {
    // Возвращаемся в рецепт: осталось вписать, сколько положил.
    delete dish.child;
    setDraft(dish);
    setUi({ query: ui.query, product: item, entryId: null, partIndex: null, forDish: true, packOpen: false, ...defaultPortion(item, []) });
    history.replaceState({ d: depth, s: 'portion', forDish: true }, '');
    setScreen('portion');
    render();
    toast(`Сохранено: ${item.name}. Теперь - сколько положил.`);
    return;
  }
  if (old) {
    ui.product = item;
    Object.assign(ui, defaultPortion(item, data.entries));
    initPrice(null);
    ui.packOpen = false;
    goBack(1, 'portion');
    toast('Сохранено');
    return;
  }
  setUi({ product: item, entryId: null, partIndex: null, forDish: false, packOpen: false, time: null, date: null, ...defaultPortion(item, data.entries) });
  initPrice(null);
  history.replaceState({ d: depth, s: 'portion' }, '');
  setScreen('portion');
  render();
  toast(`Сохранено: ${item.name}. Теперь - сколько съел.`);
}

export function deleteCustom() {
  const c = customById(draft?.id);
  if (!c) return backToMain();
  if (!confirm(`Удалить «${c.name}»? Прошлые записи останутся.`)) return;
  const ok = save(d => {
    d.custom = d.custom.filter(x => x.id !== c.id);
    d.favorites = d.favorites.filter(x => x !== c.id);
    delete d.prices[c.id];
  }, deleteCustom);
  if (!ok) return;
  setDraft(null);
  setUi({});
  backToMain();
  toast('Удалено. Прошлые записи остались.');
}
