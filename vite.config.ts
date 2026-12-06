import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const DATA_FILES = ['sp500.json', 'nasdaq.json'] as const;
const APP_DIR = path.resolve(__dirname, 'app');
const DATA_DIR = path.resolve(__dirname, 'data');

function serveAndBundleMarketDataPlugin(): Plugin {
  const registerMiddleware = (middlewares: {
    use: (
      route: string,
      handler: (
        _req: unknown,
        res: { setHeader: (k: string, v: string) => void },
        next: () => void,
      ) => void,
    ) => void;
  }) => {
    for (const fileName of DATA_FILES) {
      const filePath = path.join(DATA_DIR, fileName);
      middlewares.use(`/data/${fileName}`, (_req, res, next) => {
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        fs.createReadStream(filePath).pipe(res as unknown as NodeJS.WritableStream);
      });
    }
  };

  return {
    name: 'serve-and-bundle-market-data',
    configureServer(server) {
      registerMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      registerMiddleware(server.middlewares);
    },
    generateBundle() {
      for (const fileName of DATA_FILES) {
        const filePath = path.join(DATA_DIR, fileName);
        if (fs.existsSync(filePath)) {
          this.emitFile({
            type: 'asset',
            fileName: `data/${fileName}`,
            source: fs.readFileSync(filePath),
          });
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: '.nojekyll',
        source: '',
      });
    },
  };
}

export default defineConfig({
  root: APP_DIR,
  base: './',
  plugins: [react(), tailwindcss(), serveAndBundleMarketDataPlugin()],
  build: {
    outDir: path.resolve(__dirname, 'docs'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    fs: {
      allow: [__dirname],
    },
  },
});
