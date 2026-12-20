// Свои продукты (цифры с упаковки) и свои блюда из нескольких продуктов.
// Чистые функции - их проверяют автотесты (tests/custom.test.js).
import { MAX_GRAMS, gramsFor, round1 } from './food.js';

export const MAX_NAME = 60;
export const MAX_KCAL = 900;
export const MAX_PARTS = 50;
export const MAX_DISH_GRAMS = 50000;
export const MAX_SERVINGS = 100;

const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;

function nameError(name, what) {
  const n = cleanName(name);
  if (!n) return `Как называется ${what}?`;
  if (n.length > MAX_NAME) return `Название - до ${MAX_NAME} знаков.`;
  return null;
}

// Свой продукт: цифры на 100 г с упаковки. Белки, жиры и углеводы нужны все: нет данных - не выдумываем.
export function validateCustomProduct({ name, kcal, protein, fat, carbs, pieceGrams }) {
  const errors = {};
  const nErr = nameError(name, 'продукт');
  if (nErr) errors.name = nErr;
  if (!inRange(kcal, 0, MAX_KCAL)) errors.kcal = `Калории на 100 г: от 0 до ${MAX_KCAL}.`;
  const macro = { protein, fat, carbs };
  for (const [k, v] of Object.entries(macro)) {
    if (!inRange(v, 0, 100)) errors[k] = 'От 0 до 100 г.';
  }
  if (!errors.protein && !errors.fat && !errors.carbs && protein + fat + carbs > 100.5) {
    errors.carbs = 'Белки, жиры и углеводы вместе - не больше 100 г на 100 г.';
  }
  if (pieceGrams != null && !inRange(pieceGrams, 1, MAX_GRAMS)) errors.pieceGrams = `Вес штуки: от 1 до ${MAX_GRAMS} г. Или оставь пустым.`;
  return { ok: !Object.keys(errors).length, errors };
}

// Подсказка, а не запрет: калории сильно расходятся с белками, жирами и углеводами - возможно, опечатка.
export function energyMismatch({ kcal, protein, fat, carbs }) {
  if (![kcal, protein, fat, carbs].every(Number.isFinite)) return null;
  const expected = 4 * protein + 9 * fat + 4 * carbs;
  return Math.abs(kcal - expected) > Math.max(30, expected * 0.25) ? Math.round(expected) : null;
}

export function makeCustomProduct({ name, kcal, protein, fat, carbs, pieceGrams = null }, { id, now = new Date(), old = null }) {
  return {
    id: old?.id ?? id,
    kind: 'product',
    name: cleanName(name),
    kcal, protein, fat, carbs,
    units: pieceGrams ? [{ label: 'шт', g: pieceGrams }] : [],
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString()
  };
}

const per100Of = p => ({ kcal: p.kcal, protein: p.protein, fat: p.fat, carbs: p.carbs });

// Продукт в блюде. Цифры на 100 г сохраняются: если продукт потом удалят, блюдо не сломается.
export function makePart(product, { unit = null, count = null, grams }) {
  return {
    productId: product.id,
    name: product.name,
    grams: unit ? gramsFor(unit, count) : grams,
    unit: unit ? { label: unit.label, g: unit.g } : null,
    count: unit ? count : null,
    per100: per100Of(product)
  };
}

// Блюдо целиком и на 100 г. Вес готового блюда - по желанию: при варке вес меняется
// (крупа впитывает воду, мясо ужаривается). Не взвесили - считаем по весу продуктов.
export function dishNutrition(parts, cookedGrams = null) {
  const sum = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  let rawGrams = 0;
  for (const part of parts) {
    rawGrams += part.grams;
    for (const k of Object.keys(sum)) sum[k] += (part.per100[k] * part.grams) / 100;
  }
  const grams = cookedGrams || rawGrams;
  const per100 = {};
  const total = {};
  for (const k of Object.keys(sum)) {
    total[k] = round1(sum[k]);
    per100[k] = grams > 0 ? round1((sum[k] / grams) * 100) : 0;
  }
  return { rawGrams: round1(rawGrams), grams: round1(grams), total, per100 };
}

export function validateDish({ name, parts, cookedGrams, servings = null }) {
  const errors = {};
  const nErr = nameError(name, 'блюдо');
  if (nErr) errors.name = nErr;
  if (!parts?.length) errors.parts = 'Добавь хотя бы один продукт.';
  else if (parts.length > MAX_PARTS) errors.parts = `В блюде - до ${MAX_PARTS} продуктов.`;
  if (cookedGrams != null && !inRange(cookedGrams, 1, MAX_DISH_GRAMS)) {
    errors.cookedGrams = `Вес готового блюда: от 1 до ${MAX_DISH_GRAMS.toLocaleString('ru-RU')} г. Или оставь пустым.`;
  }
  if (servings != null && !(Number.isInteger(servings) && inRange(servings, 1, MAX_SERVINGS))) {
    errors.servings = `Порций: целое число от 1 до ${MAX_SERVINGS}. Или оставь пустым.`;
  }
  return { ok: !Object.keys(errors).length, errors };
}

// Порции блюда записываются как штуки: порция и (если их несколько) всё блюдо. Граммы остаются.
export function dishUnits(grams, servings) {
  if (!servings) return [];
  const one = { label: 'порция', g: round1(grams / servings) };
  return servings > 1 ? [one, { label: 'блюдо', g: grams }] : [one];
}

export function makeDish({ name, parts, cookedGrams = null, servings = null }, { id, now = new Date(), old = null }) {
  const n = dishNutrition(parts, cookedGrams);
  return {
    id: old?.id ?? id,
    kind: 'dish',
    name: cleanName(name),
    ...n.per100,
    grams: n.grams,
    rawGrams: n.rawGrams,
    cookedGrams: cookedGrams || null,
    parts: parts.map(p => ({ ...p, unit: p.unit ? { ...p.unit } : null, per100: { ...p.per100 } })),
    servings: servings || null,
    units: dishUnits(n.grams, servings),
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString()
  };
}
