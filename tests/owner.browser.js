// Run with npm run test:owner-ui. This build always uses the in-browser demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

test('partner site and owner workflows', async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), 'rigr-owner-ui-'));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const config = {
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    },
    build: { outDir },
  };
  await build(config);
  const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  const baseURL = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: process.env.RIGR_BROWSER || 'msedge' })
    .catch(async error => { await server.close(); throw error; });
  try {
    const page = await browser.newPage({ baseURL, serviceWorkers: 'block', reducedMotion: 'reduce' });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(baseURL) ? route.continue() : route.abort());
    const fit = async (width) => {
      await page.setViewportSize({ width, height: 810 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, page.url());
    };
    await t.test('responsive landing, keyboard menu, bilingual checklist and registration', async () => {
      await page.goto('/');
      await page.locator('.site-hero').waitFor();
      for (const width of [1440, 900, 768, 320, 390]) await fit(width);
      await page.click('.site-menu');
      await page.keyboard.press('Escape');
      assert.equal(await page.getAttribute('.site-menu', 'aria-expanded'), 'false');
      await page.click('.benefit-controls button:last-child');
      await page.waitForFunction(() => document.querySelector('.benefit-rail').scrollLeft > 0);
      await page.click('.language-toggle');
      await page.getByText('पार्टनर बनें').waitFor();
      await fit(360);
      await page.click('.language-toggle');
      await page.click('.join-choice button:last-child');
      await page.getByText('Business address proof', { exact: true }).waitFor();
      await page.click('.join-choice button:first-child');
      await page.getByText('GST registration certificate', { exact: true }).waitFor();
      await page.click('.join-checklist a');
      await page.locator('#register-mobile').waitFor();
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      await fit(320);
      await page.fill('#register-business-name', 'Demo Works');
      await page.fill('#register-mobile', '9876543298');
      await page.click('.register-send-otp');
      await page.fill('#register-otp', '123456');
      await page.click('.registration-otp-row button');
      await page.click('.registration-consent');
      await page.click('form button[type=submit]');
      await page.locator('.gst-switch').waitFor();
      await fit(360);
      const required = () => page.locator('.reg-doc-card:has(.required-mark) strong').allTextContents();
      assert.match((await required()).join(' '), /address proof/i);
      await page.click('.gst-switch');
      assert.match((await required()).join(' '), /GST registration certificate/);
      assert.doesNotMatch((await required()).join(' '), /address proof/i);
      await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
    });

    await t.test('OTP sign-in, machine filters and keyboard focus', async () => {
      await page.goto('/login');
      await page.fill('#vendor-mobile', '9876543210');
      await page.click('form .primary');
      await page.fill('#vendor-otp', '123456');
      await page.locator('.eq-thumb').waitFor();
      await fit(1280);
      await fit(360);
      await page.click('.fleet-search button');
      await page.selectOption('#fleet-status', 'draft');
      await page.getByText('No machines match these filters.').waitFor();
      await page.getByText('Clear filters').click();
      await page.fill('.fleet-search input', '320D3');
      await page.click('.eq-thumb');
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => document.activeElement.matches('.eq-thumb')), true);
      await page.click('.language-toggle');
      await page.locator('html[lang="hi"]').waitFor();
      await fit(320);
      await page.click('.language-toggle');
      await page.locator('html[lang="en"]').waitFor();
    });

    await t.test('community library, payment filters, booking and profile', async () => {
      await page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('rigr_demo_v2'));
        data.orders = ['paid', 'pending'].map(payment_status => ({
          id: payment_status, owner_id: 'u_owner', payment_status, order_no: payment_status,
          equipment_id: 'eq_demo_live', order_status: 'confirmed', amount: 165000,
        }));
        localStorage.setItem('rigr_demo_v2', JSON.stringify(data));
      });
      await page.click('a[href="/app/community"]');
      await page.click('a[href="/app/community/fixes"]');
      await page.getByRole('searchbox').waitFor();
      await page.click('a[href="/app/orders"]');
      await page.click('.order-filters button:last-child');
      assert.equal(await page.locator('.owner-order').count(), 1);
      await page.locator('.order-payment .paid').waitFor();
      await page.click('a[href="/app/parking"]');
      await page.click('.benefit-yard button');
      await page.locator('#plocation').waitFor();
      await fit(360);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.click('a[href="/app/me"]');
      await page.locator('.me-account').waitFor();
      await fit(360);
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
