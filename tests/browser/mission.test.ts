import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
test('mission summary shows Treasurer YTD/coverage, prints, links to the Financial Report page, preserves period, and marks partial data', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${process.env.REPORT_TEST_ORIGIN || 'http://127.0.0.1:3000'}/tests/fixtures/mission.html`);
    await page.getByRole('heading', { name: 'Church reporting coverage' }).waitFor();
    assert.ok(await page.getByText('1 / 2 churches · 50% visible').isVisible());
    await page.getByRole('button', { name: 'Preview / Print Reporting', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.report-preview iframe')?.getAttribute('src')?.startsWith('blob:'));
    const pdfEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    assert.ok((await pdfEvent).suggestedFilename().endsWith('.pdf')); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open Financial Report for November 2026', exact: true }).click();
    assert.ok((await page.getByLabel('Navigation context').textContent())?.includes('"month":11'));
    await page.getByRole('button', { name: 'Toggle Partial Access' }).click();
    assert.ok(await page.getByText('Full coverage cannot be confirmed.', { exact: false }).isVisible());
    await page.screenshot({ path: '/private/tmp/pastorpro-mission-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: '/private/tmp/pastorpro-mission-mobile.png' });
    await page.getByRole('button', { name: 'Open Financial Report for November 2026', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: '/private/tmp/pastorpro-mission-mobile-financial-report-link.png' });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('Union MAUM can print mission summaries without submission or edit controls', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`${process.env.REPORT_TEST_ORIGIN || 'http://127.0.0.1:3000'}/tests/fixtures/mission.html?role=union`);
    await page.getByRole('button', { name: 'Preview / Print Reporting', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add / View / Edit Church Financial Report', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: /My Borang B/ }).count(), 0);
    await page.getByRole('button', { name: 'Preview / Print Reporting', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.report-preview iframe')?.getAttribute('src')?.startsWith('blob:'));
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    const pdf = await downloaded;
    assert.ok(pdf.suggestedFilename().endsWith('.pdf'));
    const stream = await pdf.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    const contents = Buffer.concat(chunks).toString('latin1');
    assert.ok(contents.includes('My Ministry Reporting'));
    assert.ok(contents.includes('Sample Mission'));
    assert.ok(contents.includes('Treasurer totals'));
    assert.ok(contents.includes('100.00'));
  } finally { await browser.close(); }
});
