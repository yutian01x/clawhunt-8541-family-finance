import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function sendText(res, status, text, isHead = false) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(isHead ? undefined : text);
}

export function createStaticServer(rootDir = ROOT_DIR) {
  const safeRoot = path.resolve(rootDir);
  return http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const isHead = method === 'HEAD';
    if (method !== 'GET' && !isHead) {
      sendText(res, 405, 'Method Not Allowed', isHead);
      return;
    }

    let decodedPath;
    try {
      const rawUrl = req.url || '/';
      const qIndex = rawUrl.indexOf('?');
      const rawPath = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      sendText(res, 400, 'Bad Request: malformed URL encoding', isHead);
      return;
    }

    if (decodedPath.includes('\0')) {
      sendText(res, 400, 'Bad Request: null byte in path', isHead);
      return;
    }

    if (decodedPath === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    const normalizedRel = decodedPath.endsWith('/') ? `${decodedPath}index.html` : decodedPath;
    const targetPath = path.resolve(safeRoot, `.${normalizedRel}`);
    const relCheck = path.relative(safeRoot, targetPath);

    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      sendText(res, 403, 'Forbidden', isHead);
      return;
    }

    try {
      let filePath = targetPath;
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        await fs.access(filePath);
      }
      const ext = path.extname(filePath).toLowerCase();
      const body = await fs.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-store'
      });
      res.end(isHead ? undefined : body);
    } catch (err) {
      const code = err && (err.code === 'ENOENT' || err.code === 'ENOTDIR') ? 404 : 500;
      sendText(res, code, code === 404 ? 'Not Found' : 'Internal Server Error', isHead);
    }
  });
}

export async function startServer(port = 4173, rootDir = ROOT_DIR) {
  const server = createStaticServer(rootDir);
  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}`,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  startServer(port)
    .then((srv) => {
      console.log(`[static-server] Serving ${ROOT_DIR} at ${srv.baseUrl}`);
      console.log(`  Reference App: ${srv.baseUrl}/reference/index.html`);
      const shutdown = () => srv.close().finally(() => process.exit(0));
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[static-server] Failed to start:', err);
      process.exit(1);
    });
}
