import { expect, type Page, test as base } from '@playwright/test';

// Shared test fixture: every navigation waits until React has hydrated.
//
// Root cause of the long-standing flakes (admin category isolation, ARS/USD toggle, calendar
// prev/next, trip delete, skills autocomplete): specs interacted with server-rendered
// controls before hydration attached their handlers — a click or `fill` that lands then does
// nothing, and the retry (on a warm dev server) passes. app/root.tsx sets
// `<html data-hydrated>` from an effect, which only runs after hydration; `goto`/`reload`
// resolve once it's there. A page that never hydrates fails here, loudly, instead of
// producing a mystery flake further down the test.
//
// Import `test` / `expect` from './fixtures' instead of '@playwright/test' in every spec.

const HYDRATION_TIMEOUT_MS = 30_000;

async function waitForHydration(page: Page) {
  await page.waitForSelector('html[data-hydrated]', {
    state: 'attached',
    timeout: HYDRATION_TIMEOUT_MS,
  });
}

export const test = base.extend({
  // `provide` (Playwright's fixture callback, usually named `use`) — renamed so the React
  // hooks lint rule doesn't mistake it for React's `use()`.
  page: async ({ page }, provide) => {
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args: Parameters<Page['goto']>) => {
      const response = await goto(...args);
      await waitForHydration(page);
      return response;
    };
    page.reload = async (...args: Parameters<Page['reload']>) => {
      const response = await reload(...args);
      await waitForHydration(page);
      return response;
    };
    await provide(page);
  },
});

export { expect };
