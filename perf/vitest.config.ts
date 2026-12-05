import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  plugins: [react()],
  root: here('..'),
  resolve: {
    alias: [
      { find: /^firebase\/firestore$/, replacement: here('./fakeFirestore.ts') },
      { find: /^firebase\/database$/, replacement: here('./fakeDatabase.ts') },
      { find: /^firebase\/(app|auth|functions|storage)$/, replacement: here('./fakeMisc.ts') },
      { find: /^@googlemaps\/js-api-loader$/, replacement: here('./fakeMaps.ts') },
    ],
  },
  test: { environment: 'jsdom', include: ['perf/**/*.test.tsx'], testTimeout: 120000, env: { VITE_GOOGLE_MAPS_API_KEY: 'fake-key', VITE_FIREBASE_API_KEY: 'x', VITE_FIREBASE_PROJECT_ID: 'x' }, setupFiles: [here('./setup.ts')] },
});
