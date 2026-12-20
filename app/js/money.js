// Деньги: цена упаковки -> стоимость порции, стоимость своего блюда, цена по умолчанию.
// Чистые функции - их проверяют автотесты (tests/money.test.js).
// Цены вводит только владелец. Рядом с ценой храним дату ввода.
import { dayKey } from './day.js';
import { round1 } from './food.js';

export const MAX_PRICE = 1000000;
export const MAX_PACK_GRAMS = 100000;
export const MAX_PACK_COUNT = 1000;

// Тенге - целыми.
export const roundTenge = x => Math.round(x);

// Пользуется ли человек деньгами: задал бюджет или хоть раз записал цену. Нет - деньги не показываем.
export const usesMoney = (entries, budgetWeek) =>
  Number.isFinite(budgetWeek) || entries.some(e => Number.isFinite(e.price));

// Цена упаковки: {price, grams, count, unit, date}. Упаковка - в граммах или в штуках (яйца - 10 шт).
export function makePackPrice({ price, amount, unit = null, now = new Date() }) {
  return {
    price,
    grams: unit ? round1(unit.g * amount) : amount,
    count: unit ? amount : null,
    unit: unit ? { label: unit.label, g: unit.g } : null,
    date: dayKey(now)
  };
}

export function validatePackPrice({ price, amount, unit = null }) {
  const errors = {};
  if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) errors.packPrice = 'Введи цену упаковки, например 900.';
  const max = unit ? MAX_PACK_COUNT : MAX_PACK_GRAMS;
  if (!Number.isFinite(amount) || amount <= 0 || amount > max) {
    errors.packAmount = unit ? 'Сколько штук в упаковке? Например, 10.' : 'Сколько граммов в упаковке? Например, 800.';
  }
  return { ok: !Object.keys(errors).length, errors };
}

// Вес штуки своего продукта поправили: упаковка в штуках весит теперь по-новому, цена и дата те же.
export function repackPieces(rec, units = []) {
  const unit = rec?.unit && units.find(u => u.label === rec.unit.label);
  if (!unit || unit.g === rec.unit.g) return rec;
  return { ...rec, grams: round1(unit.g * rec.count), unit: { label: unit.label, g: unit.g } };
}

// Цена за грамм.
export const packRate = rec => (rec && rec.grams > 0 && Number.isFinite(rec.price) ? rec.price / rec.grams : null);

// Стоимость порции. Нет цены - null (в деньги не идёт).
export const costFor = (rate, grams) => (rate == null || !Number.isFinite(grams) ? null : roundTenge(rate * grams));

// Цена, которую вписали руками (доставка). Пусто - без цены, 0 - бесплатно.
export function validatePrice(value) {
  if (value == null) return { ok: true };
  if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return { ok: false, error: 'Введи сумму в тенге, например 1500. Без цены - оставь пустым.' };
  return { ok: true };
}

// Сколько бюджета приходится на каждый оставшийся день. Перебор или дней не осталось - null.
export const perDayLeft = (budget, spent, daysLeft) =>
  Number.isFinite(budget) && daysLeft > 0 && budget >= spent ? Math.floor((budget - spent) / daysLeft) : null;

// Стоимость блюда по ценам его продуктов. Продукты без цены перечисляем: цену блюда без них не прячем.
export function dishCost(parts, rateOf) {
  let cost = 0;
  let priced = 0;
  const missing = [];
  for (const part of parts) {
    const rate = rateOf(part.productId);
    if (rate == null) missing.push(part.name);
    else {
      cost += rate * part.grams;
      priced += 1;
    }
  }
  return { cost: priced ? roundTenge(cost) : null, missing };
}

const newestFirst = (a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));

// Цена за грамм для новой порции. По порядку:
// 1) своя цена упаковки, 2) у своего блюда - по ценам продуктов (только если цены есть у всех),
// 3) как в прошлый раз, 4) нет цены. Часть стоимости за всю не выдаём: её кладём в partial.
export function priceRate(product, { prices = {}, entries = [] } = {}) {
  const pack = prices[product.id];
  const fromPack = packRate(pack);
  if (fromPack != null) return { rate: fromPack, from: 'pack', pack };

  let partial;
  if (product.kind === 'dish' && product.parts?.length) {
    const dish = dishCost(product.parts, id => packRate(prices[id]));
    const total = product.grams;
    if (dish.cost != null && total > 0) {
      if (!dish.missing.length) return { rate: dish.cost / total, from: 'dish', cost: dish.cost, total, missing: [] };
      partial = { cost: dish.cost, total, missing: dish.missing };
    }
  }

  const last = entries
    .filter(e => e.productId === product.id && Number.isFinite(e.price) && e.grams > 0)
    .sort(newestFirst)[0];
  if (last) return { rate: last.price / last.grams, from: 'last', last: { price: last.price, grams: last.grams, date: last.date } };

  return partial ? { rate: null, from: null, partial } : { rate: null, from: null };
}
