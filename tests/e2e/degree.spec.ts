import { expect, test } from '@playwright/test';

// /degree paints from KV and streams live data from the UBP Worker. Under `npm run dev` (the
// Playwright webServer) both are stubs serving the SYNTHETIC fixture
// (app/data/degree-progress-fixture.ts), so these
// assertions pin fixture values, never real grades.
test.describe('Degree (/degree)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/degree');
  });

  test('leads with the one-sentence status and next steps', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Degree progress', level: 1 })).toBeVisible();
    await expect(
      page.getByText('Year 1 of 2 · 9 of 19 subjects passed · 2 finals to take')
    ).toBeVisible();
    await expect(page.getByText('Average 7.9/10')).toBeVisible();
    // Live-on-render: the dev stub answers like the UBP Worker → status flips to "Live".
    await expect(page.getByRole('status')).toHaveText(/^Live from UBP · checked /);
  });

  test('lists the current term activities', async ({ page }) => {
    const activities = page.getByRole('region', { name: 'Academic activities' });
    await expect(activities.getByText(/Term 2 · 2026/)).toBeVisible();
    await expect(activities.getByRole('listitem')).toHaveCount(6);
    await expect(activities.locator('.academic-activities__result--pendingReview')).toContainText(
      'Awaiting grading'
    );
    // Full subject names, most urgent first (§16 A1/A3).
    await expect(activities.getByRole('listitem').first()).toContainText(
      'Procesamiento de Lenguaje Natural (NLP)'
    );
  });

  test('keeps what the visitor expanded when the live data arrives', async ({ page }) => {
    // Regression: swapping a Suspense fallback for the live tree remounted it and reset
    // every <details>. Open Year 2 while "Syncing…" is still shown, then wait for "Live".
    await page.goto('/degree');
    await page.getByText('Year 2', { exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(/^Live from UBP/);
    await expect(page.locator('#subject-gpa')).toBeVisible();
  });

  test('expand all / collapse all controls the whole plan', async ({ page }) => {
    // "Live" only renders after hydration + the client live read → React handlers are attached.
    await expect(page.getByRole('status')).toHaveText(/^Live from UBP/);
    const gpa = page.locator('#subject-gpa');
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(gpa).toBeVisible();
    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(gpa).toBeHidden();
  });

  test('"Next up" links reveal the subject even inside a collapsed semester', async ({ page }) => {
    const pln = page.locator('#subject-pln');
    await expect(pln).toBeVisible();
    await page.locator('.degree-tree__semester summary').nth(1).click();
    await expect(pln).toBeHidden();

    await page
      .getByRole('region', { name: /Year 1 of 2/ })
      .getByRole('link', { name: /Procesamiento de Lenguaje Natural.* PLN/ })
      .click();
    await expect(page).toHaveURL(/#subject-pln$/);
    await expect(pln).toBeVisible();
  });

  test('blocked year is collapsed with its unlock hint and expands on click', async ({ page }) => {
    const gpa = page.locator('#subject-gpa');
    await expect(gpa).toBeHidden();
    await expect(page.getByText('Unlocks after Year 1')).toBeVisible();
    await page.getByText('Year 2', { exact: true }).click();
    await expect(gpa).toBeVisible();
  });

  test('cross-links with the degree detail page and the nav', async ({ page }) => {
    await page.getByRole('link', { name: /About the degree/ }).click();
    await expect(page).toHaveURL(/\/education\/degree$/);
    await page.getByRole('link', { name: /Live progress/ }).click();
    await expect(page).toHaveURL(/\/degree$/);
    await expect(page.getByRole('link', { name: 'Degree', exact: true })).toHaveAttribute(
      'href',
      '/degree'
    );
  });

  test('live data comes from /degree/live, which is private + noindex', async ({ request }) => {
    const res = await request.get('/degree/live');
    expect(res.ok()).toBe(true);
    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect(res.headers()['x-robots-tag']).toBe('noindex');
    const body = await res.json();
    expect(body).toMatchObject({ sync: 'live' });
    expect(body.progress.summary.total).toBe(19);
  });

  test('renders in Spanish', async ({ page }) => {
    await page.goto('/degree?lang=es');
    await expect(page.getByRole('heading', { name: 'Progreso de la carrera' })).toBeVisible();
    await expect(page.getByText(/Año 1 de 2 · 9 de 19 materias aprobadas/)).toBeVisible();
  });
});
