import {
  createApp,
  PORT,
  DEFAULT_GEMINI_VISION_MODEL,
} from './src/server/createApp.ts';

export * from './src/server/createApp.ts';

// Mount Vite middleware in dev or serve static files in production
export async function startServer() {
  const app = createApp();
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const express = (await import('express')).default;
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile('dist/index.html', { root: '.' });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Legal Metrology Compliance Inspector server running on http://0.0.0.0:${PORT} [GEMINI_MODEL=${
        process.env.GEMINI_MODEL || DEFAULT_GEMINI_VISION_MODEL
      }]`
    );
  });
}

if (!process.env.VITEST && !process.env.VERCEL && !process.env.VERCEL_ENV) {
  startServer();
}
