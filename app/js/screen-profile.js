// Анкета по шагам, профиль и норма.
import {
  ACTIVITY, calcNorm, canSuggestLoss, carryManual, FAT_SHARE, GOALS, LIMITS, MAX_DEFICIT, parseNumber,
  PROTEIN_MAX_SHARE, PROTEIN_PER_KG, validateManual, validateProfile
} from './norm.js';
import { dayKey } from './day.js';
import { applyChange } from './storage.js';
import { addWeight } from './week.js';
import { allowedStep, INTRO_STEPS, needsIntro, stepErrors } from './intro.js';
import {
  backToMain, data, depth, esc, fmt, fmtDec, goBack, pct, push, render, save, setData, setScreen, showErrors,
  toast
} from './core.js';
import { MANUAL_RESET } from './screen-week.js';

export let intro = {};          // ответы анкеты, пока норму не посчитали

let introStep = 0;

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

/* ---------- Анкета по шагам ---------- */

export function openIntro() {
  intro = { ...(data.profile ?? {}) };
  introStep = 0;
  push('intro', { step: 0 });
}

export function introView() {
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

export function nextIntroStep() {
  if (introStep < INTRO_STEPS.length - 1) {
    introStep += 1;
    push('intro', { step: introStep });
    return;
  }
  finishIntro();
}

export function finishIntro() {
  const { ok, reset } = saveProfile(Object.fromEntries(PROFILE_FIELDS.map(f => [f, intro[f] ?? null])), finishIntro);
  if (!ok) return;
  // Сразу на главный: норма там крупно, кнопка «Добавить» - на привычном месте.
  backToMain();
  toast(`Твоя норма - ${fmt(calcNorm(data.profile).kcal)} ккал в день. Расчёт примерный.${reset ? ` ${MANUAL_RESET}` : ''}`, 5000);
}

export function submitIntro(form) {
  const fields = INTRO_STEPS[introStep];
  for (const f of fields) intro[f] = parseNumber(form.elements.namedItem(f).value);
  const errors = stepErrors(intro, introStep);
  showErrors(fields, errors);
  const bad = fields.find(f => errors[f]);
  if (bad) form.elements.namedItem(bad).focus();
  else nextIntroStep();
}

export function skipIntro() {
  // Пропуск - не запись пользователя: даже если не сохранился, из анкеты выпускаем.
  const r = applyChange(data, d => { d.introSkipped = true; });
  setData(r.ok ? r.data : { ...r.data, introSkipped: true });
  backToMain();
}

/* ---------- Профиль ---------- */

export function profileView(p) {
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
export function updateLossNote() {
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

export function submitProfile(form) {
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
    setScreen('norm');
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

export function normView(p) {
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

export function submitManual(form) {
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

export function resetManual() {
  const ok = save(d => {
    d.profile = { ...d.profile, manualKcal: null, manualProtein: null, updatedAt: new Date().toISOString() };
  }, resetManual);
  if (!ok) return;
  render();
  toast('Вернули расчёт');
}

export const setIntroStep = value => { introStep = value; };
