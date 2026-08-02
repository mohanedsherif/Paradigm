import { expect, test } from '@playwright/test';

test('production server is healthy and database-ready', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBeTruthy();
  await expect(health.json()).resolves.toMatchObject({ status: 'ok' });

  const readiness = await request.get('/api/ready');
  expect(readiness.ok()).toBeTruthy();
  await expect(readiness.json()).resolves.toMatchObject({
    status: 'ready',
    database: 'connected'
  });
});

test('built application serves the English sign-in experience', async ({ page }) => {
  await page.goto('/login');

  await expect(page).toHaveTitle('Paradigm Workspace');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test('protected routes redirect to sign-in and Arabic renders RTL', async ({ page }) => {
  await page.goto('/studio/dashboard');
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Language').selectOption('ar');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});
