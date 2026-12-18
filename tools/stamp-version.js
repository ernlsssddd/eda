// Перед публикацией: подставляет в sw.js версию и список файлов. Запуск: node tools/stamp-version.js [папка]
// Обычно запускается при публикации на GitHub (.github/workflows/pages.yml). Меняет файл на месте.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampServiceWorker } from './app-version.js';

const root = resolve(process.argv[2] || fileURLToPath(new URL('../app/', import.meta.url)));
const file = join(root, 'sw.js');
writeFileSync(file, stampServiceWorker(readFileSync(file, 'utf8'), root));
console.log(`sw.js: версия ${readFileSync(file, 'utf8').match(/VERSION = '([^']+)'/)[1]}`);
