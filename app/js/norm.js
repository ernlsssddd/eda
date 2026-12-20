// Расчёт нормы калорий и БЖУ.
// Чистые функции: без экрана и без хранилища, поэтому их проверяют автотесты (tests/norm.test.js).
// Расчёт примерный - на экране это написано рядом с нормой.

export const ACTIVITY = [
  { id: 'min',   factor: 1.2,   title: 'Мало движения', hint: 'Учёба или работа сидя, спорта почти нет' },
  { id: 'light', factor: 1.375, title: 'Немного',       hint: '1-3 тренировки в неделю или много ходьбы' },
  { id: 'mid',   factor: 1.55,  title: 'Средне',        hint: '3-5 тренировок в неделю' },
  { id: 'high',  factor: 1.725, title: 'Много',         hint: '6-7 тренировок в неделю' },
  { id: 'max',   factor: 1.9,   title: 'Очень много',   hint: 'Тяжёлая физическая работа или спорт 2 раза в день' }
];

export const GOALS = {
  lose:     { title: 'Похудеть',    factor: 0.85 }, // минус 15% от расхода
  maintain: { title: 'Держать вес', factor: 1 },
  gain:     { title: 'Набрать',     factor: 1.1 }   // плюс 10% к расходу
};

export const LIMITS = { age: [14, 100], height: [120, 230], weight: [30, 300] };
export const BUDGET_MAX = 10_000_000;
export const ADULT_AGE = 18;           // младше - похудение не предлагаем
export const MIN_BMI_FOR_LOSS = 18.5;  // ИМТ ниже - похудение не предлагаем
export const MAX_DEFICIT = 0.2;        // норма никогда не ниже 80% от расхода
export const MAX_SURPLUS = 0.5;        // ручная норма не выше 150% от расхода
export const PROTEIN_PER_KG = 1.6;
export const PROTEIN_MAX_SHARE = 0.35; // расчётный белок - не больше 35% калорий
export const PROTEIN_MANUAL = { min: 20, maxShare: 0.5 };
export const FAT_SHARE = 0.3;
export const KCAL_PER_G = { protein: 4, fat: 9, carbs: 4 };

export function roundTo(n, step) {
  return Math.round(n / step) * step;
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const inRange = (v, [min, max]) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

// Число из поля ввода: «72,5» -> 72.5, «21 000» -> 21000, пусто -> null, мусор -> NaN.
export function parseNumber(value) {
  if (value == null) return null;
  const s = String(value).replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// Обмен в покое по формуле Миффлина-Сан Жеора, ккал в день.
export function bmr({ sex, age, height, weight }) {
  const base = 10 * weight + 6.25 * height - 5 * age;
  return sex === 'female' ? base - 161 : base + 5;
}

export function bmi(weight, height) {
  const m = height / 100;
  return weight / (m * m);
}

// Можно ли предлагать похудение. Неизвестные значения пропускаем.
export function canSuggestLoss({ age, height, weight }) {
  if (Number.isFinite(age) && age < ADULT_AGE) return { ok: false, reason: 'age' };
  if (Number.isFinite(height) && Number.isFinite(weight) && height > 0 && bmi(weight, height) < MIN_BMI_FOR_LOSS) {
    return { ok: false, reason: 'bmi' };
  }
  return { ok: true, reason: null };
}

export function validateProfile(p = {}) {
  const errors = {};
  if (p.sex !== 'male' && p.sex !== 'female') errors.sex = 'Выбери пол: от него зависит формула.';
  if (!inRange(p.age, LIMITS.age) || !Number.isInteger(p.age)) errors.age = 'Возраст: целое число от 14 до 100.';
  if (!inRange(p.height, LIMITS.height)) errors.height = 'Рост: от 120 до 230 см.';
  if (!inRange(p.weight, LIMITS.weight)) errors.weight = 'Вес: от 30 до 300 кг.';
  if (!ACTIVITY.some(a => a.id === p.activity)) errors.activity = 'Выбери, сколько ты двигаешься.';
  if (typeof p.goal !== 'string' || !Object.hasOwn(GOALS, p.goal)) {
    errors.goal = 'Выбери цель.';
  } else if (p.goal === 'lose' && !errors.age && !errors.height && !errors.weight && !canSuggestLoss(p).ok) {
    errors.goal = 'Выбери другую цель.';
  }
  if (p.budgetWeek != null && !(Number.isInteger(p.budgetWeek) && p.budgetWeek >= 0 && p.budgetWeek <= BUDGET_MAX)) {
    errors.budgetWeek = 'Бюджет: целое число в тенге. Можно оставить пустым.';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

// Белок, жиры, углеводы в граммах для заданной нормы калорий.
export function calcMacros(kcal, weight, manualProtein = null) {
  const fat = Math.round(kcal * FAT_SHARE / KCAL_PER_G.fat);
  const proteinMax = Math.floor(kcal * PROTEIN_MANUAL.maxShare / KCAL_PER_G.protein);
  const cap = kcal * PROTEIN_MAX_SHARE / KCAL_PER_G.protein;
  let protein;
  let proteinSource;
  if (Number.isFinite(manualProtein)) {
    protein = clamp(Math.round(manualProtein), PROTEIN_MANUAL.min, proteinMax);
    proteinSource = 'manual';
  } else if (weight * PROTEIN_PER_KG > cap) {
    protein = Math.floor(cap);
    proteinSource = 'capped';
  } else {
    protein = Math.round(weight * PROTEIN_PER_KG);
    proteinSource = 'perKg';
  }
  const carbs = Math.max(0, Math.round((kcal - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat) / KCAL_PER_G.carbs));
  return { protein, fat, carbs, proteinSource, proteinMax };
}

// Норма на день. Профиль должен пройти validateProfile.
export function calcNorm(p) {
  const activity = ACTIVITY.find(a => a.id === p.activity);
  const rest = bmr(p);
  const maintenance = rest * activity.factor;
  const loss = canSuggestLoss(p);
  // Защита: даже если цель «похудеть» как-то сохранилась, при запрете считаем «держать вес».
  const goal = p.goal === 'lose' && !loss.ok ? 'maintain' : p.goal;
  const calcKcal = roundTo(maintenance * GOALS[goal].factor, 10);
  const minKcal = loss.ok ? Math.ceil(maintenance * (1 - MAX_DEFICIT) / 10) * 10 : roundTo(maintenance, 10);
  const maxKcal = Math.floor(maintenance * (1 + MAX_SURPLUS) / 10) * 10;
  const manualKcal = Number.isFinite(p.manualKcal) ? p.manualKcal : null;
  const kcal = manualKcal == null ? calcKcal : clamp(manualKcal, minKcal, maxKcal);
  return {
    bmr: rest,
    factor: activity.factor,
    maintenance,
    goal,
    lossAllowed: loss.ok,
    lossReason: loss.reason,
    calcKcal,
    kcal,
    manual: manualKcal != null,
    manualClamped: manualKcal != null && kcal !== manualKcal,
    minKcal,
    maxKcal,
    ...calcMacros(kcal, p.weight, Number.isFinite(p.manualProtein) ? p.manualProtein : null)
  };
}

// Ручные калории ставились под прежнюю цель. Цель сменилась - калории снова считаются сами
// (reset: об этом надо сказать). Ручной белок остаётся.
export function carryManual(old, goal) {
  const reset = Number.isFinite(old?.manualKcal) && old.goal !== goal;
  return { manualKcal: reset ? null : old?.manualKcal ?? null, manualProtein: old?.manualProtein ?? null, reset };
}

// Проверка ручной правки: калории в границах нормы, белок - от 20 г до половины калорий.
export function validateManual({ kcal, protein }, norm) {
  const errors = {};
  const f = n => n.toLocaleString('ru-RU');
  if (!Number.isInteger(kcal) || kcal < norm.minKcal || kcal > norm.maxKcal) {
    errors.kcal = `Калории: целое число от ${f(norm.minKcal)} до ${f(norm.maxKcal)}.`;
  }
  if (protein != null) {
    const base = errors.kcal ? norm.kcal : kcal;
    const max = Math.floor(base * PROTEIN_MANUAL.maxShare / KCAL_PER_G.protein);
    if (!Number.isInteger(protein) || protein < PROTEIN_MANUAL.min || protein > max) {
      errors.protein = `Белок: целое число от ${PROTEIN_MANUAL.min} до ${f(max)} г.`;
    }
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
