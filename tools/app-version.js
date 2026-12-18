// Версия приложения и список его файлов для работы без интернета (app/sw.js).
// Версия - отпечаток всех файлов: поменялся хоть один - телефон скачает новую версию.
// Используют локальный сервер (tools/serve.js) и публикация (tools/stamp-version.js).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SKIP = new Set(['sw.js']);

export function appFiles(root) {
  const out = [];
  const walk = dir => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (!ent.name.startsWith('.')) out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root);
  return out.filter(f => !SKIP.has(f)).sort();
}

export function appVersion(root, files = appFiles(root)) {
  const hash = createHash('sha256');
  for (const f of files) {
    hash.update(f);
    hash.update(readFileSync(join(root, f)));
  }
  return hash.digest('hex').slice(0, 12);
}

// Текст sw.js с подставленными версией и списком файлов. Стартовая страница - './'.
export function stampServiceWorker(source, root) {
  const files = appFiles(root);
  const list = ['./', ...files.filter(f => f !== 'index.html'), 'index.html'];
  const version = `const VERSION = '${appVersion(root, files)}';`;
  const filesLine = `const FILES = ${JSON.stringify(list)};`;
  if (!source.includes("const VERSION = 'dev';") || !source.includes('const FILES = [];')) {
    throw new Error('В sw.js нет мест для версии и списка файлов');
  }
  return source.replace("const VERSION = 'dev';", version).replace('const FILES = [];', filesLine);
}
