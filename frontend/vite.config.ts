import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// In development the API runs on :8787 (backend `npm run dev`); /api calls are proxied to it.
export default defineConfig({
  plugins: [preact()],
  server: { host: '0.0.0.0', proxy: { '/api': 'http://localhost:8787' } },
  build: { target: 'es2020' }
});
