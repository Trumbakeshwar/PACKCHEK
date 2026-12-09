import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './createApp.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

let cachedApp: ReturnType<typeof createApp> | null = null;

export function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function vercelHandler(
  req: IncomingMessage & { body?: unknown; _body?: boolean; readableEnded?: boolean },
  res: ServerResponse
): Promise<void> {
  const app = getApp();

  // If Vercel stripped the /api prefix, normalize req.url so Express routes match
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }

  if (req.body !== undefined && req.readableEnded && req._body === undefined) {
    req._body = true;
  }

  return new Promise<void>((resolve, reject) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    app(req as any, res as any, (err?: unknown) => {
      if (err) {
        if (!res.headersSent) {
          const status = typeof (err as any)?.status === 'number' ? (err as any).status : 500;
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: (err as any)?.message || 'Internal server error.' }));
        }
        resolve();
      } else {
        if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `API endpoint ${req.method} ${req.url} not found.` }));
        }
        resolve();
      }
    });
  });
}
