import { expect, test } from '@playwright/test';

test('a new task appears in the list', async ({ page }) => {
  const title = `Prepare demo ${Date.now()}`;
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Assignee').fill('dana');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('list', { name: 'Tasks' }).getByText(title)).toBeVisible();
});
