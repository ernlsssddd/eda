// «Неделя»: чек, бюджет, цены упаковок, вес, установка, копия в файл; экран повреждённых данных.
import { calcNorm, parseNumber, validateProfile } from './norm.js';
import { dayKey, weekRange } from './day.js';
import { emptyData, writeData } from './storage.js';
import { findProduct } from './food.js';
import { makePackPrice, perDayLeft, usesMoney, validatePackPrice } from './money.js';
import {
  addDays, addWeight, firstDataDate, latestWeight, profileWithWeight, removeWeight, validateWeight, weekSummary,
  weightAxis
} from './week.js';
import { backupFileName, backupStats, makeBackup, MAX_BACKUP_BYTES, parseBackup } from './backup.js';
import { needsIntro } from './intro.js';
import {
  allProducts, broken, data, dayNum, depth, esc, fmt, fmt1, fmtDate, giveFile, handedText, hasProfile, keyToDate,
  plural, push, render, restoreFile, save, screen, setBroken, setData, setDepth, setDraft, setRestoreFile,
  setScreen, setUi, setViewDay, setWeekKey, shortDate, showErrors, showSaveError, signed1, toast, WEEKDAYS,
  weekKey
} from './core.js';

/* ---------- Повреждённые данные ---------- */

export function brokenView() {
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

export async function saveBrokenFile() {
  const name = `eda-backup-damaged-${dayKey()}.txt`;
  const how = await giveFile(new File([broken], name, { type: 'text/plain' }));
  if (how) toast(handedText(how, name), 5000);
}

export function resetBroken() {
  if (!confirm('Начать заново? Повреждённые записи удалятся, вернуть их будет нельзя.')) return;
  const fresh = emptyData();
  if (!writeData(fresh).ok) {
    toast('Не получилось: браузер не даёт записывать.', 6000);
    return;
  }
  setData(fresh);
  setBroken(null);
  setScreen(needsIntro(data) ? 'intro' : 'main');
  render();
}

/* ---------- Неделя: чек, вес, копия в файл ---------- */

function weekTitle(start, end, today) {
  const current = weekRange(today).start;
  if (start === current) return 'Эта неделя';
  if (start === addDays(current, -7)) return 'Прошлая неделя';
  const s = keyToDate(start), e = keyToDate(end);
  const dm = d => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return s.getMonth() === e.getMonth() ? `${s.getDate()}-${dm(e)}` : `${dm(s)} - ${dm(e)}`;
}

export function weekView(p) {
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
    <section class="rc${withMoney ? '' : ' nomoney'}${Math.max(s.money, s.kcal) >= 100000 ? ' wide' : ''}" aria-label="Чек недели">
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
    ${pricesSection()}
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

export function setBudget(value) {
  const retry = () => setBudget(value);
  if (!save(d => { d.profile = { ...(d.profile ?? {}), budgetWeek: value }; }, retry)) return;
  render(true);
  toast(value == null ? 'Бюджет отключён. Цены и записи на месте.' : `Бюджет на неделю: ${fmt(value)} ₸`);
}

export function submitBudget(form) {
  const value = parseNumber(form.elements.namedItem('budget').value);
  const bad = value == null || Boolean(validateProfile({ budgetWeek: value }).errors.budgetWeek);
  showErrors(['budget'], bad ? { budget: 'Введи сумму в тенге, целым числом, например 21000.' } : {});
  if (!bad) setBudget(value);
}

/* Цены упаковок одним списком: подорожало - вписал новую цену, и всё. */
const packText = rec => `за ${rec.unit ? `${fmt1(rec.count)} ${esc(rec.unit.label)}` : `${fmt1(rec.grams)} г`} · от ${esc(fmtDate(rec.date))}`;

function pricesSection() {
  const list = Object.entries(data.prices)
    .map(([id, rec]) => ({ id, rec, product: findProduct(id, allProducts(), data.entries) }))
    .filter(x => x.product)
    .sort((a, b) => a.product.name.localeCompare(b.product.name, 'ru'));
  if (!list.length) return '';
  return `
    <details class="card">
      <summary>Цены упаковок · ${list.length}</summary>
      <ul class="price-list">${list.map(({ id, rec, product }) => `
        <li>
          <span class="pl-name">${esc(product.name)}<small class="num">${packText(rec)}</small></span>
          <span class="box price-box"><input name="listPrice" data-id="${esc(id)}" inputmode="numeric" autocomplete="off" value="${esc(String(rec.price))}" aria-label="Цена: ${esc(product.name)}"><i>₸</i></span>
        </li>`).join('')}
      </ul>
      <p class="note price-help">Впиши новую цену - дата обновится. Убрать цену или поменять вес упаковки можно на экране порции.</p>
    </details>`;
}

export function updateListPrice(input) {
  const id = input.dataset.id;
  const old = data.prices[id];
  if (!old) return;
  const price = parseNumber(input.value);
  const amount = old.unit ? old.count : old.grams;
  if (price === old.price) return;
  if (!validatePackPrice({ price, amount, unit: old.unit }).ok) {
    input.value = String(old.price);
    toast('Цена не изменилась: введи сумму в тенге, например 900.', 4000);
    return;
  }
  const record = makePackPrice({ price, amount, unit: old.unit });
  if (!save(d => { d.prices[id] = record; }, () => updateListPrice(input))) return;
  input.closest('li').querySelector('small').innerHTML = packText(record);
  toast(`Цена обновлена: ${fmt(price)} ₸`);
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

export function showWeightPoint(chart, i) {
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

export function hideWeightPoint(chart) {
  chart.querySelector('.wt-tip').hidden = true;
  chart.querySelectorAll('.wt-cross, .wt-hi').forEach(el => el.setAttribute('visibility', 'hidden'));
  delete chart.dataset.i;
}

// Ближайшая по дате точка к пальцу или мыши.
export function nearestWeightPoint(chart, clientX) {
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

export const MANUAL_RESET = 'Ручную норму калорий сбросили: цель изменилась.';
const goalChangedText = r => `При таком весе похудение не предлагаем: цель теперь «держать вес».${r.manualReset ? ` ${MANUAL_RESET}` : ''}`;

export function submitWeight(form) {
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

export function removeWeightAt(date) {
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
let offlineReady = false; // файлы приложения сохранены на телефоне
export const markOfflineReady = () => { offlineReady = true; };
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
      <p class="note">Так приложение открывается одним касанием${offlineReady ? ' и работает без интернета' : ''}.${ios ? ' На iPhone это ещё и снижает риск, что Safari сотрёт записи, если долго не заходить. Для надёжности делай копию в файл.' : ''}</p>
      ${how}
    </section>`;
}

export async function installApp() {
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

export async function saveBackupFile() {
  const now = new Date();
  const name = backupFileName(now);
  const how = await giveFile(new File([makeBackup(data, now)], name, { type: 'application/json' }));
  if (!how) return;
  if (!save(d => { d.lastBackup = now.toISOString(); }, saveBackupFile)) return;
  if (screen === 'week') render(true);
  toast(handedText(how, name), 5000);
}

export function pickBackupFile() {
  const input = document.getElementById('backup-file');
  input.value = '';
  input.click();
}

export async function onBackupFile(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  const r = f.size > MAX_BACKUP_BYTES ? { ok: false, error: 'Файл слишком большой - это не копия из приложения.' } : parseBackup(await f.text());
  if (!r.ok) {
    toast(r.error, 6000);
    return;
  }
  setRestoreFile({ ...r, name: f.name });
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

export function restoreView() {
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

export function confirmRestore() {
  if (!restoreFile) return;
  const written = writeData(restoreFile.data);
  if (!written.ok) {
    showSaveError({ reason: written.reason }, confirmRestore);
    return;
  }
  setData(restoreFile.data);
  setBroken(null);
  setRestoreFile(null);
  setUi({});
  setDraft(null);
  setWeekKey(null);
  setViewDay(null);
  if (depth > 0) history.go(-depth);
  setDepth(0);
  setScreen('main');
  render();
  toast('Данные восстановлены из файла', 4000);
}
