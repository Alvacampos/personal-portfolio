import { expect, test } from '@playwright/test';

test.describe('Navigation', () => {
  test('navigates from home to /skills via the CV button', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /CV/i }).first().click();
    await expect(page).toHaveURL(/\/skills$/);
    // The section h2 "Work Experience" was removed (the h1 +
    // Total-years card already announce the page). Assert the page
    // title h1 instead.
    await expect(
      page.getByRole('heading', { name: 'Skills & Work Experience', level: 1 })
    ).toBeVisible();
  });

  test('navigates to /education via the Education button', async ({ page }) => {
    await page.goto('/');
    await page
      .getByRole('link', { name: /Education/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/education$/);
    await expect(
      page.getByRole('heading', { name: 'Degrees', exact: true, level: 2 })
    ).toBeVisible();
  });

  test('exposes external links to GitHub and LinkedIn', async ({ page }) => {
    await page.goto('/');
    const github = page.getByRole('link', { name: 'Github' }).first();
    const linkedin = page.getByRole('link', { name: 'Linkedin' }).first();
    await expect(github).toHaveAttribute('href', 'https://github.com/Alvacampos');
    await expect(linkedin).toHaveAttribute(
      'href',
      'https://www.linkedin.com/in/gonzaloalvarezcampos/'
    );
  });

  test('client-side navigation moves focus to main and announces the page', async ({ page }) => {
    await page.goto('/');
    // Wait for hydration: the theme toggle only gets its handler once React is live.
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-theme'));
    await page
      .getByRole('link', { name: /Education/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/education$/);
    const announcer = page.locator('.route-announcer');
    await expect(announcer).toHaveText(/Education/);
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('skip link moves keyboard focus into the main content', async ({ page }) => {
    await page.goto('/education');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: /skip to content/i })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });
});
