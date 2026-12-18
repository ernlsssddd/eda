// Собирает базу продуктов приложения (app/js/products.js) из таблицы USDA и списка tools/products-list.js.
// Запуск: node tools/build-products.js data-src/usda-sr-legacy/FoodData_Central_sr_legacy_food_csv_2018-04
// Цифры только из таблицы: если номера, показателя или порции нет - сборка останавливается с ошибкой.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIST } from './products-list.js';
import { loadUSDA } from './usda-read.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Укажи папку с таблицей USDA (CSV).');
  process.exit(1);
}

const foods = loadUSDA(dir);
const portionText = p => `${p.amount} ${p.unit === 'undetermined' ? '' : p.unit} ${p.modifier} ${p.desc}`.replace(/\s+/g, ' ').trim();
const round1 = x => Math.round(x * 10) / 10;

const errors = [];
const seen = new Set();
const products = [];

for (const [fdcId, name, opts = {}] of LIST) {
  const food = foods.get(String(fdcId));
  if (!food) { errors.push(`${fdcId} ${name}: нет в таблице`); continue; }
  if (seen.has(fdcId)) { errors.push(`${fdcId} ${name}: повтор`); continue; }
  seen.add(fdcId);
  for (const key of ['kcal', 'protein', 'fat', 'carbs']) {
    if (!Number.isFinite(food[key])) errors.push(`${fdcId} ${name}: нет показателя ${key}`);
  }
  const units = [];
  for (const [label, pattern] of opts.u ?? []) {
    const re = new RegExp(pattern, 'i');
    const portion = food.portions.find(p => re.test(portionText(p)));
    if (!portion) {
      errors.push(`${fdcId} ${name}: порция «${label}» (${pattern}) не найдена. Есть: ${food.portions.map(portionText).join(' | ')}`);
      continue;
    }
    units.push({ label, g: round1(portion.g) });
  }
  products.push({
    id: `u${fdcId}`,
    name,
    kcal: Math.round(food.kcal),
    protein: round1(food.protein),
    fat: round1(food.fat),
    carbs: round1(food.carbs),
    ...(units.length ? { units } : {}),
    ...(opts.a ? { alias: opts.a } : {}),
    ...(opts.n ? { note: opts.n } : {}),
    fdc: fdcId,
    usda: food.desc
  });
}

if (errors.length) {
  console.error(`Ошибок: ${errors.length}\n${errors.join('\n')}`);
  process.exit(1);
}

const names = new Set();
for (const p of products) {
  if (names.has(p.name)) { console.error(`Повтор названия: ${p.name}`); process.exit(1); }
  names.add(p.name);
}

const out = `// СГЕНЕРИРОВАНО tools/build-products.js - руками не править, правь tools/products-list.js.
// Источник цифр: USDA FoodData Central, SR Legacy (апрель 2018), https://fdc.nal.usda.gov/
// Калории, белки, жиры, углеводы - на 100 г. units - вес штуки или порции в граммах из той же таблицы.
// fdc - номер продукта в FoodData Central, usda - его название там.

export const SOURCE = { name: 'USDA FoodData Central', dataset: 'SR Legacy, 04.2018', url: 'https://fdc.nal.usda.gov/' };

export const PRODUCTS = [
${products.map(p => `  ${JSON.stringify(p)}`).join(',\n')}
];
`;
const target = fileURLToPath(new URL('../app/js/products.js', import.meta.url));
writeFileSync(target, out);
console.log(`Готово: ${products.length} продуктов -> ${target}`);
