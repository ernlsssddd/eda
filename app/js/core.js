// Общее для всех экранов: состояние, формат чисел и дат, сохранение, уведомления, переходы.
import { validateProfile } from './norm.js';
import { dayKey, pickDay } from './day.js';
import { applyChange, readData } from './storage.js';
import { PRODUCTS } from './products.js';
import { addDays } from './week.js';
import { backupFileName, makeBackup } from './backup.js';
import { needsIntro } from './intro.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const saveErrorEl = document.getElementById('save-error');

export const fmt = n => Math.round(n).toLocaleString('ru-RU');
export const fmtDec = n => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
export const fmt1 = n => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : '-');
export const fmtDate = key => (key ? key.split('-').reverse().join('.') : '');
export const val = v => (v == null ? '' : String(v));
export const pct = x => Math.round(x * 100);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const stored = readData();
export let data = stored.data;
// Текст повреждённого хранилища. Пока он есть, показываем только экран «Записи не читаются».
export let broken = stored.status === 'corrupt' ? stored.raw : null;
// Новому человеку сначала анкета по шагам, её можно пропустить. Без неё нормы нет.
export const hasProfile = () => Boolean(data.profile) && validateProfile(data.profile).ok;
export let screen = needsIntro(data) ? 'intro' : 'main';

// Свои продукты и блюда ищутся вместе с базой и стоят выше неё.
export const allProducts = () => [...data.custom, ...PRODUCTS];
export const customById = id => data.custom.find(c => c.id === id) ?? null;

// Экраны «Добавить», «Порция», «Свой продукт» и «Своё блюдо» ложатся в историю браузера:
// кнопка «назад» на телефоне возвращает на шаг назад, а не закрывает приложение.
// ui - поиск и порция, draft - свой продукт или блюдо, пока его не сохранили.
export let ui = {};
export let draft = null;
export let depth = 0;
history.replaceState({ d: 0 }, '');

export let weekKey = null;      // любой день показанной недели; null - эта неделя
export let restoreFile = null;  // разобранный файл копии, пока замену не подтвердили

/* ---------- Какой день показан на главном ---------- */

// Прошлый день, открытый на главном; null - сегодня. Пока открыт прошлый день, в истории лежит
// один шаг «day»: системная кнопка «назад» возвращает к сегодняшнему.
export let viewDay = null;
export const shownDay = () => pickDay(viewDay, dayKey());
const baseDepth = () => (viewDay ? 1 : 0);

export function openDay(key) {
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

export function goToday() {
  viewDay = null;
  if (depth > 0) history.go(-depth);
  depth = 0;
  screen = 'main';
  render();
}

// «вчера» или «18 декабря»: в середине фразы. short - для кнопок: «18 дек».
export function dayWord(key, short = false) {
  if (key === addDays(dayKey(), -1)) return 'вчера';
  const d = keyToDate(key);
  const year = d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: short ? 'short' : 'long', ...year }).replace(' г.', '').replace('.', '');
}

// Экраны живут в своих модулях и регистрируются при запуске (app.js). hooks - что сделать после отрисовки.
let views = {};
let hooks = {};
export function registerViews(screens, after = {}) {
  views = screens;
  hooks = after;
}

// keepScroll - не прыгать наверх (например, после записи веса внизу экрана «Неделя»).
export function render(keepScroll = false) {
  if (viewDay && viewDay >= dayKey()) viewDay = null; // сменили часовой пояс или часы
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
  hooks[screen]?.();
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

export function push(name, extra = {}) {
  depth += 1;
  history.pushState({ d: depth, s: name, ...extra }, '');
  screen = name;
  render();
}

// Назад на n шагов. Экран рисуем сразу, чтобы второе касание не попало в старый экран.
export function goBack(n, target) {
  depth = Math.max(0, depth - n);
  history.go(-n);
  screen = target;
  render();
}

// К главному: к сегодняшнему дню или к открытому прошлому.
export function backToMain() {
  const base = baseDepth();
  if (depth > base) {
    history.go(base - depth);
    depth = base;
  }
  screen = 'main';
  render();
}

export const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- Сохранение ---------- */

// Единственный путь записи. Не сохранилось - возвращаем false: вызывающий не закрывает экран
// и не говорит «Записано». retry повторяет то же действие по кнопке «Повторить».
export function save(change, retry) {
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
export let saveError = null; // { retry, pending, screen }

export function showSaveError(r, retry) {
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

export function hideSaveError() {
  saveError = null;
  saveErrorEl.hidden = true;
  saveErrorEl.innerHTML = '';
}

// Копия вместе с тем, что не записалось.
export async function exportUnsaved() {
  if (!saveError) return;
  const now = new Date();
  const how = await giveFile(new File([makeBackup(saveError.pending, now)], backupFileName(now), { type: 'application/json' }));
  if (how) toast(handedText(how, backupFileName(now)), 5000);
}

// Просим браузер не стирать данные при нехватке места. Один раз за запуск, после первой сохранённой записи.
let persistAsked = false;
function askPersistentStorage() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persisted().then(done => done || navigator.storage.persist()).catch(() => {});
}

let toastTimer;
export function toast(message, ms = 2400) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

export function showErrors(fields, errors) {
  for (const f of fields) {
    const el = document.getElementById(`err-${f}`);
    if (el) el.textContent = errors[f] || '';
    document.querySelector(`[data-box="${f}"]`)?.classList.toggle('invalid', Boolean(errors[f]));
  }
}

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export const keyToDate = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const dayNum = key => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
export const shortDate = key => fmtDate(key).slice(0, 5);
export const signed1 = v => (v > 0 ? `+${fmt1(v)}` : fmt1(v));
export const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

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
export async function giveFile(file) {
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

export const handedText = (how, name) => (how === 'shared'
  ? `Передали файл ${name}. Проверь, что он сохранился.`
  : `Браузер начал скачивать ${name}. Проверь, что файл есть в загрузках.`);

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export const numStr = v => (v == null ? '' : String(v).replace('.', ','));

export const setData = value => { data = value; };

export const setBroken = value => { broken = value; };

export const setScreen = value => { screen = value; };

export const setUi = value => { ui = value; };

export const setDraft = value => { draft = value; };

export const setDepth = value => { depth = value; };

export const setViewDay = value => { viewDay = value; };

export const setWeekKey = value => { weekKey = value; };

export const setRestoreFile = value => { restoreFile = value; };
