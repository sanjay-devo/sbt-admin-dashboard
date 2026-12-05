import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // BASE_PATH lets the same build run at a sub-path (GitHub Pages: /sbt-admin-dashboard/) or at / (Firebase Hosting).
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  server: { port: 5173 },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Storage (logo upload only) is excluded so it stays a lazily-loaded chunk.
            { name: 'firebase', test: /node_modules[\\/](@firebase[\\/](?!storage)|firebase[\\/](?!storage))/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
});
