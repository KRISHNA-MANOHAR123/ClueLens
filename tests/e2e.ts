import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { chromium, type Page } from 'playwright-core';
import { createApp } from '../server/app.ts';

function findBrowserExecutable(): string | undefined {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  // Scan /ms-playwright dynamically for any installed chromium/headless-shell binary
  try {
    const root = '/ms-playwright';
    if (fs.existsSync(root)) {
      for (const entry of fs.readdirSync(root)) {
        const sub = path.join(root, entry);
        for (const inner of [
          'chrome-headless-shell-linux64/chrome-headless-shell',
          'chrome-linux/chrome',
          'chrome-linux64/chrome',
        ]) {
          const full = path.join(sub, inner);
          if (fs.existsSync(full)) return full;
        }
      }
    }
  } catch {
    // Fall back to playwright-core default discovery
  }
  return undefined;
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${label}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth})`,
  );
}

async function run() {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('dist/index.html not found. Run "npm run build" before "npm run e2e".');
  }

  const app = createApp({
    isDev: false,
    resultsFilePath: path.resolve(process.cwd(), 'results.json'),
  });
  app.use(express.static(distDir, { index: false }));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const pageErrors: string[] = [];
  const captureScreenshots = process.env.CAPTURE_SCREENSHOTS === '1';

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Landing page loads cleanly at 1280px with zero horizontal overflow
    console.log('1. Checking landing page (/) at 1280px...');
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    const openChatBtn = page
      .locator('.top-chat-icon-btn, a[href="/chat"].field-btn.primary')
      .first();
    await openChatBtn.waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(400);
    await assertNoHorizontalOverflow(page, 'Landing 1280px');

    if (captureScreenshots) {
      await page.waitForTimeout(1200);
      await fsp.mkdir(path.resolve(process.cwd(), 'docs'), { recursive: true });
      await page.screenshot({
        path: path.resolve(process.cwd(), 'docs/landing-screenshot.png'),
        fullPage: false,
      });
    }

    // 2. Check landing at 360px mobile width for zero horizontal scroll
    console.log('2. Checking landing page (/) at 360px...');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page, 'Landing 360px');

    // Return to desktop viewport and click top-bar "Chat" -> /chat
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    console.log('3. Clicking "Chat" to navigate to /chat...');
    await openChatBtn.click({ force: true });
    await page.waitForURL('**/chat', { timeout: 10000 });
    await page.waitForSelector('h1', { timeout: 10000 });
    await assertNoHorizontalOverflow(page, 'Chat 1280px');

    // 4. Switch to Sample Mode and verify prominent SAMPLE DATA banner
    console.log('4. Switching to Sample Mode & running Example 1...');
    await page.getByRole('button', { name: 'Sample mode' }).last().click();
    await page.waitForSelector('text=SAMPLE DATA', { timeout: 5000 });

    // Run Example 1 ("Age ratio in 12 years")
    await page.getByRole('button', { name: /Age ratio in 12 years/i }).click();
    await page.waitForSelector('text=1. Enter your own guess before revealing', {
      timeout: 5000,
    });

    // 5. Lock a guess
    console.log('5. Locking a guess...');
    const guessInput = page.locator('input[placeholder*="Type your guess"]').first();
    await guessInput.fill('36 years');
    await page.getByRole('button', { name: /Lock guess & reveal FACTS/i }).click();
    await page.waitForSelector('text=01. FACTS', { timeout: 5000 });

    // 6. Reveal all
    console.log('6. Clicking "Reveal all"...');
    await page.getByRole('button', { name: /Reveal all/i }).click();
    await page.waitForSelector('text=06. ANSWER', { timeout: 5000 });

    if (captureScreenshots) {
      await page.screenshot({
        path: path.resolve(process.cwd(), 'docs/chat-screenshot.png'),
        fullPage: false,
      });
    }

    // 7. Run a clue test
    console.log('7. Running a clue test...');
    await page.getByRole('button', { name: /^Test the clues$/i }).click();
    const firstClueCheckbox = page.getByLabel('Include clue 1');
    await firstClueCheckbox.uncheck();
    await page.getByRole('button', { name: /Rerun sample clue test/i }).click();
    await page.waitForSelector('text=Old vs new answer comparison', { timeout: 5000 });

    // 8. Flag an item & export CSV
    console.log('8. Flagging an item and exporting CSV...');
    await page.getByRole('button', { name: /^Looks wrong$/i }).first().click();
    const noteInput = page
      .locator('input[placeholder*="Arithmetic slip"]')
      .first();
    await noteInput.fill('Base model mis-set the 12 year equation');
    await page.getByRole('button', { name: /Save to flagged list/i }).click();

    await page.getByRole('button', { name: /Flagged/i }).first().click();
    await page.waitForSelector('#flagged-drawer-title', { timeout: 5000 });

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.getByRole('button', { name: /Export CSV/i }).click(),
    ]);
    assert.match(download.suggestedFilename(), /^cluelens-flagged-.*\.csv$/);
    const csvPath = await download.path();
    assert.ok(csvPath, 'CSV download path should exist');
    const csvContent = await fsp.readFile(csvPath, 'utf-8');
    assert.ok(csvContent.includes('flagged_at,kind,mode,puzzle'), 'CSV header present');
    assert.ok(csvContent.includes('Alice is 3 times as old as Ben'), 'Flagged puzzle in CSV');

    await page.getByRole('button', { name: /Close flagged drawer/i }).click();

    // 9. Check /chat horizontal overflow at 360px wide with active thread
    console.log('9. Checking /chat (active thread) at 360px...');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page, 'Chat 360px');

    // 10. Check /demo, /progress, and 404 route
    console.log('10. Checking /demo, /progress, and 404...');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/demo`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=60-second guided tour', { timeout: 5000 });
    await page.waitForSelector('text=SAMPLE DATA', { timeout: 5000 });

    await page.goto(`${baseUrl}/progress`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Your Study Progress', { timeout: 5000 });

    await page.goto(`${baseUrl}/this-route-does-not-exist`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=Page not found', { timeout: 5000 });

    assert.equal(
      pageErrors.length,
      0,
      `Uncaught page errors occurred: ${pageErrors.join(' | ')}`,
    );

    console.log('\nPASS: All ClueLens Playwright E2E smoke tests succeeded.');
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
