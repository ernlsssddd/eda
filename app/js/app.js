// Запуск приложения, главный экран и обработка нажатий.
import { calcNorm, parseNumber } from './norm.js';
import { dayKey, daySummary, isSunday, macroProgress, remaining, weekRange, weekSpent } from './day.js';
import { KEY, readData } from './storage.js';
import { findProduct, lastPortion, missingNote, portionText } from './food.js';
import { usesMoney } from './money.js';
import { addDays } from './week.js';
import { needsIntro } from './intro.js';
import {
  allProducts, backToMain, broken, capitalize, customById, data, dayWord, depth, draft, esc, exportUnsaved, fmt,
  goToday, hasProfile, hideSaveError, keyToDate, openDay, plural, push, registerViews, render, restoreFile,
  saveError, screen, setBroken, setData, setDepth, setDraft, setScreen, setUi, setViewDay, setWeekKey, showErrors,
  shownDay, stored, toast, ui, viewDay, WEEKDAYS, weekKey
} from './core.js';
import {
  addView, canRepeat, changeUnit, deleteEntry, favoriteProducts, lastSub, newQuick, onPackInput, openPart,
  openPortion, openQuick, portionView, priceNote, productOf, QUICK_FIELDS, quickDraft, quickLabel, quickView,
  refreshPortion, refreshPriceBlock, removePack, removePart, repeatToday, resultsHTML, savePack, setAmount, step,
  submitLabel, submitPortion, submitQuick, toggleFavorite, togglePack
} from './screen-add.js';
import {
  changePackUnit, deleteCustom, dishDraft, dishSumHTML, dishView, energyNote, hasPiece, MACROS, openNewCustom,
  PRODUCT_FIELDS, productDraft, productView, submitDish, submitProduct
} from './screen-own.js';
import {
  brokenView, confirmRestore, hideWeightPoint, installApp, markOfflineReady, nearestWeightPoint, onBackupFile,
  pickBackupFile, removeWeightAt, resetBroken, restoreView, saveBackupFile, saveBrokenFile, setBudget,
  showWeightPoint, submitBudget, submitWeight, updateListPrice, weekView
} from './screen-week.js';
import {
  finishIntro, intro, introView, nextIntroStep, normView, openIntro, profileView, resetManual, setIntroStep,
  skipIntro, submitIntro, submitManual, submitProfile, updateLossNote
} from './screen-profile.js';

window.addEventListener('popstate', e => {
  setDepth(e.state?.d ?? 0);
  if (!depth) setViewDay(null); // начало истории - всегда сегодня
  const s = e.state?.s;
  // Свой продукт изнутри блюда: блюдо ждёт в draft.parent. Ушли с формы - возвращаем блюдо,
  // а недописанный продукт держим при нём.
  if (draft?.parent && s !== 'product') {
    draft.parent.child = draft;
    setDraft(draft.parent);
  }
  ui.forDish = Boolean(e.state?.forDish);
  if (s === 'add') ui.query = e.state.q ?? '';
  if (s === 'add') setScreen('add');
  else if (s === 'portion' && ui.product) setScreen('portion');
  else if (s === 'quick' && ui.quick) setScreen('quick');
  else if ((s === 'product' || s === 'dish') && draft?.kind === s) setScreen(s);
  else if (s === 'day') setScreen('main');
  else if (s === 'week') setScreen('week');
  else if (s === 'norm' && hasProfile()) setScreen('norm');
  else if (s === 'profile') setScreen('profile');
  else if (s === 'restore' && restoreFile) setScreen('restore');
  else if (s === 'intro' && !hasProfile()) { // норма уже есть - старый шаг из истории не показываем
    setIntroStep(e.state.step);
    setScreen('intro');
  } else {
    // Самое начало истории: у нового человека это первый вопрос анкеты.
    setIntroStep(0);
    setScreen(needsIntro(data) ? 'intro' : 'main');
  }
  render();
});

/* ---------- Главный экран ---------- */

function mainView(p) {
  const today = dayKey();
  const shown = shownDay();
  const past = shown !== today;
  // «вчера», «18 декабря» или «сегодня».
  const when = past ? dayWord(shown) : 'сегодня';
  // Без анкеты показываем только съеденное и потраченное: никакой нормы «по умолчанию».
  const n = hasProfile() ? calcNorm(p) : null;
  const day = daySummary(data.entries, shown);
  const week = weekRange(today);
  const weekEntries = data.entries.filter(e => e.date >= week.start && e.date <= week.end);
  const spent = weekSpent(data.entries, today);
  const left = n ? remaining({ norm: n, day, budgetWeek: p.budgetWeek, spentWeek: spent }) : null;
  const mLeft = Number.isFinite(p.budgetWeek) ? Math.round(p.budgetWeek - spent) : null;
  // На узком телефоне дата короче («Чт, 17 дек»), чтобы стрелки и две кнопки влезали в строку.
  const date = keyToDate(shown);
  const dayMonth = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const shortMonth = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
  const dateTitle = `<span class="long">${capitalize(date.toLocaleDateString('ru-RU', { weekday: 'long' }))}, ${dayMonth}</span>` +
    `<span class="short">${WEEKDAYS[(date.getDay() + 6) % 7]}, ${shortMonth}</span>`;

  // Длинные суммы (бюджет в миллионы) - мельче, чтобы не вылезали из плитки.
  const tile = (label, value, unit, cap) => `
      <div class="tile2">
        <div class="tile2-label">${label}</div>
        <div class="tile2-num num${value.length > 9 ? ' longer' : value.length > 6 ? ' long' : ''}">${value}<span>${unit}</span></div>
        <div class="tile2-cap">${cap}</div>
      </div>`;
  const macroTile = (label, values) => `
      <div class="tile2 mac-tile">
        <div class="tile2-label">${label}</div>
        <ul class="mac-list">${values.map(([key, grams]) => `
          <li><i class="mac-dot mac-${key}" aria-hidden="true"></i><span class="mac-name">${macroName(key)}</span><b class="num">${grams} г</b></li>`).join('')}
        </ul>
      </div>`;
  let hero, macros;
  if (n) {
    const kLeft = Math.round(left.kcal);
    const over = kLeft < 0;
    const eatenPct = Math.min(100, (day.kcal / n.kcal) * 100);
    const bigText = `${over ? '+' : ''}${fmt(Math.abs(kLeft))}`;
    const progress = macroProgress(n, day);
    macros = macroTile('Осталось', progress.map(m => {
      const g = Math.round(m.left);
      return [m.key, g < 0 ? `+${fmt(-g)}` : fmt(g)];
    }));
    const kicker = past
      ? (over ? `Норма за ${when} набрана` : `Осталось от нормы за ${when}`)
      : (over ? 'Норма на сегодня набрана' : 'Осталось на сегодня');
    hero = `
      <div class="kicker">${kicker}</div>
      <div class="hero-row">
        <div class="huge${bigText.length > 5 ? ' long' : ''}"><b class="num">${bigText}</b><span>ккал${over ? ' сверх' : ''}</span></div>
        ${macroRing(progress)}
      </div>
      <div class="meter${over ? ' over' : ''}"><i style="width:${eatenPct}%"></i></div>
      <div class="cap num">съедено ${fmt(day.kcal)} из ${fmt(n.kcal)}</div>`;
  } else {
    macros = macroTile('Съедено', Object.keys(MACRO_NAMES).map(key => [key, fmt(day[key])]));
    const fresh = !hasProfile() && !data.entries.length && !data.custom.length && !data.weights.length;
    hero = `
      <div class="kicker">Съедено ${past ? `за ${when}` : 'сегодня'}</div>
      <div class="huge"><b class="num">${fmt(day.kcal)}</b><span>ккал</span></div>
      <button class="btn secondary wide" type="button" data-act="setup">Посчитать мою норму</button>
      <p class="note">С нормой видно, сколько осталось на день.</p>
      ${fresh ? '<p class="lead restore-hint">Всё хранится только на этом телефоне. Есть копия из приложения? <button class="link" type="button" data-act="backup-load">Восстановить из файла</button></p>' : ''}`;
  }
  const withMoney = usesMoney(data.entries, p.budgetWeek);
  // Не у всех записей есть цена - так и пишем: сумма неполная.
  const coverage = (priced, count) => (priced < count ? `<br>цены: ${priced} из ${count}` : '');
  const weekCoverage = coverage(weekEntries.filter(e => Number.isFinite(e.price)).length, weekEntries.length);
  let moneyTile;
  if (!withMoney) moneyTile = '';
  else if (past) moneyTile = tile('Деньги', fmt(day.money), '₸', `за этот день${coverage(day.priced, day.items.length)}`);
  else if (mLeft == null) moneyTile = tile('Деньги', fmt(spent), '₸', `порции за неделю${weekCoverage}`);
  else if (mLeft >= 0) moneyTile = tile('Деньги', fmt(mLeft), '₸', `${isSunday(today) ? 'до конца недели' : 'до воскресенья'}${weekCoverage}`);
  else moneyTile = tile('Деньги', `+${fmt(-mLeft)}`, '₸', `сверх недели${weekCoverage}`);

  // На прошлом дне у записи есть «повторить на сегодня».
  const repeat = e => (past && canRepeat(e)
    ? `<button class="dl-repeat" type="button" data-act="repeat" data-id="${esc(e.id ?? '')}" aria-label="Повторить сегодня: ${esc(e.name ?? '')}"><b aria-hidden="true">↻</b>сегодня</button>`
    : '');
  const list = day.items.length
    ? `<ul class="day-list">${day.items.map(e => `
        <li><button class="dl-row" type="button" data-act="edit-entry" data-id="${esc(e.id ?? '')}">
          <span class="dl-time num">${esc(e.time ?? '')}</span>
          <span class="dl-name">${esc(e.name ?? '')}${entryNote(e)}</span>
          <span class="dl-vals">${entryValues(e)}</span>
        </button>${repeat(e)}</li>`).join('')}</ul>`
    : `<p class="empty">${past ? 'За этот день ничего не записано.' : 'Пока ничего не записано.'} Нажми «Добавить» внизу.</p>`;

  // Избранное - рядом чипов над лентой дня: при 5-8 записях оно не уезжает вниз.
  const favs = favoriteProducts();
  const favRow = favs.length
    ? `<h2 class="list-h fav-h">Избранное</h2><div class="fav-row">${favs.map(favChip).join('')}</div>`
    : '';
  const favHint = favs.length
    ? ''
    : '<h2 class="list-h">Избранное</h2><p class="fav-hint">Отмечай ☆ то, что ешь часто. Оно появится здесь, и записать можно будет в 2 касания.</p>';

  return `
  <main class="screen">
    <header class="main-top">
      <div class="day-nav">
        <button class="day-arrow" type="button" data-act="day-prev" aria-label="День раньше">‹</button>
        <div class="main-date">${dateTitle}</div>
        <button class="day-arrow" type="button" data-act="day-next" aria-label="День позже"${past ? '' : ' disabled'}>›</button>
      </div>
      <div class="top-actions">
        <button class="chip" type="button" data-act="week">Неделя</button>
        ${n ? '<button class="chip" type="button" data-act="norm">Норма</button>' : ''}
      </div>
    </header>
    ${past ? `<div class="past-bar"><span>Открыт прошлый день: ${when}</span><button class="chip" type="button" data-act="today">Сегодня</button></div>` : ''}
    <section class="main-hero">${hero}
    </section>
    <section class="tiles2${withMoney ? '' : ' solo'}">${macros}${moneyTile}</section>
    <p class="note">${gapsNote(day)}</p>
    ${favRow}
    <h2 class="list-h">${past ? capitalize(when) : 'Сегодня'}</h2>
    ${list}
    ${favHint}
    <div class="bar"><button class="btn primary cta" type="button" data-act="add"><span class="plus" aria-hidden="true">+</span>Добавить${past ? ` за ${dayWord(shown, true)}` : ''}</button></div>
  </main>`;
}

// Чип избранного: название и прошлая порция (или калории на 100 г), касание открывает порцию.
function favChip(p) {
  const sub = lastPortion(data.entries, p.id) ? lastSub(p) : `${fmt(p.kcal)} ккал на 100 г`;
  return `<button class="fav-chip" type="button" data-act="pick" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small class="num">${sub}</small></button>`;
}

// Записи без калорий или БЖУ в суммы не идут - одной спокойной строкой. Всё известно - пусто.
function gapsNote({ noKcal, noMacros }) {
  const of = n => `${n} ${plural(n, 'записи', 'записей', 'записей')}`;
  if (noKcal && noKcal === noMacros) return `Калории и БЖУ посчитаны без ${of(noKcal)}, где их нет.`;
  return [noKcal ? `Калории посчитаны без ${of(noKcal)}.` : '', noMacros ? `БЖУ посчитаны без ${of(noMacros)}.` : ''].filter(Boolean).join(' ');
}
const entryNote = e => {
  const text = [portionText(e), missingNote(e)].filter(Boolean).join(' · ');
  return text ? `<small>${esc(text)}</small>` : '';
};
// Есть калории - крупно они, цена под ними. Только цена - крупно она.
function entryValues(e) {
  const price = Number.isFinite(e.price) ? e.price : null;
  if (!Number.isFinite(e.kcal)) return price == null ? '' : `<b class="num">${fmt(price)}</b> ₸`;
  return `<b class="num">${fmt(e.kcal)}</b> ккал${price == null ? '' : `<small class="num">${fmt(price)} ₸</small>`}`;
}

// Кружок БЖУ: снаружи белок, потом жиры, внутри углеводы. Заполнено - сколько съедено от нормы.
// Кольца на три четверти круга: в пустой четверти слева сверху - подписи у начала каждого кольца,
// чтобы не сверять цвета с плиткой.
const MACRO_NAMES = { protein: 'Белок', fat: 'Жиры', carbs: 'Углеводы' };
// На узком телефоне вместо «Углеводы» - «Углев.» (переключает CSS по ширине плитки).
const macroName = key => key === 'carbs'
  ? '<span class="long">Углеводы</span><span class="short">Углев.</span>'
  : MACRO_NAMES[key];
const RING_LABELS = { protein: 'белок', fat: 'жиры', carbs: 'углев.' };
const RING_SWEEP = 0.75; // норма = три четверти круга
function macroRing(macros) {
  const size = 112, stroke = 10, gap = 3, c0 = size / 2;
  let labels = '';
  const rings = macros.map((m, i) => {
    const r = c0 - stroke / 2 - i * (stroke + gap);
    const len = 2 * Math.PI * r;
    const full = RING_SWEEP * len;
    labels += `<text class="ring-label" x="${c0 - 8}" y="${c0 - r}">${RING_LABELS[m.key]}</text>`;
    const arc = m.share > 0
      ? `<circle class="ring-arc mac-${m.key}" cx="${c0}" cy="${c0}" r="${r}" stroke-dasharray="${(m.share * full).toFixed(1)} ${len.toFixed(1)}"/>`
      : '';
    return `<circle class="ring-track" cx="${c0}" cy="${c0}" r="${r}" stroke-dasharray="${full.toFixed(1)} ${len.toFixed(1)}"/>${arc}`;
  }).join('');
  const label = 'Съедено: ' + macros.map(m => `${MACRO_NAMES[m.key].toLowerCase()} ${fmt(m.eaten)} из ${fmt(m.norm)} г`).join(', ');
  return `<svg class="ring" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}"><g fill="none" stroke-width="${stroke}" transform="rotate(-90 ${c0} ${c0})">${rings}</g>${labels}</svg>`;
}

/* ---------- События ---------- */

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'profile-form') submitProfile(e.target);
  else if (e.target.id === 'manual-form') submitManual(e.target);
  else if (e.target.id === 'portion-form') submitPortion(e.target);
  else if (e.target.id === 'quick-form') submitQuick(e.target);
  else if (e.target.id === 'product-form') submitProduct();
  else if (e.target.id === 'dish-form') submitDish();
  else if (e.target.id === 'weight-form') submitWeight(e.target);
  else if (e.target.id === 'intro-form') submitIntro(e.target);
  else if (e.target.id === 'budget-form') submitBudget(e.target);
});

function onFieldChange(e) {
  if (e.target.id === 'q') {
    // Только на ввод. На «change» (когда поле теряет фокус) список не трогаем:
    // иначе касание по продукту попадает в уже заменённую кнопку и теряется.
    if (e.type === 'input' && e.target.value !== ui.query) {
      ui.query = e.target.value;
      // Запрос помним и в истории: «назад» вернёт к нему.
      history.replaceState({ ...history.state, q: ui.query }, '');
      document.getElementById('results').innerHTML = resultsHTML(ui.query);
    }
    return;
  }
  const name = e.target.name;
  if (!name) return;
  showErrors([name], {});
  if (name === 'age' || name === 'height' || name === 'weight') updateLossNote();
  if (name === 'listPrice') {
    if (e.type === 'change') updateListPrice(e.target);
  } else if (screen === 'quick' && ui.quick && QUICK_FIELDS.includes(name)) {
    ui.quick[name] = e.target.value;
    showErrors(['empty'], {});
    if (name === 'date') document.getElementById('quick-submit').textContent = quickLabel();
  } else if (screen === 'product' && draft && PRODUCT_FIELDS.includes(name)) {
    const changed = draft[name] !== e.target.value;
    draft[name] = e.target.value;
    if (MACROS.includes(name)) document.getElementById('note-energy').textContent = energyNote();
    else if (name === 'pieceGrams') document.getElementById('pack-unit').hidden = !(hasPiece() || draft.packUnit === 'pcs');
    else if (name === 'packUnit' && changed) changePackUnit();
  } else if (screen === 'dish' && draft && (name === 'name' || name === 'cookedGrams' || name === 'servings')) {
    draft[name] = e.target.value;
    if (name !== 'name') document.getElementById('dish-sum').innerHTML = dishSumHTML();
  } else if (screen === 'portion') {
    if (name === 'amount') {
      const v = parseNumber(e.target.value);
      if (ui.unit) ui.count = v;
      else ui.grams = v;
      refreshPortion();
    } else if (name === 'unit' && e.type === 'change') changeUnit(e.target.value);
    else if (name === 'time') ui.time = e.target.value;
    else if (name === 'date') {
      ui.date = e.target.value;
      const submit = document.getElementById('portion-submit');
      if (submit) submit.textContent = submitLabel();
    } else if (name === 'price' && e.type === 'input') {
      ui.price = { typed: true, value: parseNumber(e.target.value) };
      document.getElementById('price-note').innerHTML = priceNote();
    } else if (name === 'packPrice') {
      ui.pack.price = e.target.value;
      onPackInput();
    } else if (name === 'packAmount') {
      ui.pack.amount = e.target.value;
      onPackInput();
    } else if (name === 'packUnit' && e.type === 'change') {
      ui.pack.unit = Number(e.target.value);
      // Граммы и штуки не путаем: число от других единиц не переносим.
      ui.pack.amount = ui.pack.unit === ui.packInitial.unit ? ui.packInitial.amount : '';
      refreshPriceBlock();
      onPackInput();
    }
  }
}
document.addEventListener('input', onFieldChange);
document.addEventListener('change', onFieldChange);

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const name = e.target.name;
  if (e.target.id === 'q') {
    // Enter в поиске - взять первый найденный продукт.
    e.preventDefault();
    document.querySelector('#results [data-act="pick"]')?.click();
  } else if (name === 'packPrice' || name === 'packAmount') {
    if (screen !== 'portion') return;
    e.preventDefault();
    savePack();
  } else if (screen === 'quick' && e.target.form?.id === 'quick-form') {
    // Кнопка «Записать» стоит вне формы - Enter на телефоне отправляем сами.
    e.preventDefault();
    e.target.form.requestSubmit();
  } else if (name === 'listPrice') {
    e.preventDefault();
    e.target.blur(); // уход из поля сохраняет цену
  } else if (name === 'price' && screen === 'portion') {
    e.preventDefault();
    document.getElementById('portion-form')?.requestSubmit();
  }
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  const act = el?.dataset.act;
  if (act === 'edit') {
    push('profile');
  } else if (act === 'day-prev') {
    openDay(addDays(shownDay(), -1));
  } else if (act === 'day-next') {
    openDay(addDays(shownDay(), 1));
  } else if (act === 'today') {
    goToday();
  } else if (act === 'open-day') {
    openDay(el.dataset.date);
  } else if (act === 'budget-off') {
    setBudget(null);
  } else if (act === 'intro-nobudget') {
    intro.budgetWeek = null;
    finishIntro();
  } else if (act === 'setup') {
    openIntro();
  } else if (act === 'intro-pick') {
    intro[el.dataset.field] = el.dataset.value;
    nextIntroStep();
  } else if (act === 'intro-skip') {
    skipIntro();
  } else if (act === 'done') {
    backToMain();
  } else if (act === 'norm') {
    push('norm');
  } else if (act === 'week') {
    setWeekKey(viewDay); // из прошлого дня открываем его неделю
    push('week');
  } else if (act === 'week-prev' || act === 'week-next') {
    const start = weekRange(weekKey ?? dayKey()).start;
    setWeekKey(addDays(start, act === 'week-prev' ? -7 : 7));
    render();
  } else if (act === 'weight-remove') {
    removeWeightAt(el.dataset.date);
  } else if (act === 'backup-save') {
    saveBackupFile();
  } else if (act === 'backup-load') {
    pickBackupFile();
  } else if (act === 'restore-confirm') {
    confirmRestore();
  } else if (act === 'install') {
    installApp();
  } else if (act === 'add') {
    setUi({ query: '' });
    push('add');
  } else if (act === 'back') {
    history.back();
  } else if (act === 'pick') {
    if (screen === 'main') setUi({});
    const product = findProduct(el.dataset.id, allProducts(), data.entries);
    if (product) openPortion(product, { amount: screen === 'add' ? ui.amount : null });
  } else if (act === 'edit-entry') {
    setUi({});
    const entry = data.entries.find(x => x.id === el.dataset.id);
    if (entry?.quick) openQuick({ ...quickDraft(entry), id: entry.id, date: entry.date, time: entry.time });
    else if (entry?.per100) openPortion(productOf(entry), { entry });
    else if (entry) toast('Эту запись поправить нельзя: в ней нет цифр на 100 г.');
  } else if (act === 'own-all') {
    ui.allOwn = true;
    document.getElementById('results').innerHTML = resultsHTML(ui.query ?? '');
  } else if (act === 'repeat') {
    const entry = data.entries.find(x => x.id === el.dataset.id);
    if (entry) repeatToday(entry);
  } else if (act === 'quick') {
    newQuick();
  } else if (act === 'quick-repeat') {
    const entry = data.entries.find(x => x.id === el.dataset.id);
    if (entry) openQuick(quickDraft(entry));
  } else if (act === 'quick-fill') {
    const entry = data.entries.find(x => x.id === el.dataset.id);
    if (!entry) return;
    ui.quick = { ...quickDraft(entry), date: ui.quick.date };
    render();
  } else if (act === 'preset') {
    setAmount(Number(el.dataset.g));
  } else if (act === 'step') {
    step(Number(el.dataset.dir));
  } else if (act === 'fav') {
    toggleFavorite();
  } else if (act === 'delete-entry') {
    deleteEntry();
  } else if (act === 'pack-toggle') {
    togglePack();
  } else if (act === 'pack-save') {
    savePack();
  } else if (act === 'pack-remove') {
    removePack();
  } else if (act === 'new-product') {
    openNewCustom('product');
  } else if (act === 'new-dish') {
    openNewCustom('dish');
  } else if (act === 'edit-custom') {
    const c = customById(ui.product?.id);
    if (!c) return;
    setDraft(c.kind === 'dish' ? dishDraft(c) : productDraft(c));
    push(c.kind);
  } else if (act === 'delete-custom') {
    deleteCustom();
  } else if (act === 'add-part') {
    setUi({ query: '', forDish: true });
    push('add', { forDish: true });
  } else if (act === 'edit-part') {
    openPart(Number(el.dataset.i));
  } else if (act === 'remove-part') {
    removePart();
  } else if (act === 'reset-manual') {
    resetManual();
  } else if (act === 'save-retry') {
    saveError?.retry?.();
  } else if (act === 'save-export') {
    exportUnsaved();
  } else if (act === 'save-close') {
    hideSaveError();
  } else if (act === 'broken-save') {
    saveBrokenFile();
  } else if (act === 'broken-reset') {
    resetBroken();
  }
});

// Другая вкладка или окно что-то записали: берём свежие данные. Открытую форму не перерисовываем,
// чтобы не стереть введённое - при сохранении изменение всё равно ляжет на свежие данные.
// Ответ false - обычный экран показывать нельзя (или уже перерисовали).
function reloadData() {
  const r = readData();
  if (r.status === 'corrupt') {
    setBroken(r.raw);
    render();
    return false;
  }
  if (r.status === 'ok') {
    setData(r.data);
    if (broken != null) {
      setBroken(null);
      setScreen('main');
      render();
      return false;
    }
  }
  return broken == null;
}
window.addEventListener('storage', e => {
  if (e.key !== KEY) return;
  if (reloadData() && ['main', 'week', 'norm'].includes(screen) && !document.activeElement?.closest('form')) render(true);
});

// Полночь или смена часового пояса. Вернулись в приложение уже в другой день - открываем сегодня,
// чтобы новая еда не легла в старый прошлый день. Заполняемые формы не трогаем.
let seenDay = dayKey();
function checkDay(resumed = false) {
  const today = dayKey();
  if (today === seenDay) return false;
  seenDay = today;
  if (broken != null) return false;
  if (resumed && screen === 'main' && viewDay) goToday();
  else if ((screen === 'main' || screen === 'week') && !document.activeElement?.closest('form')) render(true);
  return true;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (reloadData() && !checkDay(true) && screen === 'main') render(true);
});
window.addEventListener('pageshow', () => checkDay(true));
window.addEventListener('focus', () => checkDay(true));
setInterval(() => checkDay(), 30000);

// График веса: палец или мышь - ближайшая точка с датой и весом; стрелки - с клавиатуры.
document.addEventListener('pointerdown', e => {
  const chart = e.target.closest('.wt-chart');
  if (chart) showWeightPoint(chart, nearestWeightPoint(chart, e.clientX));
  else document.querySelectorAll('.wt-chart[data-i]').forEach(hideWeightPoint);
});
document.addEventListener('pointermove', e => {
  const chart = e.target.closest('.wt-chart');
  if (chart && e.pointerType === 'mouse') showWeightPoint(chart, nearestWeightPoint(chart, e.clientX));
});
document.addEventListener('pointerout', e => {
  const chart = e.target.closest('.wt-chart');
  if (chart && e.pointerType === 'mouse' && !chart.contains(e.relatedTarget)) hideWeightPoint(chart);
});
document.addEventListener('keydown', e => {
  const chart = e.target.closest?.('.wt-chart');
  if (!chart || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  const pts = JSON.parse(chart.dataset.pts);
  const i = chart.dataset.i == null ? pts.length - 1 : Number(chart.dataset.i) + (e.key === 'ArrowLeft' ? -1 : 1);
  showWeightPoint(chart, i);
});
document.addEventListener('focusout', e => {
  const chart = e.target.closest?.('.wt-chart');
  if (chart) hideWeightPoint(chart);
});

// Вес, порция и цена в списке уже заполнены прошлым числом: касание выделяет его, новое сразу заменяет.
document.addEventListener('focusin', e => {
  const input = e.target;
  if (!['kg', 'amount', 'listPrice'].includes(input.name)) return;
  input.select();
  // Иначе отпускание пальца (мышки) снимает выделение и ставит курсор.
  input.addEventListener('mouseup', up => up.preventDefault(), { once: true });
});

// Повернули телефон или поменяли ширину окна - график перерисовываем под новую ширину.
// Высота не в счёт: она меняется, когда открывается клавиатура.
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  if (screen === 'week' && !document.activeElement?.closest('form')) render(true);
});

document.getElementById('backup-file').addEventListener('change', onBackupFile);

registerViews({
  main: mainView, norm: normView, profile: profileView, add: addView, portion: portionView, quick: quickView,
  product: productView, dish: dishView, week: weekView, restore: restoreView, intro: introView, broken: brokenView
}, { profile: updateLossNote });
render();
if (stored.status === 'unavailable') {
  toast('Браузер не даёт сохранять данные (так бывает в приватном режиме). Записывать здесь не получится.', 10000);
}

// Работа без интернета (app/sw.js). Не вышло - приложение просто работает как сайт,
// и работу без интернета мы не обещаем.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      markOfflineReady();
      if (screen === 'week' && !document.activeElement?.closest('form')) render(true);
    })
    .catch(() => {});
}
