import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleApi, type ServerEnv } from './server/api';

const MAX_BODY = 20 * 1024 * 1024;

/** Answers /api/... inside the Vite server, so that the key stays out of the browser. */
function apiPlugin(env: ServerEnv): Plugin {
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/api/')) return next();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) {
        res.statusCode = 413;
        res.end();
        return;
      }
      chunks.push(chunk);
    }
    const answer = await handleApi(
      new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers: { 'content-type': req.headers['content-type'] ?? '', ...(req.headers.origin ? { origin: req.headers.origin } : {}) },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      env,
    );
    res.statusCode = answer.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(await answer.text());
  };
  return {
    name: 'emage-api',
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, 'CLOUDFLARE_');
  return {
    root: __dirname,
    server: { port: 3000 },
    preview: { port: 3000 },
    plugins: [react(), apiPlugin({ accountId: (env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(), token: (env.CLOUDFLARE_API_TOKEN ?? '').trim() })],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
