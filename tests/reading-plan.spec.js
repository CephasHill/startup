const { test, expect } = require('@playwright/test');

async function getDateDaysAgo(page, daysAgo) {
  return page.evaluate((offset) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - offset);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }, daysAgo);
}

test('90-Day Sprint assigns the New Testament chapters from its saved start date', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));
  await page.route('**/data/bible/*_bsb.json', async (route) => {
    const book = new URL(route.request().url()).pathname.split('/').pop().split('_')[0];
    const chapterNumbers = book === 'matthew' ? [27, 28] : [1];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(chapterNumbers.map((chapter) => ({
        book,
        chapter,
        content: [],
      }))),
    });
  });

  await page.goto('/');
  await page.getByLabel('Current reading plan').selectOption('90-Day Sprint');

  const startDate = page.getByLabel('90-Day Sprint start date');
  const assignedReadings = page.locator(
    'section[aria-labelledby="assigned-heading"] .list-group-item'
  );

  await expect(startDate).toBeVisible();
  await expect(assignedReadings).toHaveCount(3);
  await expect(page.getByText('Matthew 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Matthew 2', { exact: true })).toBeVisible();
  await expect(page.getByText('Matthew 3', { exact: true })).toBeVisible();

  await startDate.fill(await getDateDaysAgo(page, 8));
  await expect(page.getByText(/Day 9 of 90/)).toBeVisible();
  await expect(assignedReadings).toHaveCount(2);
  await expect(page.getByText('Matthew 25', { exact: true })).toBeVisible();
  await expect(page.getByText('Matthew 26', { exact: true })).toBeVisible();

  await startDate.fill(await getDateDaysAgo(page, 9));
  await expect(page.getByText(/Day 10 of 90/)).toBeVisible();
  await expect(assignedReadings).toHaveCount(3);
  await expect(page.getByText('Matthew 27', { exact: true })).toBeVisible();
  await expect(page.getByText('Matthew 28', { exact: true })).toBeVisible();
  await expect(page.getByText('Mark 1', { exact: true })).toBeVisible();

  await assignedReadings.getByRole('link', { name: 'Read' }).first().click();
  await expect(page.getByText('Reading 1 of 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chapter 27' })).toBeVisible();
  await page.getByRole('link', { name: /Next/ }).click();
  await expect(page.getByText('Reading 2 of 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chapter 28' })).toBeVisible();
  await page.getByRole('link', { name: /Next/ }).click();
  await expect(page.getByText('Reading 3 of 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chapter 1' })).toBeVisible();
  await page.goto('/');

  await startDate.fill(await getDateDaysAgo(page, 89));
  await expect(page.getByText(/Day 90 of 90/)).toBeVisible();
  await expect(assignedReadings).toHaveCount(2);
  await expect(page.getByText('Revelation 21', { exact: true })).toBeVisible();
  await expect(page.getByText('Revelation 22', { exact: true })).toBeVisible();

  await startDate.fill(await getDateDaysAgo(page, 90));
  await expect(page.getByText('The 90-day sprint is complete.', { exact: false })).toBeVisible();
  await expect(assignedReadings).toHaveCount(0);
  const savedStartDate = await startDate.inputValue();
  await page.reload();
  await expect(page.getByLabel('Current reading plan')).toHaveValue('90-Day Sprint');
  await expect(page.getByLabel('90-Day Sprint start date')).toHaveValue(savedStartDate);
});
