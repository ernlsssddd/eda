// Автотесты экранов: приложение запускается целиком, вместо браузера - маленькая заглушка.
// Проверяют переходы и то, что попадает в хранилище; вёрстку смотрим в настоящем браузере.
// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS } from '../app/js/products.js';
import { KEY } from '../app/js/storage.js';
import { dayKey } from '../app/js/day.js';
import { addDays } from '../app/js/week.js';

/* ---------- Заглушка браузера ---------- */

const listeners = { window: {}, document: {} };
const listen = target => (type, fn) => (listeners[target][type] ??= []).push(fn);
const emit = (target, type, event) => (listeners[target][type] ?? []).forEach(fn => fn(event));

const element = () => ({
  innerHTML: '', textContent: '', value: '', placeholder: '', hidden: false, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  addEventListener() {}, focus() {}, blur() {}, select() {}, scrollIntoView() {}, closest: () => null,
  querySelector: () => null, querySelectorAll: () => []
});
const byKey = new Map();
const cached = key => byKey.get(key) ?? byKey.set(key, element()).get(key);

const stored = new Map();
const states = [null];
let pos = 0;
const tick = () => new Promise(resolve => setImmediate(resolve));

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('localStorage', { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)) });
define('document', {
  getElementById: id => cached(`#${id}`), querySelector: cached, querySelectorAll: () => [],
  addEventListener: listen('document'), activeElement: null, visibilityState: 'visible'
});
define('window', { addEventListener: listen('window'), innerWidth: 390, scrollY: 0, scrollTo() {} });
define('matchMedia', () => ({ matches: false }));
define('confirm', () => true);
// Как в браузере: переход по истории случается чуть позже вызова.
define('history', {
  get state() { return states[pos]; },
  pushState(s) { states.length = pos + 1; states.push(s); pos += 1; },
  replaceState(s) { states[pos] = s; },
  go(n) {
    setImmediate(() => {
      if (!n || pos + n < 0 || pos + n >= states.length) return;
      pos += n;
      emit('window', 'popstate', { state: states[pos] });
    });
  },
  back() { this.go(-1); }
});
// Таймеры приложения (уведомления, смена дня) не должны держать тесты открытыми.
const [realTimeout, realInterval] = [setTimeout, setInterval];
define('setTimeout', (...args) => realTimeout(...args).unref());
define('setInterval', (...args) => realInterval(...args).unref());

/* ---------- Что уже лежит на «телефоне» ---------- */

const today = dayKey();
const yesterday = addDays(today, -1);
const rice = PRODUCTS.find(p => !p.units?.length);
const own = i => ({
  id: `c-own${i}`, kind: 'product', name: `Моя еда ${i}`, kcal: 100, protein: 1, fat: 1, carbs: 1,
  units: [], createdAt: `2026-01-0${i % 9 + 1}T10:00:00.000Z`, updatedAt: `2026-01-0${i % 9 + 1}T10:00:00.000Z`
});
stored.set(KEY, JSON.stringify({
  version: 1,
  entries: [{
    id: 'e-old', date: yesterday, time: '09:00', productId: rice.id, name: rice.name, grams: 150, unit: null, count: null,
    per100: { kcal: rice.kcal, protein: rice.protein, fat: rice.fat, carbs: rice.carbs },
    kcal: rice.kcal * 1.5, protein: 1, fat: 1, carbs: 1, price: null, createdAt: `${yesterday}T09:00:00.000Z`
  }],
  favorites: [rice.id],
  custom: Array.from({ length: 10 }, (_, i) => own(i)),
  prices: {},
  weights: []
}));

await import('../app/js/app.js');

/* ---------- Что делает человек ---------- */

const screen = () => document.getElementById('app').innerHTML;
const results = () => document.getElementById('results').innerHTML;
const data = () => JSON.parse(stored.get(KEY));

async function click(act, dataset = {}) {
  const el = { dataset: { act, ...dataset } };
  emit('document', 'click', { target: { closest: sel => (sel === '[data-act]' ? el : null) } });
  await tick();
}

function type(name, value, id) {
  const target = { name, value, id };
  emit('document', 'input', { type: 'input', target });
  emit('document', 'change', { type: 'change', target });
}

// Поля формы берём из того, что сейчас нарисовано на экране; values - что человек вписал.
async function submit(id, values = {}) {
  assert.ok(screen().includes(`id="${id}"`), `на экране нет формы ${id}`);
  const field = name => {
    const drawn = screen().match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0];
    if (!drawn) return null;
    return { value: values[name] ?? drawn.match(/value="([^"]*)"/)?.[1] ?? '', focus() {} };
  };
  emit('document', 'submit', { preventDefault() {}, target: { id, elements: { namedItem: field } } });
  await tick();
}

const home = async () => {
  await click('done');
  await click('today');
};

/* ---------- Сценарии ---------- */

test('главный экран: избранное - рядом чипов выше ленты дня', () => {
  assert.ok(screen().indexOf('fav-row') > 0);
  assert.ok(screen().indexOf('fav-row') < screen().indexOf('>Сегодня</h2>'));
});

test('«Моё»: сначала восемь, по кнопке - все', async () => {
  await click('add');
  assert.ok(screen().includes('Показать все · 10'));
  await click('own-all');
  assert.ok(!results().includes('Показать все'));
  for (let i = 0; i < 10; i += 1) assert.ok(results().includes(`Моя еда ${i}`), `Моя еда ${i}`);
  await click('back');
});

test('нет продукта для блюда: заводим его и возвращаемся в тот же рецепт', async () => {
  await click('add');
  await click('new-dish');
  type('name', 'Мой суп');
  await click('add-part');
  await click('pick', { id: rice.id });
  await submit('portion-form', { amount: '100' });
  assert.ok(screen().includes('id="dish-form"'));

  await click('add-part');
  type('q', 'фыфа особая', 'q');
  assert.ok(results().includes('data-act="new-product"'));

  // Передумал на полпути: назад к поиску, блюдо и начатый продукт на месте.
  await click('new-product');
  type('kcal', '200');
  await click('back');
  assert.ok(screen().includes('id="q"'));
  await click('new-product');
  assert.ok(screen().includes('value="Фыфа особая"'));
  assert.ok(screen().includes('value="200"'));

  for (const [name, value] of [['protein', '10'], ['fat', '5'], ['carbs', '20']]) type(name, value);
  await submit('product-form');
  assert.ok(screen().includes('id="portion-form"'));
  assert.ok(screen().includes('Фыфа особая'));
  await submit('portion-form', { amount: '50' });

  assert.ok(screen().includes('id="dish-form"'));
  assert.ok(screen().includes('value="Мой суп"'));
  assert.ok(screen().includes(rice.name));
  assert.ok(screen().includes('Фыфа особая'));
  assert.equal(data().custom.filter(c => c.name === 'Фыфа особая').length, 1);
});

test('порции блюда: сохраняются, записываются половиной порции', async () => {
  type('servings', '4');
  await submit('dish-form');
  const dish = data().custom.find(c => c.name === 'Мой суп');
  assert.equal(dish.servings, 4);
  assert.deepEqual(dish.units, [{ label: 'порция', g: 37.5 }, { label: 'блюдо', g: 150 }]);
  assert.ok(screen().includes('<span>порция</span>'));
  assert.ok(screen().includes('<span>всё блюдо</span>'));

  await submit('portion-form', { amount: '0,5' });
  const entry = data().entries.at(-1);
  assert.equal(entry.count, 0.5);
  assert.equal(entry.grams, 18.8);
  assert.ok(screen().includes('0,5 порции'));
});

test('цена за штуки не превращается в граммы при правке продукта', async () => {
  await click('add');
  await click('new-product');
  type('name', 'Яйцо своё');
  for (const [name, value] of [['kcal', '150'], ['protein', '12'], ['fat', '11'], ['carbs', '1'], ['pieceGrams', '50']]) type(name, value);
  type('packUnit', 'pcs');
  type('packPrice', '900');
  type('packAmount', '10');
  await submit('product-form');
  const id = data().custom.find(c => c.name === 'Яйцо своё').id;
  assert.deepEqual([data().prices[id].count, data().prices[id].grams], [10, 500]);

  await click('edit-custom');
  assert.ok(screen().includes('value="pcs" checked'));
  assert.match(screen(), /name="packAmount"[^>]*value="10"/);

  // Вес штуки поправили, цену не трогали: упаковка осталась в штуках, дата цены та же.
  type('pieceGrams', '60');
  await submit('product-form');
  assert.deepEqual([data().prices[id].count, data().prices[id].grams], [10, 600]);
  await home();
});

test('«Неделя»: цену упаковки меняем прямо в списке', async () => {
  await click('week');
  assert.ok(screen().includes('Цены упаковок · 1'));
  // Здесь service worker не зарегистрировался - работу без интернета не обещаем.
  assert.ok(screen().includes('Так приложение открывается одним касанием'));
  assert.ok(!screen().includes('работает без интернета'));
  const [id] = Object.keys(data().prices);
  const price = value => {
    const small = { innerHTML: '' };
    const target = { name: 'listPrice', value, dataset: { id }, closest: () => ({ querySelector: () => small }) };
    emit('document', 'change', { type: 'change', target });
    return target;
  };
  price('1200');
  assert.deepEqual([data().prices[id].price, data().prices[id].count, data().prices[id].date], [1200, 10, today]);
  // Мусор цену не портит.
  const field = price('');
  assert.equal(data().prices[id].price, 1200);
  assert.equal(field.value, '1200');
  await home();
});

test('прошлый день: повтор записи на сегодня с той же порцией', async () => {
  await click('day-prev');
  assert.ok(screen().includes('data-act="repeat" data-id="e-old"'));
  const before = data().entries.length;
  await click('repeat', { id: 'e-old' });
  assert.ok(screen().includes('Записать на сегодня'));
  assert.equal(data().entries.length, before, 'без подтверждения ничего не пишем');
  await submit('portion-form');
  const copy = data().entries.at(-1);
  assert.equal(data().entries.length, before + 1);
  assert.deepEqual([copy.date, copy.productId, copy.grams], [today, rice.id, 150]);
  assert.equal(data().entries.find(e => e.id === 'e-old').date, yesterday);
  // Остались на вчерашнем дне - уведомление говорит, куда записали.
  assert.ok(document.getElementById('toast').textContent.startsWith('Записано на сегодня: '));
});
