import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset URLs, so the build works on GitHub Pages under any repo name.
  base: './',
  plugins: [react()],
  build: { target: 'es2023', sourcemap: true },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'action/**/*.test.ts'], environment: 'node' },
});
