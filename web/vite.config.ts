/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En dev, les appels JMAP/OAuth passent par le proxy de Vite : même origine qu'en production (spec §8).
const target = process.env.STALWART_DEV_URL ?? 'http://127.0.0.1:8080';
const proxy = Object.fromEntries(['/jmap', '/api', '/auth', '/.well-known'].map((p) => [p, { target }]));

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
