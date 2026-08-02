import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const repoRoot = path.resolve(process.cwd(), '..');
const dependencyRoot = path.resolve(process.cwd(), 'node_modules');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'react-router': path.join(dependencyRoot, 'react-router'),
      'react-dom': path.join(dependencyRoot, 'react-dom'),
      react: path.join(dependencyRoot, 'react'),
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
      '/api': 'http://localhost:3001'
    }
  }
});
