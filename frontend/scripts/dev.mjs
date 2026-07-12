import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendDir, '..');

const viteConfig = {
  configFile: false,
  root: repoRoot,
  publicDir: path.join(frontendDir, 'public'),
  plugins: [react()],
  resolve: {
    alias: {
      '@app': path.join(repoRoot, 'app/frontend'),
      '@shared': path.join(repoRoot, 'shared/frontend'),
      '@departments': path.join(repoRoot, 'departments')
    }
  },
  build: {
    outDir: path.join(frontendDir, 'dist')
  },
  server: {
    port: 5173,
    fs: {
      allow: [repoRoot]
    },
    proxy: {
      '/api': 'http://127.0.0.1:3002'
    }
  }
};

const server = await createServer(viteConfig);
await server.listen();
server.printUrls();
