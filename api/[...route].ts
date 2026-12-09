import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(
  req: IncomingMessage & { body?: unknown; _body?: boolean; readableEnded?: boolean },
  res: ServerResponse
): Promise<void> {
  const app = getApp();

  if (req.body !== undefined && req.readableEnded && req._body === undefined) {
    req._body = true;
  }

  return new Promise<void>((resolve, reject) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    app(req as any, res as any, (err?: unknown) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}
