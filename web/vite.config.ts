/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// En dev, les appels JMAP/OAuth (et les pages RSVP de Stalwart) passent par le proxy de Vite : même origine qu'en production (spec §8).
const target = process.env.STALWART_DEV_URL ?? 'http://127.0.0.1:8080';
const proxy = Object.fromEntries(['/jmap', '/api', '/auth', '/.well-known', '/calendar', '/ui-'].map((p) => [p, { target }]));

// Version affichée dans l'Aide (spec §10), lue dans package.json au build.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 5173, strictPort: true, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
