import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * React refresh and Vite's injected styles need inline code, which the policy in
 * index.html forbids. Only the dev server drops it; builds and preview keep it.
 */
function relaxCspInDev(): Plugin {
  return {
    name: 'relax-csp-in-dev',
    apply: (_config, env) => env.command === 'serve' && env.isPreview !== true,
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace(/<meta\s[^>]*http-equiv="Content-Security-Policy"[^>]*>/i, ''),
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the build works on GitHub Pages under any repo name.
  base: './',
  plugins: [react(), relaxCspInDev()],
  build: { target: 'es2023', sourcemap: true },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'action/**/*.test.ts'], environment: 'node' },
});
