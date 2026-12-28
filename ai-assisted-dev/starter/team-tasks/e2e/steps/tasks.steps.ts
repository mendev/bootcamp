import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { Given, When, Then } = createBdd();

// Titles get a unique suffix so parallel runs against the shared in-memory API do not collide.
const suffix = `#${Date.now().toString(36)}`;
const unique = (title: string) => `${title} ${suffix}`;

Given('I open the task board', async ({ page }) => {
  await page.goto('/');
});

When('I add a task {string} assigned to {string}', async ({ page }, title: string, assignee: string) => {
  await page.getByLabel('Title').fill(unique(title));
  await page.getByLabel('Assignee').fill(assignee);
  await page.getByRole('button', { name: 'Add task' }).click();
});

Then(
  'I see the task {string} with status {string} assigned to {string}',
  async ({ page }, title: string, status: string, assignee: string) => {
    const item = page.getByRole('listitem').filter({ hasText: unique(title) });
    await expect(item).toBeVisible();
    await expect(item).toContainText(`${status} · ${assignee}`);
  },
);
