import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// For GitHub Pages set base to '/<repo-name>/'
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || '/',
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
