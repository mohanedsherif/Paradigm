import path from 'path';
import { fileURLToPath } from 'url';
import { preview } from 'vite';
import react from '@vitejs/plugin-react';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendDir, '..');

const server = await preview({
  configFile: false,
  root: frontendDir,
  publicDir: path.join(frontendDir, 'public'),
  plugins: [react()],
  resolve: {
    alias: {
      'react-router': path.join(frontendDir, 'node_modules/react-router'),
      'react-dom': path.join(frontendDir, 'node_modules/react-dom'),
      react: path.join(frontendDir, 'node_modules/react'),
      '@app': path.join(repoRoot, 'app/frontend'),
      '@shared': path.join(repoRoot, 'shared/frontend'),
      '@departments': path.join(repoRoot, 'departments')
    }
  },
  build: {
    outDir: path.join(frontendDir, 'dist')
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3002'
    }
  }
});

server.printUrls();
