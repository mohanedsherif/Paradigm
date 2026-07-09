import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const repoRoot = path.resolve(process.cwd(), '..');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@app': path.resolve(repoRoot, 'app/frontend'),
      '@shared': path.resolve(repoRoot, 'shared/frontend'),
      '@departments': path.resolve(repoRoot, 'departments')
    }
  },
  server: {
    port: 5173,
    fs: {
      allow: [repoRoot]
    },
    proxy: {
      '/api': 'http://localhost:3002'
    }
  }
});
