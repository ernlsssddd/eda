// Автотесты работы без интернета: в память телефона попадают все файлы, версия меняется с любым файлом.
// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appFiles, appVersion, stampServiceWorker } from '../tools/app-version.js';

const APP = fileURLToPath(new URL('../app/', import.meta.url));
const SW = readFileSync(join(APP, 'sw.js'), 'utf8');

test('в список для работы без интернета попадают все файлы приложения', () => {
  const files = appFiles(APP);
  for (const f of ['index.html', 'css/app.css', 'js/app.js', 'js/products.js', 'js/week.js', 'js/backup.js', 'manifest.webmanifest', 'icons/icon-192.png']) {
    assert.ok(files.includes(f), f);
  }
  assert.ok(!files.includes('sw.js'));
});

test('каждый файл, который грузит index.html, есть в списке', () => {
  const html = readFileSync(join(APP, 'index.html'), 'utf8');
  const files = appFiles(APP);
  const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]);
  assert.ok(refs.length >= 4);
  for (const r of refs) assert.ok(files.includes(r), r);
});

test('каждый модуль, который импортирует приложение, есть в списке', () => {
  const files = appFiles(APP);
  for (const f of files.filter(x => x.endsWith('.js'))) {
    const src = readFileSync(join(APP, f), 'utf8');
    for (const m of src.matchAll(/from '\.\/([^']+)'/g)) assert.ok(files.includes(`js/${m[1]}`), `${f} -> ${m[1]}`);
  }
});

test('sw.js: подставлены версия и список, стартовая страница - первой', () => {
  const out = stampServiceWorker(SW, APP);
  const version = out.match(/const VERSION = '([0-9a-f]{12})';/);
  assert.ok(version);
  const list = JSON.parse(out.match(/const FILES = (\[.*\]);/)[1]);
  assert.equal(list[0], './');
  assert.ok(list.includes('index.html'));
  assert.ok(list.includes('js/app.js'));
  assert.throws(() => stampServiceWorker('нет мест', APP));
});

test('поменялся любой файл - поменялась версия', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eda-version-'));
  try {
    mkdirSync(join(dir, 'js'));
    writeFileSync(join(dir, 'index.html'), '<p>1</p>');
    writeFileSync(join(dir, 'js', 'a.js'), 'export const a = 1;');
    const v1 = appVersion(dir);
    assert.equal(appVersion(dir), v1);
    writeFileSync(join(dir, 'js', 'a.js'), 'export const a = 2;');
    assert.notEqual(appVersion(dir), v1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
