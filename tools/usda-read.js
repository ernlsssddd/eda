// Чтение таблицы USDA FoodData Central (SR Legacy, CSV). Нужно только для сборки базы,
// в приложение не входит. Сама таблица лежит в data-src/ (не в git) - скачивается с
// https://fdc.nal.usda.gov/download-datasets/ (FoodData_Central_sr_legacy_food_csv_2018-04.zip).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Простой разбор CSV: поля в кавычках, "" внутри кавычек - это одна кавычка.
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function table(dir, name) {
  const [head, ...rows] = parseCSV(readFileSync(join(dir, `${name}.csv`), 'utf8'));
  return rows.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

// Номера показателей в USDA: энергия (ккал), белок, жиры, углеводы - на 100 г.
export const NUTRIENTS = { 1008: 'kcal', 1003: 'protein', 1004: 'fat', 1005: 'carbs' };

export function loadUSDA(dir) {
  const units = new Map(table(dir, 'measure_unit').map(u => [u.id, u.name]));
  const foods = new Map();
  for (const f of table(dir, 'food')) {
    foods.set(f.fdc_id, { fdcId: Number(f.fdc_id), desc: f.description, category: f.food_category_id, portions: [] });
  }
  for (const n of table(dir, 'food_nutrient')) {
    const key = NUTRIENTS[n.nutrient_id];
    const food = foods.get(n.fdc_id);
    if (key && food && n.amount !== '') food[key] = Number(n.amount);
  }
  for (const p of table(dir, 'food_portion')) {
    const food = foods.get(p.fdc_id);
    if (!food) continue;
    food.portions.push({
      seq: Number(p.seq_num),
      amount: Number(p.amount),
      unit: units.get(p.measure_unit_id) ?? '',
      modifier: p.modifier,
      desc: p.portion_description,
      g: Number(p.gram_weight)
    });
  }
  for (const f of foods.values()) f.portions.sort((a, b) => a.seq - b.seq);
  return foods;
}
