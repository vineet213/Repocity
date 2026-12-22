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

const TITLE = 'RepoCity';
const DESCRIPTION = 'Explore any public GitHub repository as a 3D city, and see what a pull request touches.';

/** Previews need absolute addresses, so they are only added when VITE_SITE_URL says where the site will live. */
function linkPreview(): Plugin {
  let site: URL | null = null;
  return {
    name: 'link-preview',
    configResolved({ env }) {
      const address: unknown = env['VITE_SITE_URL'];
      if (typeof address !== 'string' || address === '') return;
      site = new URL(address.endsWith('/') ? address : `${address}/`);
      if (site.protocol !== 'https:') throw new Error('VITE_SITE_URL must start with https://');
    },
    transformIndexHtml() {
      if (!site) return [];
      const image = new URL('social.png', site).href;
      const properties = {
        'og:type': 'website', 'og:site_name': TITLE, 'og:title': TITLE, 'og:description': DESCRIPTION, 'og:url': site.href,
        'og:image': image, 'og:image:width': '1200', 'og:image:height': '630',
        'og:image:alt': 'The expressjs/express repository as a 3D city on an island at golden hour',
      };
      const names = { 'twitter:card': 'summary_large_image', 'twitter:title': TITLE, 'twitter:description': DESCRIPTION, 'twitter:image': image };
      return [
        ...Object.entries(properties).map(([property, content]) => ({ tag: 'meta', attrs: { property, content } })),
        ...Object.entries(names).map(([name, content]) => ({ tag: 'meta', attrs: { name, content } })),
      ];
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the build works on GitHub Pages under any repo name.
  base: './',
  plugins: [react(), relaxCspInDev(), linkPreview()],
  // three.js alone is most of the scene chunk. The real limit is the gzip budget in scripts/checkSize.ts.
  build: { target: 'es2023', sourcemap: true, chunkSizeWarningLimit: 1100 },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'action/**/*.test.ts'], environment: 'node' },
});
