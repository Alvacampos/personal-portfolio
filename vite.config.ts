import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 8788,
  },
  // Dev only: pre-bundle client deps that Vite would otherwise discover late — on the first
  // visit to /skills (timeline), /admin (recharts, react-day-picker) or any page (date-fns,
  // react-intl). Late discovery re-optimizes and FORCE-RELOADS the page ("optimized
  // dependencies changed. reloading"), which killed in-flight E2E interactions on cold CI
  // runs — the root of the flaky admin/skills tests. No effect on production builds.
  optimizeDeps: {
    include: [
      'date-fns',
      'date-fns/locale',
      'react-intl',
      'react-vertical-timeline-component',
      'recharts',
      'react-day-picker',
      'react-day-picker/locale',
    ],
  },
  resolve: {
    // Vite 8 resolves tsconfig `paths` (`~/*` → `./app/*`, etc.)
    // natively — no plugin needed. Vitest already uses the same flag
    // (see vitest.config.ts).
    tsconfigPaths: true,
  },
  build: {
    // No sourcemaps in production — they leak source paths and add MB to
    // the deploy. Stack traces in browser tools still show minified names,
    // which is fine for a personal site.
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
      },
    },
  },
  plugins: [
    // Non-app config (ssr, prerender) lives in react-router.config.ts,
    // not here.
    reactRouter(),
  ],
});
