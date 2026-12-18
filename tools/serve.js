// Локальный сервер только для проверки на этом компьютере: отдаёт папку app/.
// В само приложение не входит. Запуск: node tools/serve.js, потом открыть http://localhost:5173
// Другой порт: node tools/serve.js 5174 - у него своё отдельное хранилище (так Claude проверяет на вымышленных данных).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampServiceWorker } from './app-version.js';

const ROOT = resolve(fileURLToPath(new URL('../app/', import.meta.url)));
const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(ROOT, `.${path}`);
    if (!file.startsWith(ROOT + sep)) {
      res.writeHead(403).end();
      return;
    }
    let body = await readFile(file);
    // sw.js - с версией по текущим файлам, как при публикации: правка файла = новая версия.
    if (path === '/sw.js') body = stampServiceWorker(body.toString('utf8'), ROOT);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Не найдено');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Приложение: http://localhost:${PORT}/`));
