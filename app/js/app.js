// Экраны: «Главный» (этап 2), «Норма» и «Профиль» (этап 1), «Добавить» и «Порция» (этап 3),
// «Свой продукт» и «Своё блюдо», цены (этап 4), «Неделя»: чек недели, вес, копия в файл (этап 5).
import {
  ACTIVITY, FAT_SHARE, GOALS, LIMITS, MAX_DEFICIT, PROTEIN_MAX_SHARE, PROTEIN_PER_KG,
  calcNorm, canSuggestLoss, carryManual, parseNumber, validateManual, validateProfile
} from './norm.js';
import { dayKey, daySummary, isDate, isSunday, macroProgress, pickDay, remaining, weekRange, weekSpent } from './day.js';
import { KEY, applyChange, emptyData, readData, writeData } from './storage.js';
import {
  defaultPortion, findProduct, gramsFor, isCookedGrain, lastPortion, makeEntry, makeQuickEntry, missingNote,
  normalize, nutrientsFor, portionFromAmount, portionText, recentProductIds, recentQuick, searchFood, stepAmount,
  timeOf, updateEntry, validatePortion, validateQuick
} from './food.js';
import { PRODUCTS, SOURCE } from './products.js';
import { costFor, dishCost, makePackPrice, packRate, perDayLeft, priceRate, repackPieces, usesMoney, validatePackPrice, validatePrice } from './money.js';
import {
  dishNutrition, energyMismatch, makeCustomProduct, makeDish, makePart, validateCustomProduct, validateDish
} from './custom.js';
import {
  addDays, addWeight, firstDataDate, latestWeight, profileWithWeight, removeWeight, validateWeight, weekSummary, weightAxis
} from './week.js';
import { MAX_BACKUP_BYTES, backupFileName, backupStats, makeBackup, parseBackup } from './backup.js';
import { INTRO_STEPS, allowedStep, needsIntro, stepErrors } from './intro.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const saveErrorEl = document.getElementById('save-error');

const fmt = n => Math.round(n).toLocaleString('ru-RU');
const fmtDec = n => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
const fmt1 = n => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : '-');
const fmtDate = key => (key ? key.split('-').reverse().join('.') : '');
const val = v => (v == null ? '' : String(v));
const pct = x => Math.round(x * 100);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const yearsWord = n => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'год';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'года';
  return 'лет';
};

const LOSS_NOTE = {
  age: 'Похудение не предлагаем младше 18 лет.',
  bmi: 'При таком росте и весе похудение не предлагаем.'
};
const PROFILE_FIELDS = ['sex', 'age', 'height', 'weight', 'activity', 'goal', 'budgetWeek'];

const stored = readData();
let data = stored.data;
// Текст повреждённого хранилища. Пока он есть, показываем только экран «Записи не читаются».
let broken = stored.status === 'corrupt' ? stored.raw : null;
// Новому человеку сначала анкета по шагам, её можно пропустить. Без неё нормы нет.
const hasProfile = () => Boolean(data.profile) && validateProfile(data.profile).ok;
let screen = needsIntro(data) ? 'intro' : 'main';
let intro = {};          // ответы анкеты, пока норму не посчитали
let introStep = 0;

// Свои продукты и блюда ищутся вместе с базой и стоят выше неё.
const allProducts = () => [...data.custom, ...PRODUCTS];
const customById = id => data.custom.find(c => c.id === id) ?? null;

// Экраны «Добавить», «Порция», «Свой продукт» и «Своё блюдо» ложатся в историю браузера:
// кнопка «назад» на телефоне возвращает на шаг назад, а не закрывает приложение.
// ui - поиск и порция, draft - свой продукт или блюдо, пока его не сохранили.
let ui = {};
let draft = null;
let depth = 0;
history.replaceState({ d: 0 }, '');

/* ---------- Какой день показан на главном ---------- */

// Прошлый день, открытый на главном; null - сегодня. Пока открыт прошлый день, в истории лежит
// один шаг «day»: системная кнопка «назад» возвращает к сегодняшнему.
let viewDay = null;
const shownDay = () => pickDay(viewDay, dayKey());
const baseDepth = () => (viewDay ? 1 : 0);

function openDay(key) {
  if (key >= dayKey()) return goToday();
  viewDay = key;
  if (depth === 0) {
    depth = 1;
    history.pushState({ d: 1, s: 'day' }, '');
  } else if (history.state?.s === 'week') {
    if (depth > 1) return goBack(1, 'main'); // неделю открыли из прошлого дня: его шаг уже есть
    history.replaceState({ d: 1, s: 'day' }, '');
  }
  screen = 'main';
  render();
}

function goToday() {
  viewDay = null;
  if (depth > 0) history.go(-depth);
  depth = 0;
  screen = 'main';
  render();
}

// «вчера» или «18 декабря»: в середине фразы. short - для кнопок: «18 дек».
function dayWord(key, short = false) {
  if (key === addDays(dayKey(), -1)) return 'вчера';
  const d = keyToDate(key);
  const year = d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: short ? 'short' : 'long', ...year }).replace(' г.', '').replace('.', '');
}

// keepScroll - не прыгать наверх (например, после записи веса внизу экрана «Неделя»).
function render(keepScroll = false) {
  if (viewDay && viewDay >= dayKey()) viewDay = null; // сменили часовой пояс или часы
  const views = {
    main: mainView, norm: normView, profile: profileView, add: addView, portion: portionView, quick: quickView,
    product: productView, dish: dishView, week: weekView, restore: restoreView, intro: introView, broken: brokenView
  };
  if (screen === 'portion' && !ui.product) screen = 'main';
  if (screen === 'quick' && !ui.quick) screen = 'main';
  if (screen === 'restore' && !restoreFile) screen = 'main';
  if (screen === 'norm' && !hasProfile()) screen = 'main';
  if ((screen === 'product' || screen === 'dish') && draft?.kind !== screen) screen = 'main';
  if (broken != null && screen !== 'restore') screen = 'broken';
  // Ушли с экрана, где не сохранилось, - подсказка про него больше не к месту.
  if (saveError && saveError.screen !== screen) hideSaveError();
  const y = window.scrollY;
  app.innerHTML = views[screen](data.profile ?? {});
  if (screen === 'profile') updateLossNote();
  window.scrollTo(0, keepScroll ? y : 0);
  if (screen === 'add') document.getElementById('q')?.focus();
  // Новая быстрая запись: сразу в поле, которое осталось заполнить.
  if (screen === 'quick' && !ui.quick.id && !(ui.quick.kcal || ui.quick.price)) {
    document.querySelector(`#quick-form [name="${ui.quick.name ? 'kcal' : 'name'}"]`)?.focus();
  }
  if (screen === 'intro') document.querySelector('#intro-form input')?.focus();
  if (screen === 'product' && !draft.id) {
    document.querySelector(`#product-form [name="${draft.name ? 'kcal' : 'name'}"]`)?.focus();
  }
  if (screen === 'dish' && !draft.name) document.querySelector('#dish-form [name="name"]')?.focus();
}

function push(name, extra = {}) {
  depth += 1;
  history.pushState({ d: depth, s: name, ...extra }, '');
  screen = name;
  render();
}

// Назад на n шагов. Экран рисуем сразу, чтобы второе касание не попало в старый экран.
function goBack(n, target) {
  depth = Math.max(0, depth - n);
  history.go(-n);
  screen = target;
  render();
}

// К главному: к сегодняшнему дню или к открытому прошлому.
function backToMain() {
  const base = baseDepth();
  if (depth > base) {
    history.go(base - depth);
    depth = base;
  }
  screen = 'main';
  render();
}

window.addEventListener('popstate', e => {
  depth = e.state?.d ?? 0;
  if (!depth) viewDay = null; // начало истории - всегда сегодня
  const s = e.state?.s;
  ui.forDish = Boolean(e.state?.forDish);
  if (s === 'add') ui.query = e.state.q ?? '';
  if (s === 'add') screen = 'add';
  else if (s === 'portion' && ui.product) screen = 'portion';
  else if (s === 'quick' && ui.quick) screen = 'quick';
  else if ((s === 'product' || s === 'dish') && draft?.kind === s) screen = s;
  else if (s === 'day') screen = 'main';
  else if (s === 'week') screen = 'week';
  else if (s === 'norm' && hasProfile()) screen = 'norm';
  else if (s === 'profile') screen = 'profile';
  else if (s === 'restore' && restoreFile) screen = 'restore';
  else if (s === 'intro' && !hasProfile()) { // норма уже есть - старый шаг из истории не показываем
    introStep = e.state.step;
    screen = 'intro';
  } else {
    // Самое начало истории: у нового человека это первый вопрос анкеты.
    introStep = 0;
    screen = needsIntro(data) ? 'intro' : 'main';
  }
  render();
});

const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);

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

  const tile = (label, value, unit, cap) => `
      <div class="tile2">
        <div class="tile2-label">${label}</div>
        <div class="tile2-num num">${value}<span>${unit}</span></div>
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

  const list = day.items.length
    ? `<ul class="day-list">${day.items.map(e => `
        <li><button class="dl-row" type="button" data-act="edit-entry" data-id="${esc(e.id ?? '')}">
          <span class="dl-time num">${esc(e.time ?? '')}</span>
          <span class="dl-name">${esc(e.name ?? '')}${entryNote(e)}</span>
          <span class="dl-vals">${entryValues(e)}</span>
        </button></li>`).join('')}</ul>`
    : `<p class="empty">${past ? 'За этот день ничего не записано.' : 'Пока ничего не записано.'} Нажми «Добавить» внизу.</p>`;

  const favs = favoriteProducts();
  const favBlock = favs.length
    ? `<div class="food-list">${favs.map(p => foodRow(p, lastSub(p), false)).join('')}</div>`
    : '<p class="fav-hint">Отмечай ☆ то, что ешь часто. Оно появится здесь, и записать можно будет в 2 касания.</p>';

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
    <h2 class="list-h">${past ? capitalize(when) : 'Сегодня'}</h2>
    ${list}
    <h2 class="list-h">Избранное</h2>
    ${favBlock}
    <div class="bar"><button class="btn primary cta" type="button" data-act="add"><span class="plus" aria-hidden="true">+</span>Добавить${past ? ` за ${dayWord(shown, true)}` : ''}</button></div>
  </main>`;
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

/* ---------- Сохранение ---------- */

// Единственный путь записи. Не сохранилось - возвращаем false: вызывающий не закрывает экран
// и не говорит «Записано». retry повторяет то же действие по кнопке «Повторить».
function save(change, retry) {
  const r = applyChange(data, change);
  data = r.data;
  if (r.ok) {
    hideSaveError();
    askPersistentStorage();
    return true;
  }
  if (r.reason === 'gone') {
    hideSaveError();
    backToMain();
    toast('Это уже удалили в другой вкладке.', 4000);
  } else {
    showSaveError(r, retry);
  }
  return false;
}

const SAVE_ERRORS = {
  quota: 'Не сохранилось: для данных этого сайта на телефоне кончилось место.',
  unavailable: 'Не сохранилось: браузер не даёт записывать (так бывает в приватном режиме).',
  corrupt: 'Не сохранилось: данные на телефоне повреждены. Открой приложение заново.'
};
let saveError = null; // { retry, pending, screen }

function showSaveError(r, retry) {
  clearTimeout(toastTimer);
  toastEl.classList.remove('show');
  saveError = { retry, pending: r.pending ?? data, screen };
  saveErrorEl.innerHTML = `
    <p>${SAVE_ERRORS[r.reason]} Изменение не записано.</p>
    <div class="se-actions">
      ${retry ? '<button class="btn primary small" type="button" data-act="save-retry">Повторить</button>' : ''}
      <button class="btn secondary small" type="button" data-act="save-export">Копию в файл</button>
    </div>
    <button class="se-close" type="button" data-act="save-close" aria-label="Закрыть">✕</button>`;
  saveErrorEl.hidden = false;
}

function hideSaveError() {
  saveError = null;
  saveErrorEl.hidden = true;
  saveErrorEl.innerHTML = '';
}

// Копия вместе с тем, что не записалось.
async function exportUnsaved() {
  if (!saveError) return;
  const now = new Date();
  const how = await giveFile(new File([makeBackup(saveError.pending, now)], backupFileName(now), { type: 'application/json' }));
  if (how) toast(handedText(how, backupFileName(now)), 5000);
}

/* ---------- Повреждённые данные ---------- */

function brokenView() {
  return `
  <main class="screen sheet">
    <h1 class="p-name">Записи не читаются</h1>
    <p class="lead">Данные приложения на этом телефоне повреждены. Ничего не стёрто и не заменено.</p>
    <p class="note">Сначала сохрани их как есть: из такого файла записи, возможно, получится вытащить. Если есть копия из приложения - восстанови из неё.</p>
    <div class="broken-actions">
      <button class="btn primary wide" type="button" data-act="broken-save">Сохранить как есть в файл</button>
      <button class="btn secondary wide" type="button" data-act="backup-load">Восстановить из файла</button>
      <button class="link" type="button" data-act="broken-reset">Начать заново</button>
    </div>
  </main>`;
}

async function saveBrokenFile() {
  const name = `eda-backup-damaged-${dayKey()}.txt`;
  const how = await giveFile(new File([broken], name, { type: 'text/plain' }));
  if (how) toast(handedText(how, name), 5000);
}

function resetBroken() {
  if (!confirm('Начать заново? Повреждённые записи удалятся, вернуть их будет нельзя.')) return;
  const fresh = emptyData();
  if (!writeData(fresh).ok) {
    toast('Не получилось: браузер не даёт записывать.', 6000);
    return;
  }
  data = fresh;
  broken = null;
  screen = needsIntro(data) ? 'intro' : 'main';
  render();
}

// Просим браузер не стирать данные при нехватке места. Один раз за запуск, после первой сохранённой записи.
let persistAsked = false;
function askPersistentStorage() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persisted().then(done => done || navigator.storage.persist()).catch(() => {});
}

let toastTimer;
function toast(message, ms = 2400) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

function showErrors(fields, errors) {
  for (const f of fields) {
    const el = document.getElementById(`err-${f}`);
    if (el) el.textContent = errors[f] || '';
    document.querySelector(`[data-box="${f}"]`)?.classList.toggle('invalid', Boolean(errors[f]));
  }
}

/* ---------- Неделя: чек, вес, копия в файл ---------- */

let weekKey = null;      // любой день показанной недели; null - эта неделя
let restoreFile = null;  // разобранный файл копии, пока замену не подтвердили

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const PRESETS = [50, 100, 150, 200];
const keyToDate = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const dayNum = key => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
const shortDate = key => fmtDate(key).slice(0, 5);
const signed1 = v => (v > 0 ? `+${fmt1(v)}` : fmt1(v));
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

function weekTitle(start, end, today) {
  const current = weekRange(today).start;
  if (start === current) return 'Эта неделя';
  if (start === addDays(current, -7)) return 'Прошлая неделя';
  const s = keyToDate(start), e = keyToDate(end);
  const dm = d => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return s.getMonth() === e.getMonth() ? `${s.getDate()}-${dm(e)}` : `${dm(s)} - ${dm(e)}`;
}

function weekView(p) {
  const today = dayKey();
  const first = firstDataDate(data);
  const s = weekSummary({ entries: data.entries, weights: data.weights, key: weekKey ?? today, today, since: first });
  const n = hasProfile() ? calcNorm(p) : null;
  const isCurrent = s.start === weekRange(today).start;
  const canPrev = first != null && first < s.start;
  const canNext = !isCurrent;

  const withMoney = usesMoney(data.entries, p.budgetWeek);
  const moneyCell = text => (withMoney ? `<span class="num">${text}</span>` : '');

  // Чек: будущие дни и дни до начала пользования пустые и бледные, прошедший день без записей - прочерк.
  // Нажатие на прошедший день (и на сегодня) открывает его на главном.
  const rows = s.days.map((d, i) => {
    const blank = (d.future || d.before) && !d.count;
    let kcal = '', money = '';
    if (!blank) {
      kcal = d.counted ? fmt(d.kcal) : '-';
      money = d.count && d.priced ? fmt(d.money) : '-';
    }
    const cls = `${d.future || blank ? ' future' : ''}${d.date === today ? ' today' : ''}`;
    const cells = `<span>${WEEKDAYS[i]} ${Number(d.date.slice(8))}${d.future ? '' : '<i class="rc-go" aria-hidden="true">›</i>'}</span><span class="num">${kcal}</span>${moneyCell(money)}`;
    return d.future
      ? `
        <div class="rc-row${cls}">${cells}</div>`
      : `
        <button class="rc-row rc-day${cls}" type="button" data-act="open-day" data-date="${d.date}">${cells}</button>`;
  }).join('');

  const line = (label, value) => `
        <div class="rc-line"><span>${label}</span><b class="num">${value}</b></div>`;
  let moneyLines = '';
  if (withMoney && s.pricedCount < s.entriesCount) {
    const many = s.entriesCount % 10 === 1 && s.entriesCount % 100 !== 11 ? 'записи' : 'записей';
    moneyLines += line('Учтены цены', `${s.pricedCount} из ${s.entriesCount} ${many}`);
  }
  if (s.moneyAvg != null) moneyLines += line('Деньги в день, в среднем', `${fmt(s.moneyAvg)} ₸`);
  if (Number.isFinite(p.budgetWeek)) {
    const diff = p.budgetWeek - s.money;
    moneyLines += line('Бюджет недели', `${fmt(p.budgetWeek)} ₸`) +
      (diff >= 0 ? line('Осталось', `${fmt(diff)} ₸`) : line('Сверх бюджета', `${fmt(-diff)} ₸`));
    const perDay = perDayLeft(p.budgetWeek, s.money, s.daysLeft);
    if (perDay != null && s.daysLeft > 1) {
      moneyLines += line(`В день, ещё ${s.daysLeft} ${plural(s.daysLeft, 'день', 'дня', 'дней')}`, `${fmt(perDay)} ₸`);
    }
  }
  const weightChange = s.weightChange == null ? '' : `
        <div class="rc-note num">${signed1(s.weightChange)} кг к прошлой неделе</div>`;

  return `
  <main class="screen sheet">
    <header class="sheet-top">
      <button class="chip" type="button" data-act="back">← Назад</button>
      <div class="top-actions">
        <button class="chip arrow" type="button" data-act="week-prev" aria-label="Неделя раньше"${canPrev ? '' : ' disabled'}>‹</button>
        <button class="chip arrow" type="button" data-act="week-next" aria-label="Неделя позже"${canNext ? '' : ' disabled'}>›</button>
      </div>
    </header>
    <h1 class="wk-title">${weekTitle(s.start, s.end, today)}</h1>
    <section class="rc${withMoney ? '' : ' nomoney'}" aria-label="Чек недели">
      <div class="rc-title">ЧЕК НЕДЕЛИ</div>
      <div class="rc-date num">${shortDate(s.start)} - ${fmtDate(s.end)}</div>
      <div class="rc-row rc-cols"><span>День</span><span>ккал</span>${withMoney ? '<span>₸</span>' : ''}</div>
      ${rows}
      <div class="rc-sep"></div>
      <div class="rc-row rc-total"><span>Итого</span><span class="num">${fmt(s.kcal)}</span>${moneyCell(fmt(s.money))}</div>
      <div class="rc-sep"></div>
      ${line('В среднем за день', s.kcalAvg == null ? '-' : `${fmt(s.kcalAvg)} ккал`)}
      ${n ? line('Норма дня, примерно', `${fmt(n.kcal)} ккал`) : ''}
      ${line('Белок в среднем', s.proteinAvg == null ? '-' : `${fmt(s.proteinAvg)}${n ? ` из ${fmt(n.protein)}` : ''} г`)}
      ${moneyLines}
      ${line('Вес в среднем', s.weightAvg == null ? 'нет взвешиваний' : `${fmt1(s.weightAvg)} кг`)}${weightChange}
      ${line(s.noKcalCount ? 'Дней с калориями' : 'Дней с записями', `${s.daysWithEntries} из ${s.daysTracked}`)}
      ${s.noKcalCount ? line('Записей без калорий', s.noKcalCount) : ''}
      ${s.noMacrosCount > s.noKcalCount ? line('Записей без БЖУ', s.noMacrosCount - s.noKcalCount) : ''}
      <p class="rc-foot">Нажми на день, чтобы открыть его.<br>Средние калории - по дням, где они есть.${s.noMacrosCount ? '<br>Белок посчитан только по записям, где он известен.' : ''}${withMoney ? '<br>₸ - стоимость съеденных порций, не чек из магазина.' : ''}</p>
    </section>
    ${budgetSection(p.budgetWeek)}
    ${weightSection()}
    ${installSection()}
    ${backupSection()}
    <div class="bar"><button class="btn primary" type="button" data-act="back">Готово</button></div>
  </main>`;
}

// Бюджет можно задать, поменять и отключить без анкеты нормы. Отключение не трогает цены.
function budgetSection(budget) {
  const has = Number.isFinite(budget);
  return `
    <details class="card budget-card" id="budget-card">
      <summary>${has ? `Бюджет на неделю: ${fmt(budget)} ₸` : 'Задать бюджет на неделю'}</summary>
      <form id="budget-form" class="card-body" novalidate>
        <label class="field"><span class="label">Тенге в неделю</span>
          <span class="box" data-box="budget"><input name="budget" inputmode="numeric" autocomplete="off" placeholder="21000" value="${has ? budget : ''}" aria-describedby="err-budget"><i>₸</i></span>
        </label>
        <p class="err" id="err-budget"></p>
        <div class="actions">
          <button class="btn primary small" type="submit">Сохранить</button>
          ${has ? '<button class="btn secondary small" type="button" data-act="budget-off">Отключить</button>' : ''}
        </div>
        <p class="note">${has ? 'Отключишь - записи и цены останутся.' : 'Покажем, сколько остаётся до воскресенья.'}</p>
      </form>
    </details>`;
}

function setBudget(value) {
  const retry = () => setBudget(value);
  if (!save(d => { d.profile = { ...(d.profile ?? {}), budgetWeek: value }; }, retry)) return;
  render(true);
  toast(value == null ? 'Бюджет отключён. Цены и записи на месте.' : `Бюджет на неделю: ${fmt(value)} ₸`);
}

function submitBudget(form) {
  const value = parseNumber(form.elements.namedItem('budget').value);
  const bad = value == null || Boolean(validateProfile({ budgetWeek: value }).errors.budgetWeek);
  showErrors(['budget'], bad ? { budget: 'Введи сумму в тенге, целым числом, например 21000.' } : {});
  if (!bad) setBudget(value);
}

function weightSection() {
  const today = dayKey();
  const list = data.weights;
  const last = latestWeight(list);
  const todayW = list.find(w => w.date === today);
  const value = todayW?.kg ?? last?.kg ?? data.profile?.weight;
  const info = todayW
    ? `Сегодня записано ${fmt1(todayW.kg)} кг, можно исправить.`
    : last ? `Последний раз: ${fmtDate(last.date)}, ${fmt1(last.kg)} кг.` : 'Взвешиваний пока нет.';
  const rows = [...list].reverse().map(w => `
          <li><span class="num">${fmtDate(w.date)}</span><b class="num">${fmt1(w.kg)} кг</b><button class="link" type="button" data-act="weight-remove" data-date="${esc(w.date)}">Удалить</button></li>`).join('');
  return `
    <section class="wt">
      <h2 class="list-h">Вес</h2>
      ${weightChart(list)}
      <form id="weight-form" class="wt-form" novalidate>
        <label class="field"><span class="label">Вес сегодня</span>
          <span class="box" data-box="kg"><input name="kg" inputmode="decimal" autocomplete="off" value="${value == null ? '' : esc(fmt1(value))}" aria-describedby="err-kg note-kg"><i>кг</i></span>
        </label>
        <button class="btn primary small" type="submit">${todayW ? 'Исправить' : 'Записать'}</button>
      </form>
      <p class="err" id="err-kg"></p>
      <p class="note" id="note-kg">${info} Норма считается от последнего веса.</p>
      ${list.length ? `
      <details class="card">
        <summary>Все взвешивания · ${list.length}</summary>
        <ul class="wt-list">${rows}
        </ul>
      </details>` : ''}
    </section>`;
}

// График веса: одна линия, ось - даты по порядку, без подписи у каждой точки.
// Касание или наведение показывает дату и вес; полный список - в «Все взвешивания».
const chartWidth = () => Math.max(240, Math.min(480, window.innerWidth) - 40 - 18);
function weightChart(list) {
  if (list.length < 2) {
    return list.length ? '<p class="note wt-empty">Запиши вес в другой день - появится график.</p>' : '';
  }
  const W = chartWidth(), H = 160, L = 34, R = 42, T = 10, B = 24;
  const days = list.map(w => dayNum(w.date));
  const span = Math.max(1, days[days.length - 1] - days[0]);
  const kgs = list.map(w => w.kg);
  const { lo, hi, step: stepKg } = weightAxis(kgs);
  const x = d => L + ((d - days[0]) / span) * (W - L - R);
  const y = kg => T + (1 - (kg - lo) / (hi - lo)) * (H - T - B);
  const r1 = v => Math.round(v * 10) / 10;

  let grid = '';
  for (let i = 0; lo + i * stepKg <= hi + 1e-9; i += 1) {
    const v = r1(lo + i * stepKg);
    const gy = r1(y(v));
    grid += `<line class="wt-grid" x1="${L}" x2="${W - R + 8}" y1="${gy}" y2="${gy}"/><text class="wt-tick" x="${L - 6}" y="${gy}">${fmt1(v)}</text>`;
  }
  const pts = list.map((w, i) => [r1(x(days[i])), r1(y(w.kg)), w.date, w.kg]);
  const path = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px} ${py}`).join(' ');
  const showDots = pts.length <= 40;
  const dots = (showDots ? pts : pts.slice(-1)).map(([px, py]) => `<circle class="wt-dot" cx="${px}" cy="${py}" r="4"/>`).join('');
  const [lx, ly, , lkg] = pts[pts.length - 1];
  const firstW = list[0];
  const label = `График веса: ${list.length} ${plural(list.length, 'взвешивание', 'взвешивания', 'взвешиваний')}, ` +
    `${fmtDate(firstW.date)} - ${fmt1(firstW.kg)} кг, ${fmtDate(lkgDate(list))} - ${fmt1(lkg)} кг.`;
  return `
      <div class="wt-chart" data-w="${W}" data-h="${H}" data-pts="${esc(JSON.stringify(pts))}">
        <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" tabindex="0" aria-label="${esc(label)}">
          ${grid}
          <line class="wt-cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
          <path class="wt-line" d="${path}"/>
          ${dots}
          <circle class="wt-hi" cx="0" cy="0" r="6" visibility="hidden"/>
          <text class="wt-end" x="${lx + 9}" y="${ly}">${fmt1(lkg)}</text>
          <text class="wt-x" x="${pts[0][0]}" y="${H - 6}">${shortDate(firstW.date)}</text>
          <text class="wt-x end" x="${lx}" y="${H - 6}">${shortDate(lkgDate(list))}</text>
        </svg>
        <div class="wt-tip" hidden></div>
      </div>`;
}
const lkgDate = list => list[list.length - 1].date;

function showWeightPoint(chart, i) {
  const pts = JSON.parse(chart.dataset.pts);
  const idx = Math.max(0, Math.min(pts.length - 1, i));
  chart.dataset.i = String(idx);
  const [px, py, date, kg] = pts[idx];
  const svg = chart.querySelector('svg');
  const cross = svg.querySelector('.wt-cross');
  const hi = svg.querySelector('.wt-hi');
  cross.setAttribute('x1', px);
  cross.setAttribute('x2', px);
  cross.setAttribute('visibility', 'visible');
  hi.setAttribute('cx', px);
  hi.setAttribute('cy', py);
  hi.setAttribute('visibility', 'visible');
  const tip = chart.querySelector('.wt-tip');
  const b = document.createElement('b');
  b.textContent = `${fmt1(kg)} кг`;
  tip.replaceChildren(b, document.createTextNode(fmtDate(date)));
  tip.hidden = false;
  // Подсказка над точкой, не вылезает за края графика.
  const box = svg.getBoundingClientRect();
  const k = box.width / Number(chart.dataset.w);
  const off = svg.offsetLeft;
  const left = Math.max(0, Math.min(chart.clientWidth - tip.offsetWidth, off + px * k - tip.offsetWidth / 2));
  let top = svg.offsetTop + py * k - tip.offsetHeight - 12;
  if (top < 0) top = svg.offsetTop + py * k + 14;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideWeightPoint(chart) {
  chart.querySelector('.wt-tip').hidden = true;
  chart.querySelectorAll('.wt-cross, .wt-hi').forEach(el => el.setAttribute('visibility', 'hidden'));
  delete chart.dataset.i;
}

// Ближайшая по дате точка к пальцу или мыши.
function nearestWeightPoint(chart, clientX) {
  const pts = JSON.parse(chart.dataset.pts);
  const box = chart.querySelector('svg').getBoundingClientRect();
  const vx = (clientX - box.left) / box.width * Number(chart.dataset.w);
  let best = 0;
  pts.forEach(([px], i) => {
    if (Math.abs(px - vx) < Math.abs(pts[best][0] - vx)) best = i;
  });
  return best;
}

// Норма считается от последнего взвешивания.
function syncProfileWeight(d) {
  const last = latestWeight(d.weights);
  if (!last || !d.profile || d.profile.weight === last.kg) return null;
  const r = profileWithWeight(d.profile, last.kg);
  d.profile = { ...r.profile, updatedAt: new Date().toISOString() };
  return r;
}

const MANUAL_RESET = 'Ручную норму калорий сбросили: цель изменилась.';
const goalChangedText = r => `При таком весе похудение не предлагаем: цель теперь «держать вес».${r.manualReset ? ` ${MANUAL_RESET}` : ''}`;

function submitWeight(form) {
  const kg = parseNumber(form.elements.namedItem('kg').value);
  const check = validateWeight(kg);
  showErrors(['kg'], check.ok ? {} : { kg: check.error });
  if (!check.ok) return;
  let r = null;
  const ok = save(d => {
    d.weights = addWeight(d.weights, { date: dayKey(), kg });
    r = syncProfileWeight(d);
  }, () => document.getElementById('weight-form')?.requestSubmit());
  if (!ok) return;
  render(true);
  if (r?.goalChanged) toast(`Записано. ${goalChangedText(r)}`, 6000);
  else toast(`Записано: ${fmt1(kg)} кг`);
}

function removeWeightAt(date) {
  const w = data.weights.find(x => x.date === date);
  if (!w || !confirm(`Удалить вес ${fmt1(w.kg)} кг за ${fmtDate(date)}?`)) return;
  let r = null;
  const ok = save(d => {
    d.weights = removeWeight(d.weights, date);
    r = syncProfileWeight(d);
  }, () => removeWeightAt(date));
  if (!ok) return;
  render(true);
  if (r?.goalChanged) toast(`Удалено. ${goalChangedText(r)}`, 6000);
  else toast('Удалено');
}

/* ---------- Установка на телефон ---------- */

// Android и компьютер: браузер сам предлагает установку - кнопка «Поставить на экран».
// iPhone так не умеет: показываем, где это в Safari.
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  if (screen === 'week') render(true);
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  if (screen === 'week') render(true);
});
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function installSection() {
  if (isInstalled()) return '';
  const ios = isIOS();
  let how;
  if (installPrompt) how = '<button class="btn primary small" type="button" data-act="install">Поставить на экран</button>';
  else if (ios) how = '<p class="note">В Safari: кнопка «Поделиться» (квадрат со стрелкой вверх) → «На экран «Домой»».</p>';
  else how = '<p class="note">В меню браузера (⋮): «Установить приложение» или «Добавить на главный экран».</p>';
  return `
    <section class="bk inst">
      <h2 class="list-h">На экран телефона</h2>
      <p class="note">Так приложение открывается одним касанием и работает без интернета.${ios ? ' На iPhone это ещё и снижает риск, что Safari сотрёт записи, если долго не заходить. Для надёжности делай копию в файл.' : ''}</p>
      ${how}
    </section>`;
}

async function installApp() {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  await prompt.prompt();
  await prompt.userChoice.catch(() => null);
  if (screen === 'week') render(true);
}

function backupSection() {
  const last = data.lastBackup ? fmtDate(dayKey(new Date(data.lastBackup))) : null;
  return `
    <section class="bk">
      <h2 class="list-h">Копия в файл</h2>
      <p class="note">Всё хранится только на этом телефоне. Если телефон сотрёт данные сайта или ты сменишь телефон, записи вернутся из файла. ${last ? `Последний раз копию выгружали: ${last}.` : 'Копий ещё не было.'}</p>
      <div class="bk-actions">
        <button class="btn primary small" type="button" data-act="backup-save">Сохранить в файл</button>
        <button class="btn secondary small" type="button" data-act="backup-load">Восстановить</button>
      </div>
    </section>`;
}

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// На телефоне - меню «Поделиться» (там есть «Сохранить в Файлы»), если браузер умеет делиться файлом.
// Иначе - обычное скачивание.
// Отдать файл человеку: 'shared' | 'downloaded' | null (отменил или не вышло).
// Сохранился ли файл на самом деле, приложение узнать не может.
async function giveFile(file) {
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return null;
    }
  }
  try {
    downloadFile(file);
    return 'downloaded';
  } catch {
    toast('Не получилось отдать файл. Попробуй ещё раз.', 6000);
    return null;
  }
}

const handedText = (how, name) => (how === 'shared'
  ? `Передали файл ${name}. Проверь, что он сохранился.`
  : `Браузер начал скачивать ${name}. Проверь, что файл есть в загрузках.`);

async function saveBackupFile() {
  const now = new Date();
  const name = backupFileName(now);
  const how = await giveFile(new File([makeBackup(data, now)], name, { type: 'application/json' }));
  if (!how) return;
  if (!save(d => { d.lastBackup = now.toISOString(); }, saveBackupFile)) return;
  if (screen === 'week') render(true);
  toast(handedText(how, name), 5000);
}

function pickBackupFile() {
  const input = document.getElementById('backup-file');
  input.value = '';
  input.click();
}

async function onBackupFile(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  const r = f.size > MAX_BACKUP_BYTES ? { ok: false, error: 'Файл слишком большой - это не копия из приложения.' } : parseBackup(await f.text());
  if (!r.ok) {
    toast(r.error, 6000);
    return;
  }
  restoreFile = { ...r, name: f.name };
  push('restore');
}

function statsList(st) {
  const items = [
    st.hasProfile ? 'Профиль и норма' : 'Профиля нет',
    st.entries
      ? `Еда: ${st.entries} ${plural(st.entries, 'запись', 'записи', 'записей')} за ${st.days} ${plural(st.days, 'день', 'дня', 'дней')}, ${shortDate(st.first)} - ${fmtDate(st.last)}`
      : 'Еда: записей нет',
    `Свои продукты и блюда: ${st.custom}`,
    `Взвешиваний: ${st.weights}`,
    `Цены упаковок: ${st.prices}`
  ];
  return `<ul class="rs-list">${items.map(t => `<li>${t}</li>`).join('')}</ul>`;
}

function restoreView() {
  const f = restoreFile;
  const now = backupStats(data);
  const hasData = now.hasProfile || now.entries || now.custom || now.weights || now.prices || Number.isFinite(data.profile?.budgetWeek);
  const saved = f.savedAt ? `, копия от ${fmtDate(dayKey(new Date(f.savedAt)))}` : '';
  return `
  <main class="screen sheet">
    <header class="sheet-top"><button class="chip" type="button" data-act="back">← Назад</button></header>
    <h1 class="p-name">Восстановить из файла?</h1>
    <p class="lead">${esc(f.name)}${saved}</p>
    <div class="rs-card">
      <div class="tile2-label">В файле</div>
      ${statsList(f.stats)}
    </div>
    ${hasData ? `
    <div class="rs-card">
      <div class="tile2-label">Сейчас в приложении</div>
      ${statsList(now)}
    </div>
    <p class="note">Всё, что сейчас в приложении, заменится данными из файла. Если здесь есть нужное, чего нет в файле, сначала нажми «Назад» и сохрани копию.</p>` : ''}
    ${broken != null ? '<p class="note">Повреждённые данные на этом телефоне заменятся данными из файла. Если не сохранял их как есть - нажми «Назад».</p>' : ''}
    <div class="bar">
      <button class="btn secondary" type="button" data-act="back">Отмена</button>
      <button class="btn primary" type="button" data-act="restore-confirm">Восстановить</button>
    </div>
  </main>`;
}

function confirmRestore() {
  if (!restoreFile) return;
  const written = writeData(restoreFile.data);
  if (!written.ok) {
    showSaveError({ reason: written.reason }, confirmRestore);
    return;
  }
  data = restoreFile.data;
  broken = null;
  restoreFile = null;
  ui = {};
  draft = null;
  weekKey = null;
  viewDay = null;
  if (depth > 0) history.go(-depth);
  depth = 0;
  screen = 'main';
  render();
  toast('Данные восстановлены из файла', 4000);
}

/* ---------- Добавление еды ---------- */

const favoriteProducts = () => data.favorites.map(id => findProduct(id, allProducts(), data.entries)).filter(Boolean);
const per100Sub = p => `${fmt(p.kcal)} ккал · белок ${fmt1(p.protein)} г на 100 г`;

// «Как в прошлый раз»: порция и её калории. Продукт ещё не записывали - цифры на 100 г.
function lastSub(p) {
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
function resultsHTML(query) {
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
      if (forDish) return '<p class="empty">Такого нет в базе. Выбери похожий продукт или пропусти. Свой продукт можно добавить потом и поправить блюдо.</p>';
      if (quick.length) return quickRows(quick) + quickButton() + OWN_ACTIONS;
      ui.newName = capitalize(text);
      return `<p class="empty">Такого нет в базе: для него нет проверенных цифр. Запиши быстро - хватит калорий или цены - или добавь свой продукт или блюдо.</p>${quickButton('primary')}${OWN_ACTIONS}`;
    }
    const known = new Set([...recent, ...favorites]);
    const list = `<div class="food-list">${found.map(p => foodRow(p, rowSub(p, amount, known.has(p.id)))).join('')}</div>`;
    return forDish ? list : list + quickRows(quick) + quickButton() + OWN_ACTIONS;
  }
  if (forDish) {
    return '<p class="empty">Начни вводить: рис, морковь, масло. Бери сухие и сырые продукты - сколько положил в кастрюлю.</p>';
  }
  const favs = favoriteProducts();
  const rec = recent.filter(id => !data.favorites.includes(id)).slice(0, 8)
    .map(id => findProduct(id, allProducts(), data.entries)).filter(Boolean);
  const own = data.custom.filter(c => !data.favorites.includes(c.id) && !rec.some(r => r.id === c.id))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 8);
  let html = '';
  if (favs.length) html += `<h2 class="list-h">Избранное</h2><div class="food-list">${favs.map(p => foodRow(p, lastSub(p), false)).join('')}</div>`;
  if (rec.length) html += `<h2 class="list-h">Недавнее</h2><div class="food-list">${rec.map(p => foodRow(p, lastSub(p))).join('')}</div>`;
  if (own.length) html += `<h2 class="list-h">Моё</h2><div class="food-list">${own.map(p => foodRow(p, per100Sub(p))).join('')}</div>`;
  html += quickRows(recentQuick(data.entries, '', 3));
  return quickButton() + (html || `<p class="empty">Начни вводить название: гречка, курица, банан. В базе ${PRODUCTS.length} продуктов.</p>`) + OWN_ACTIONS;
}

function addView() {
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
  return `Моё блюдо: ${esc(names)}${more}. ${weight}`;
}

// День, в который пойдёт запись: выбранный в форме, у записи - её день, иначе открытый на главном.
const formDay = () => ui.date ?? (ui.entryId ? data.entries.find(e => e.id === ui.entryId)?.date : null) ?? shownDay();

function submitLabel() {
  if (ui.entryId) return 'Сохранить';
  const day = formDay();
  return day === dayKey() || !isDate(day) ? 'Записать' : `Записать за ${dayWord(day, true)}`;
}

function portionView() {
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
        ${units.map((u, i) => `<label><input type="radio" name="unit" value="${i}"${idx === i ? ' checked' : ''}><span>${esc(u.label)}</span></label>`).join('')}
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

// amount - количество из поиска («гречка 200»): подставляем в форму, но ничего не записываем.
function openPortion(product, entry = null, amount = null) {
  const forDish = Boolean(ui.forDish);
  const portion = entry
    ? { unit: entry.unit ?? null, count: entry.unit ? entry.count : null, grams: entry.grams }
    : portionFromAmount(product, amount) ?? defaultPortion(product, forDish ? [] : data.entries);
  ui = { ...ui, product, entryId: entry?.id ?? null, partIndex: null, ...portion, time: entry?.time ?? null, date: null, forDish, packOpen: false };
  if (!forDish) initPrice(entry);
  push('portion', { forDish });
}

// Продукт в блюде: поправить вес или убрать.
function openPart(i) {
  const part = draft?.parts[i];
  if (!part) return;
  const product = findProduct(part.productId, allProducts(), [])
    ?? { id: part.productId, name: part.name, ...part.per100, units: part.unit ? [part.unit] : [] };
  ui = { ...ui, product, entryId: null, partIndex: i, unit: part.unit, count: part.count, grams: part.grams, forDish: true, packOpen: false };
  push('portion', { forDish: true });
}

function refreshPortion() {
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

function initPrice(entry) {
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

function priceNote() {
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

function refreshPriceBlock() {
  const block = document.getElementById('price-block');
  if (block) block.innerHTML = priceBlockHTML();
}

function togglePack() {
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
function onPackInput() {
  showErrors(['packPrice', 'packAmount'], {});
  if (pendingPack()) ui.price = { typed: false, value: null };
  refreshPrice();
}

function savePack() {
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

function removePack() {
  const id = ui.product.id;
  if (!save(d => { delete d.prices[id]; }, removePack)) return;
  const entry = ui.entryId ? data.entries.find(e => e.id === ui.entryId) : null;
  initPrice(entry);
  ui.packOpen = false;
  refreshPriceBlock();
  toast('Цена упаковки убрана');
}

function setAmount(value) {
  if (ui.unit) ui.count = value;
  else ui.grams = value;
  const input = document.querySelector('#portion-form [name="amount"]');
  if (input) input.value = Number.isFinite(value) ? fmt1(value) : '';
  showErrors(['amount'], {});
  refreshPortion();
}

function step(dir) {
  setAmount(stepAmount(ui.unit ? ui.count : ui.grams, dir, ui.unit));
}

function changeUnit(value) {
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

function submitPortion(form) {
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
  const when = entry.date === dayKey() ? '' : ` за ${dayWord(entry.date)}`;
  const message = `${ui.entryId ? 'Сохранено' : 'Записано'}${when}: ${entry.name}, ${portionText(entry)}${money}${pack ? '. Цену упаковки запомнили' : ''}`;
  ui = {};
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

function removePart() {
  if (!draft) return backToMain();
  draft.parts.splice(ui.partIndex, 1);
  goBack(1, 'dish');
}

function deleteEntry() {
  const entry = data.entries.find(e => e.id === ui.entryId);
  if (!entry) return backToMain();
  if (!confirm(`Удалить запись «${[entry.name, portionText(entry)].filter(Boolean).join(', ')}»?`)) return;
  if (!save(d => { d.entries = d.entries.filter(e => e.id !== entry.id); }, deleteEntry)) return;
  ui = {};
  backToMain();
  toast('Запись удалена');
}

function toggleFavorite() {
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

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/* ---------- Быстрая запись: что знаем, то и пишем ---------- */

const QUICK_NUMBERS = ['kcal', 'price', 'protein', 'fat', 'carbs', 'grams'];
const QUICK_FIELDS = ['name', ...QUICK_NUMBERS, 'date', 'time'];

// Поля формы - строки; пустое так и остаётся пустым.
function quickDraft(entry = null, name = '') {
  return {
    id: null,
    name: entry?.name ?? name,
    ...Object.fromEntries(QUICK_NUMBERS.map(k => [k, numStr(entry?.[k])])),
    date: null,
    time: null
  };
}

function openQuick(draftFields) {
  ui.quick = draftFields;
  ui.entryId = draftFields.id;
  push('quick');
}

// Новая запись с экрана «Добавить». Нечаянно нажал «назад» - введённые цифры не теряем.
function newQuick() {
  if (ui.quick && !ui.quick.id && (ui.quick.kcal || ui.quick.price)) return openQuick(ui.quick);
  const fresh = quickDraft(null, ui.newName ?? '');
  if (fresh.name && ui.amount?.unit === 'g') fresh.grams = numStr(ui.amount.value);
  openQuick(fresh);
}

const quickDay = () => ui.quick.date ?? shownDay();

function quickLabel() {
  if (ui.quick.id) return 'Сохранить';
  const day = quickDay();
  return day === dayKey() || !isDate(day) ? 'Записать' : `Записать за ${dayWord(day, true)}`;
}

function quickField(name, label, unit, mode = 'decimal') {
  return `
      <div>
        <label class="field"><span class="label">${label}</span>
          <span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" value="${esc(ui.quick[name])}" aria-describedby="err-${name}"><i>${unit}</i></span>
        </label>
        <p class="err" id="err-${name}"></p>
      </div>`;
}

function quickView() {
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

function submitQuick(form) {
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
  const when = entry.date === dayKey() ? '' : ` за ${dayWord(entry.date)}`;
  const message = `${q.id ? 'Сохранено' : 'Записано'}${when}: ${entry.name}, ${quickSub(entry)}`;
  ui = {};
  backToMain();
  toast(message);
}

/* ---------- Свой продукт и своё блюдо ---------- */

const numStr = v => (v == null ? '' : String(v).replace('.', ','));
const MACROS = ['kcal', 'protein', 'fat', 'carbs'];
const PRODUCT_FIELDS = ['name', ...MACROS, 'pieceGrams', 'packPrice', 'packAmount'];

function productDraft(c = null, name = '') {
  const rec = c ? data.prices[c.id] : null;
  const pack = { packPrice: rec ? String(rec.price) : '', packAmount: rec ? numStr(rec.grams) : '' };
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

function dishDraft(c = null, name = '') {
  return {
    kind: 'dish',
    id: c?.id ?? null,
    name: c?.name ?? name,
    parts: c ? c.parts.map(refreshPart) : [],
    cookedGrams: numStr(c?.cookedGrams)
  };
}

const draftHasContent = d => (d.kind === 'dish' ? d.parts.length > 0 : MACROS.some(k => d[k].trim()));

// Новый продукт или блюдо. Недоделанный черновик (случайно нажал «назад») не теряем.
function openNewCustom(kind) {
  const name = ui.newName ?? '';
  if (!(draft?.kind === kind && !draft.id && draftHasContent(draft))) {
    draft = kind === 'dish' ? dishDraft(null, name) : productDraft(null, name);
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

function numBox(name, unit, { label = '', mode = 'decimal', placeholder = '', aria = '' } = {}) {
  const box = `<span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" placeholder="${placeholder}" value="${esc(draft[name])}" aria-describedby="err-${name}"${label ? '' : ` aria-label="${aria || unit}"`}><i>${unit}</i></span>`;
  return label ? `<label class="field"><span class="label">${label}</span>${box}</label>` : box;
}

function energyNote() {
  const n = Object.fromEntries(MACROS.map(k => [k, parseNumber(draft[k])]));
  const expected = energyMismatch(n);
  return expected == null ? '' : `По белкам, жирам и углеводам выходит около ${fmt(expected)} ккал на 100 г. Проверь цифры - сохранить можно и так.`;
}

function productView() {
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
        <div class="pack-row">
          ${numBox('packPrice', '₸', { mode: 'numeric', placeholder: '900', aria: 'Цена упаковки, тенге' })}
          <span class="pack-for">за</span>
          ${numBox('packAmount', 'г', { placeholder: '800', aria: 'Граммов в упаковке' })}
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

function focusFirstError(fields, errors) {
  const first = fields.find(f => errors[f]);
  const input = first && document.querySelector(`[name="${first}"]`);
  if (input) {
    input.closest('div, fieldset')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
  } else if (errors.parts) document.getElementById('err-parts')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function submitProduct() {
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
  const packChanged = d.packPrice !== d.packInitial.packPrice || d.packAmount !== d.packInitial.packAmount;
  if (packFilled && packChanged) Object.assign(errors, validatePackPrice({ price: packPrice, amount: packAmount }).errors);
  showErrors(PRODUCT_FIELDS, errors);
  if (Object.keys(errors).length) return focusFirstError(PRODUCT_FIELDS, errors);

  const old = d.id ? customById(d.id) : null;
  const product = makeCustomProduct(fields, { id: `c-${newId()}`, old });
  saveCustom(product, old, 'product-form', d => {
    if (packChanged) {
      if (packFilled) d.prices[product.id] = makePackPrice({ price: packPrice, amount: packAmount });
      else delete d.prices[product.id];
    } else if (d.prices[product.id]) {
      d.prices[product.id] = repackPieces(d.prices[product.id], product.units);
    }
  });
}

function dishSumHTML() {
  const d = draft;
  if (!d.parts.length) return '<p class="muted">Добавь продукты - здесь появятся калории блюда.</p>';
  const cooked = parseNumber(d.cookedGrams);
  const n = dishNutrition(d.parts, Number.isFinite(cooked) && cooked > 0 ? cooked : null);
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
        <p class="num">${costLine}</p>`;
}

function dishView() {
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
    <p class="lead">Сложи продукты, как клал в кастрюлю. Дальше блюдо ешь граммами.</p>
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
        <p class="note">Взвесь кастрюлю с едой и вычти вес пустой. Не взвесил - считаем по весу продуктов, но при варке вес меняется: крупа впитывает воду, мясо ужаривается. Тогда цифры на 100 г примерные.</p>
      </div>
      <div class="dish-sum" id="dish-sum">${dishSumHTML()}</div>
    </form>
    <div class="bar">
      ${editing ? '<button class="btn secondary" type="button" data-act="delete-custom">Удалить</button>' : ''}
      <button class="btn primary" type="submit" form="dish-form">Сохранить</button>
    </div>
  </main>`;
}

function submitDish() {
  const d = draft;
  const fields = { name: d.name, parts: d.parts, cookedGrams: parseNumber(d.cookedGrams) };
  const { ok, errors } = validateDish(fields);
  showErrors(['name', 'parts', 'cookedGrams'], errors);
  if (!ok) return focusFirstError(['name', 'parts', 'cookedGrams'], errors);
  const old = d.id ? customById(d.id) : null;
  saveCustom(makeDish(fields, { id: `c-${newId()}`, old }), old, 'dish-form');
}

// Сохранили новое - сразу к порции. Поправили старое - назад к его порции.
function saveCustom(item, old, formId, extra) {
  const ok = save(d => {
    const i = d.custom.findIndex(c => c.id === item.id);
    if (i < 0) d.custom.push(item);
    else d.custom[i] = item;
    extra?.(d);
  }, () => document.getElementById(formId)?.requestSubmit());
  if (!ok) return;
  draft = null;
  if (old) {
    ui.product = item;
    Object.assign(ui, defaultPortion(item, data.entries));
    initPrice(null);
    ui.packOpen = false;
    goBack(1, 'portion');
    toast('Сохранено');
    return;
  }
  ui = { product: item, entryId: null, partIndex: null, forDish: false, packOpen: false, time: null, date: null, ...defaultPortion(item, data.entries) };
  initPrice(null);
  history.replaceState({ d: depth, s: 'portion' }, '');
  screen = 'portion';
  render();
  toast(`Сохранено: ${item.name}. Теперь - сколько съел.`);
}

function deleteCustom() {
  const c = customById(draft?.id);
  if (!c) return backToMain();
  if (!confirm(`Удалить «${c.name}»? Прошлые записи останутся.`)) return;
  const ok = save(d => {
    d.custom = d.custom.filter(x => x.id !== c.id);
    d.favorites = d.favorites.filter(x => x !== c.id);
    delete d.prices[c.id];
  }, deleteCustom);
  if (!ok) return;
  draft = null;
  ui = {};
  backToMain();
  toast('Удалено. Прошлые записи остались.');
}

/* ---------- Анкета по шагам ---------- */

function openIntro() {
  intro = { ...(data.profile ?? {}) };
  introStep = 0;
  push('intro', { step: 0 });
}

function introView() {
  introStep = allowedStep(intro, introStep);
  const step = introStep;
  const pick = (field, value, title, hint = '') =>
    `<button class="pick${intro[field] === value ? ' on' : ''}" type="button" data-act="intro-pick" data-field="${field}" data-value="${value}"><b>${title}</b>${hint ? `<small>${hint}</small>` : ''}</button>`;
  const numField = (name, label, unit, mode) => `
          <label class="field">
            <span class="label">${label}</span>
            <span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" enterkeyhint="next" value="${intro[name] == null ? '' : esc(fmtDec(intro[name]))}" aria-describedby="err-${name}"><i>${unit}</i></span>
          </label>`;
  // Кнопка «Дальше» - сразу под полями: внизу экрана её закрыла бы клавиатура.
  const form = (fields, errors, next = 'Дальше', extra = '') => `
      <form id="intro-form" class="intro-body" novalidate>
        ${fields}
        ${errors.map(f => `<p class="err" id="err-${f}"></p>`).join('')}
        <button class="btn primary wide" type="submit">${next}</button>
        ${extra}
      </form>`;
  const picks = buttons => `
      <div class="intro-body">${buttons}</div>`;

  let title, body;
  if (step === 0) {
    title = 'Расчёт нормы';
    body = picks(pick('sex', 'male', 'Мужской') + pick('sex', 'female', 'Женский'));
  } else if (step === 1) {
    title = 'Сколько тебе лет?';
    body = form(numField('age', 'Возраст', 'лет', 'numeric'), ['age']);
  } else if (step === 2) {
    title = 'Рост и вес';
    body = form(`<div class="row2">${numField('height', 'Рост', 'см', 'decimal')}${numField('weight', 'Вес', 'кг', 'decimal')}</div>`, ['height', 'weight']);
  } else if (step === 3) {
    title = 'Сколько двигаешься?';
    body = picks(ACTIVITY.map(a => pick('activity', a.id, a.title, a.hint)).join(''));
  } else if (step === 4) {
    title = 'Какая цель?';
    const loss = canSuggestLoss(intro);
    const hints = {
      lose: `На ${pct(1 - GOALS.lose.factor)}% меньше расхода`,
      maintain: 'Норма равна расходу',
      gain: `На ${pct(GOALS.gain.factor - 1)}% больше расхода`
    };
    const goals = Object.entries(GOALS).filter(([id]) => loss.ok || id !== 'lose');
    body = picks(goals.map(([id, g]) => pick('goal', id, g.title, hints[id])).join('')) +
      (loss.ok ? '' : `<p class="note">${LOSS_NOTE[loss.reason]}</p>`);
  } else {
    title = 'Бюджет на еду в неделю';
    body = form(numField('budgetWeek', 'Тенге в неделю', '₸', 'numeric'), ['budgetWeek'], 'Готово',
      '<button class="btn secondary wide" type="button" data-act="intro-nobudget">Пропустить, без денег</button>');
  }
  const last = INTRO_STEPS[step].includes('budgetWeek');
  const questions = INTRO_STEPS.length - 1; // бюджет - не вопрос для нормы, он по желанию
  const lead = last ? 'По желанию: покажем, сколько денег остаётся до воскресенья.'
    : step === 0 ? `${questions} коротких вопросов. Первый - твой пол.` : `Вопрос ${step + 1} из ${questions}`;

  return `
  <main class="screen sheet">
    <header class="sheet-top">
      ${depth > 0 ? '<button class="chip" type="button" data-act="back">← Назад</button>' : '<span></span>'}
      ${last ? '' : '<button class="chip" type="button" data-act="intro-skip">Пропустить</button>'}
    </header>
    <h1 class="p-name">${title}</h1>
    <p class="lead num">${lead}</p>
    ${body}
    ${step === 0 && needsIntro(data) ? '<p class="note intro-foot">Ответы и записи остаются только на этом телефоне. Есть копия из приложения? <button class="link" type="button" data-act="backup-load">Восстановить из файла</button></p>' : ''}
  </main>`;
}

function nextIntroStep() {
  if (introStep < INTRO_STEPS.length - 1) {
    introStep += 1;
    push('intro', { step: introStep });
    return;
  }
  finishIntro();
}

function finishIntro() {
  const { ok, reset } = saveProfile(Object.fromEntries(PROFILE_FIELDS.map(f => [f, intro[f] ?? null])), finishIntro);
  if (!ok) return;
  // Сразу на главный: норма там крупно, кнопка «Добавить» - на привычном месте.
  backToMain();
  toast(`Твоя норма - ${fmt(calcNorm(data.profile).kcal)} ккал в день. Расчёт примерный.${reset ? ` ${MANUAL_RESET}` : ''}`, 5000);
}

function submitIntro(form) {
  const fields = INTRO_STEPS[introStep];
  for (const f of fields) intro[f] = parseNumber(form.elements.namedItem(f).value);
  const errors = stepErrors(intro, introStep);
  showErrors(fields, errors);
  const bad = fields.find(f => errors[f]);
  if (bad) form.elements.namedItem(bad).focus();
  else nextIntroStep();
}

function skipIntro() {
  // Пропуск - не запись пользователя: даже если не сохранился, из анкеты выпускаем.
  const r = applyChange(data, d => { d.introSkipped = true; });
  data = r.ok ? r.data : { ...r.data, introSkipped: true };
  backToMain();
}

/* ---------- Профиль ---------- */

function profileView(p) {
  const val = v => (v == null ? '' : esc(fmtDec(v)));
  const radio = (name, value, inner) =>
    `<label><input type="radio" name="${name}" value="${value}"${p[name] === value ? ' checked' : ''}>${inner}</label>`;
  const numField = (name, label, unit, mode) => `
      <label class="field">
        <span class="label">${label}</span>
        <span class="box" data-box="${name}"><input name="${name}" inputmode="${mode}" autocomplete="off" value="${val(p[name])}" aria-describedby="err-${name}"><i>${unit}</i></span>
      </label>`;
  return `
  <main class="screen sheet">
    <header class="sheet-top"><button class="chip" type="button" data-act="back">← Назад</button></header>
    <header>
      <h1>Профиль</h1>
      <p class="lead">Нужен, чтобы посчитать норму. Данные хранятся только на этом телефоне.</p>
    </header>
    <form id="profile-form" novalidate>
      <fieldset>
        <legend>Пол</legend>
        <div class="seg">${radio('sex', 'male', '<span>Мужской</span>')}${radio('sex', 'female', '<span>Женский</span>')}</div>
        <p class="err" id="err-sex"></p>
      </fieldset>
      <div>
        <div class="row3">
          ${numField('age', 'Возраст', 'лет', 'numeric')}
          ${numField('height', 'Рост', 'см', 'decimal')}
          ${numField('weight', 'Вес', 'кг', 'decimal')}
        </div>
        <p class="err" id="err-age"></p>
        <p class="err" id="err-height"></p>
        <p class="err" id="err-weight"></p>
      </div>
      <fieldset>
        <legend>Сколько двигаешься</legend>
        <div class="opts">${ACTIVITY.map(a => radio('activity', a.id, `<b>${a.title}</b><small>${a.hint}</small>`)).join('')}</div>
        <p class="err" id="err-activity"></p>
      </fieldset>
      <fieldset>
        <legend>Цель</legend>
        <div class="seg">${Object.entries(GOALS).map(([id, g]) => radio('goal', id, `<span>${g.title}</span>`)).join('')}</div>
        <p class="note" id="note-goal"></p>
        <p class="err" id="err-goal"></p>
      </fieldset>
      <div>
        ${numField('budgetWeek', 'Бюджет на еду в неделю <span class="opt">- необязательно</span>', '₸', 'numeric')}
        <p class="err" id="err-budgetWeek"></p>
      </div>
    </form>
    <div class="bar"><button class="btn primary" type="submit" form="profile-form">Посчитать норму</button></div>
  </main>`;
}

function readProfile(form) {
  const fd = new FormData(form);
  return {
    sex: fd.get('sex'),
    age: parseNumber(fd.get('age')),
    height: parseNumber(fd.get('height')),
    weight: parseNumber(fd.get('weight')),
    activity: fd.get('activity'),
    goal: fd.get('goal'),
    budgetWeek: parseNumber(fd.get('budgetWeek'))
  };
}

// Пока человек вводит возраст, рост и вес, сразу показываем, если похудение не предлагаем.
function updateLossNote() {
  const form = document.getElementById('profile-form');
  if (!form) return;
  const num = name => {
    const v = parseNumber(form.elements.namedItem(name).value);
    const [min, max] = LIMITS[name];
    return Number.isFinite(v) && v >= min && v <= max ? v : undefined;
  };
  const res = canSuggestLoss({ age: num('age'), height: num('height'), weight: num('weight') });
  form.querySelector('input[name="goal"][value="lose"]').closest('label').classList.toggle('off', !res.ok);
  document.getElementById('note-goal').textContent =
    res.ok ? '' : `${LOSS_NOTE[res.reason]} Выбери «Держать вес» или «Набрать».`;
}

function submitProfile(form) {
  const p = readProfile(form);
  const { ok, errors } = validateProfile(p);
  showErrors(PROFILE_FIELDS, errors);
  if (!ok) {
    const first = PROFILE_FIELDS.find(f => errors[f]);
    const input = form.querySelector(`[name="${first}"]`);
    input?.closest('fieldset, .field')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (input && input.type !== 'radio') input.focus({ preventScroll: true });
    return;
  }
  const { ok: saved, reset } = saveProfile(p, () => document.getElementById('profile-form')?.requestSubmit());
  if (!saved) return;
  if (history.state?.s === 'profile') {
    goBack(1, 'norm');
  } else {
    screen = 'norm';
    render();
  }
  if (reset) toast(MANUAL_RESET, 6000);
}

// Ответ: ok - записалось; reset - ручные калории сброшены из-за новой цели.
function saveProfile(p, retry) {
  let reset = false;
  const ok = save(d => {
    const old = d.profile ?? {};
    const manual = carryManual(old, p.goal);
    reset = manual.reset;
    d.profile = {
      ...p,
      manualKcal: manual.manualKcal,
      manualProtein: manual.manualProtein,
      updatedAt: new Date().toISOString()
    };
    // Новый вес в профиле - это и взвешивание за сегодня: оно попадёт в график.
    if (old.weight !== p.weight) d.weights = addWeight(d.weights, { date: dayKey(), kg: p.weight });
  }, retry);
  return { ok, reset };
}

/* ---------- Норма ---------- */

function normView(p) {
  const n = calcNorm(p);
  const act = ACTIVITY.find(a => a.id === p.activity);
  const changedGoal = n.goal !== p.goal;
  const anyManual = n.manual || n.proteinSource === 'manual';

  const goalLine = changedGoal
    ? 'Похудение не предлагаем, норма равна расходу'
    : n.manual
    ? `Цель: ${GOALS[n.goal].title.toLowerCase()}`
    : {
        lose: `Цель: похудеть, на ${pct(1 - GOALS.lose.factor)}% меньше расхода`,
        maintain: 'Цель: держать вес',
        gain: `Цель: набрать, на ${pct(GOALS.gain.factor - 1)}% больше расхода`
      }[n.goal];

  const goalStep = changedGoal
    ? `${LOSS_NOTE[n.lossReason]} Поэтому норма равна расходу: <b>${fmt(n.calcKcal)} ккал</b>.`
    : {
        lose: `Цель «похудеть»: минус ${pct(1 - GOALS.lose.factor)}% → <b>${fmt(n.calcKcal)} ккал</b>. Больше чем на ${pct(MAX_DEFICIT)}% норму не урезаем.`,
        maintain: `Цель «держать вес»: норма равна расходу → <b>${fmt(n.calcKcal)} ккал</b>.`,
        gain: `Цель «набрать»: плюс ${pct(GOALS.gain.factor - 1)}% → <b>${fmt(n.calcKcal)} ккал</b>.`
      }[n.goal];

  const steps = [
    `Обмен в покое - сколько тело тратит, если весь день лежать. Формула Миффлина-Сан Жеора: 10 × ${fmtDec(p.weight)} + 6,25 × ${fmtDec(p.height)} - 5 × ${p.age} ${p.sex === 'female' ? '- 161' : '+ 5'} = <b>${fmt(n.bmr)} ккал</b>.`,
    `Умножаем на активность «${act.title}» (× ${fmtDec(act.factor)}): <b>${fmt(n.maintenance)} ккал</b>. Примерно столько уходит за день.`,
    goalStep
  ];
  if (n.manual) {
    steps.push(`Норма поправлена вручную: <b>${fmt(n.kcal)} ккал</b>.${n.manualClamped ? ' Введённое число вышло за границы, поэтому взяли ближайшую границу.' : ''}`);
  }
  const proteinText = {
    perKg: `Белок - ${fmtDec(PROTEIN_PER_KG)} г на кг веса: <b>${n.protein} г</b>.`,
    capped: `Белок - ${fmtDec(PROTEIN_PER_KG)} г на кг веса, но не больше ${pct(PROTEIN_MAX_SHARE)}% калорий: <b>${n.protein} г</b>.`,
    manual: `Белок поправлен вручную: <b>${n.protein} г</b>.`
  }[n.proteinSource];
  steps.push(`${proteinText} Жиры - ${pct(FAT_SHARE)}% калорий: <b>${n.fat} г</b>. Углеводы - всё остальное: <b>${n.carbs} г</b>.`);

  const floorNote = n.lossAllowed
    ? `Ниже не даём: дефицит больше ${pct(MAX_DEFICIT)}% не советуем.`
    : `Ниже расхода не даём: ${LOSS_NOTE[n.lossReason].charAt(0).toLowerCase()}${LOSS_NOTE[n.lossReason].slice(1)}`;

  return `
  <main class="screen">
    <header>
      <p class="lead">${p.sex === 'female' ? 'Женщина' : 'Мужчина'}, ${p.age} ${yearsWord(p.age)}, ${fmtDec(p.height)} см, ${fmtDec(p.weight)} кг</p>
    </header>
    <section class="hero">
      <div class="kicker">Норма на день</div>
      <div class="big"><b class="num">${fmt(n.kcal)}</b><span>ккал</span></div>
      <p class="lead">${goalLine}. Расчёт примерный.</p>
      ${anyManual ? '<span class="tag">Поправлено вручную</span>' : ''}
    </section>
    <section class="tiles">
      <div class="tile"><span>Белок</span><b class="num">${n.protein}<small> г</small></b></div>
      <div class="tile"><span>Жиры</span><b class="num">${n.fat}<small> г</small></b></div>
      <div class="tile"><span>Углеводы</span><b class="num">${n.carbs}<small> г</small></b></div>
    </section>
    <details class="card">
      <summary>Как посчитано</summary>
      <div class="card-body">
        <ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol>
        <p class="muted">Расчёт примерный: расход у всех немного разный. Это точка старта. Если за 2-3 недели вес меняется не так, как хочешь, норму можно поправить вручную.</p>
      </div>
    </details>
    <details class="card"${anyManual ? ' open' : ''}>
      <summary>Поправить вручную</summary>
      <form id="manual-form" class="card-body" novalidate>
        <div class="row2">
          <label class="field"><span class="label">Калории</span><span class="box" data-box="kcal"><input name="kcal" inputmode="numeric" autocomplete="off" value="${n.kcal}" aria-describedby="err-kcal"><i>ккал</i></span></label>
          <label class="field"><span class="label">Белок</span><span class="box" data-box="protein"><input name="protein" inputmode="numeric" autocomplete="off" value="${n.protein}" aria-describedby="err-protein"><i>г</i></span></label>
        </div>
        <p class="err" id="err-kcal"></p>
        <p class="err" id="err-protein"></p>
        <p class="hint">Калории: от ${fmt(n.minKcal)} до ${fmt(n.maxKcal)}. ${floorNote}</p>
        <div class="actions">
          <button class="btn primary small" type="submit">Сохранить</button>
          ${anyManual ? '<button class="btn secondary small" type="button" data-act="reset-manual">Вернуть расчёт</button>' : ''}
        </div>
      </form>
    </details>
    <div class="bar">
      <button class="btn secondary" type="button" data-act="edit">Изменить профиль</button>
      <button class="btn primary" type="button" data-act="done">Готово</button>
    </div>
  </main>`;
}

function submitManual(form) {
  const p = data.profile;
  const n = calcNorm(p);
  const kcal = parseNumber(form.elements.namedItem('kcal').value);
  const protein = parseNumber(form.elements.namedItem('protein').value);
  const { ok, errors } = validateManual({ kcal, protein }, n);
  showErrors(['kcal', 'protein'], errors);
  if (!ok) return;
  const manual = {
    // Совпало с расчётом - значит, ручной правки нет.
    manualKcal: kcal === n.calcKcal ? null : kcal,
    // Белок не трогали (было расчётное число) - пусть дальше считается сам.
    manualProtein: protein == null || (n.proteinSource !== 'manual' && protein === n.protein) ? null : protein
  };
  const saved = save(d => {
    d.profile = { ...(d.profile ?? p), ...manual, updatedAt: new Date().toISOString() };
  }, () => document.getElementById('manual-form')?.requestSubmit());
  if (!saved) return;
  render();
  toast('Сохранено');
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
  if (screen === 'quick' && ui.quick && QUICK_FIELDS.includes(name)) {
    ui.quick[name] = e.target.value;
    showErrors(['empty'], {});
    if (name === 'date') document.getElementById('quick-submit').textContent = quickLabel();
  } else if (screen === 'product' && draft && PRODUCT_FIELDS.includes(name)) {
    draft[name] = e.target.value;
    if (MACROS.includes(name)) document.getElementById('note-energy').textContent = energyNote();
  } else if (screen === 'dish' && draft && (name === 'name' || name === 'cookedGrams')) {
    draft[name] = e.target.value;
    if (name === 'cookedGrams') document.getElementById('dish-sum').innerHTML = dishSumHTML();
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
    weekKey = viewDay; // из прошлого дня открываем его неделю
    push('week');
  } else if (act === 'week-prev' || act === 'week-next') {
    const start = weekRange(weekKey ?? dayKey()).start;
    weekKey = addDays(start, act === 'week-prev' ? -7 : 7);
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
    ui = { query: '' };
    push('add');
  } else if (act === 'back') {
    history.back();
  } else if (act === 'pick') {
    if (screen === 'main') ui = {};
    const product = findProduct(el.dataset.id, allProducts(), data.entries);
    if (product) openPortion(product, null, screen === 'add' ? ui.amount : null);
  } else if (act === 'edit-entry') {
    ui = {};
    const entry = data.entries.find(x => x.id === el.dataset.id);
    if (entry?.quick) openQuick({ ...quickDraft(entry), id: entry.id, date: entry.date, time: entry.time });
    else if (entry?.per100) openPortion(findProduct(entry.productId, allProducts(), data.entries) ?? { id: entry.productId, name: entry.name, ...entry.per100 }, entry);
    else if (entry) toast('Эту запись поправить нельзя: в ней нет цифр на 100 г.');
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
    draft = c.kind === 'dish' ? dishDraft(c) : productDraft(c);
    push(c.kind);
  } else if (act === 'delete-custom') {
    deleteCustom();
  } else if (act === 'add-part') {
    ui = { query: '', forDish: true };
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

function resetManual() {
  const ok = save(d => {
    d.profile = { ...d.profile, manualKcal: null, manualProtein: null, updatedAt: new Date().toISOString() };
  }, resetManual);
  if (!ok) return;
  render();
  toast('Вернули расчёт');
}

// Другая вкладка или окно что-то записали: берём свежие данные. Открытую форму не перерисовываем,
// чтобы не стереть введённое - при сохранении изменение всё равно ляжет на свежие данные.
// Ответ false - обычный экран показывать нельзя (или уже перерисовали).
function reloadData() {
  const r = readData();
  if (r.status === 'corrupt') {
    broken = r.raw;
    render();
    return false;
  }
  if (r.status === 'ok') {
    data = r.data;
    if (broken != null) {
      broken = null;
      screen = 'main';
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

// Вес и порция уже заполнены прошлым числом: касание выделяет его, новое сразу заменяет.
document.addEventListener('focusin', e => {
  const input = e.target;
  if (input.name !== 'kg' && input.name !== 'amount') return;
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

render();
if (stored.status === 'unavailable') {
  toast('Браузер не даёт сохранять данные (так бывает в приватном режиме). Записывать здесь не получится.', 10000);
}

// Работа без интернета (app/sw.js). Не вышло - приложение просто работает как сайт.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
