import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
    import { createRoot } from 'react-dom/client';
    import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
    import { AuthContext } from './src/lib/authContext.js';
    import { db } from './src/lib/db.js';
    import Parking from './src/pages/Parking.jsx';

    const locations = [
      { id: 'north-yard', name: 'RIGR Yard', address: 'Delhi', max_days: 7, active: true },
      { id: 'west-yard', name: 'RIGR Yard', address: 'Mumbai', map_url: 'https://maps.example.com/mumbai-yard', max_days: 2, active: true },
      { id: 'inactive-yard', name: 'Closed Yard', address: 'Pune', active: false },
    ];
    window.requests = [];
    db.subscribe = () => () => {};
    db.callFn = async () => ({});
    db.from = table => ({
      select: async opts => table === 'parking_locations' ? locations.filter(location => opts.eq?.active == null || location.active === opts.eq.active)
        : table === 'equipment' ? [{ id: 'machine', make_model: 'JCB', type: 'Excavator', status: 'live' }]
        : table === 'parking_requests' ? window.requests.filter(request => request.location_id).map(request => ({
          ...request, id: 'booking', status: 'declined', admin_note: 'The yard is full on these dates.', created_at: '2026-12-28T10:00:00Z',
          parking_location: opts.columns.includes('name,map_url') ? locations.find(location => location.id === request.location_id) : null,
        })) : [],
      insert: async data => { window.requests.push(data); return [{ id: 'booking' }]; },
    });
    createRoot(document.getElementById('root')).render(
      <AuthContext.Provider value={{ profile: { id: 'owner', role: 'vendor' } }}>
        <MemoryRouter initialEntries={['/app/parking']}><Routes>
          <Route path="/app/parking" element={<><Parking /><Link to="/app/parking?notification=note-1&notification_ref=booking&notification_kind=request_parking_received">Open parking notification</Link></>} />
          <Route path="/app/parking/requests" element={<Parking requestsOnly />} />
          <Route path="/app/equipment/new" element={<h1>Add machine</h1>} />
        </Routes></MemoryRouter>
      </AuthContext.Provider>
    );
  ` },
  bundle: true, write: false, jsx: 'automatic', format: 'iife',
  logOverride: { 'duplicate-object-key': 'silent' },
  define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'fixture' }), 'process.env.NODE_ENV': '"production"' },
});

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>', contentType: 'text/html' })
    : route.abort());
  await page.goto('https://parking.fixture.invalid/');
  await page.addStyleTag({ content: readFileSync('src/styles.css', 'utf8') });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const mapUrl = 'https://maps.example.com/mumbai-yard';
  const yardLink = page.getByRole('link', { name: 'Open in Maps' });
  await yardLink.waitFor();
  assert.equal(await yardLink.getAttribute('href'), mapUrl);
  assert.equal(await yardLink.getAttribute('target'), '_blank');
  await page.getByRole('button', { name: /Book Free Parking/ }).click();
  const booking = page.getByRole('dialog', { name: /Book Parking/ });
  const confirm = page.getByRole('button', { name: 'Confirm Free Parking Request' });
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await page.locator('#pst, #ppc').count(), 0);
  const trigger = page.getByRole('button', { name: 'Parking location' });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Select location' });
  assert.equal(await picker.getByRole('option').count(), 2);
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  assert.equal(await confirm.isVisible(), true);
  await trigger.click();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 300 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => document.querySelector('dialog[open]').getBoundingClientRect().bottom <= 300);
  await picker.getByRole('searchbox').fill('Mumbai');
  await picker.getByRole('option', { name: 'RIGR Yard · Mumbai', exact: true }).click();
  await page.evaluate(() => { delete visualViewport.height; });
  assert.equal(await booking.getByRole('link', { name: 'Open in Maps' }).getAttribute('href'), mapUrl);
  const dateButton = booking.getByRole('button', { name: 'Parking dates' });
  await dateButton.click();
  const dateDialog = page.getByRole('dialog', { name: 'Parking dates' });
  const calendar = dateDialog.getByRole('group', { name: 'Parking dates' });
  assert.equal(await dateDialog.getByRole('button', { name: /^Start date/ }).getAttribute('aria-pressed'), 'true');
  await calendar.getByRole('button', { pressed: true }).click();
  assert.equal(await dateDialog.getByRole('button', { name: /^End date/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(await dateDialog.getByRole('button', { name: 'Apply dates' }).isDisabled(), true);
  const nextDay = calendar.locator('button[aria-pressed="true"] + button');
  if (await nextDay.count()) await nextDay.click();
  else {
    await dateDialog.getByRole('button', { name: 'Next month' }).click();
    await calendar.getByRole('button').first().click();
  }
  assert.match(await dateDialog.getByRole('status').innerText(), /Total parking days\s+2/);
  await dateDialog.getByRole('button', { name: 'Apply dates' }).click();
  assert.match(await dateButton.innerText(), /[–-]/);
  await confirm.click();
  await page.getByText(/Free parking request sent/).waitFor();
  assert.equal(await booking.getByRole('link', { name: 'Open in Maps' }).getAttribute('href'), mapUrl);
  const requests = await page.evaluate(() => window.requests);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].location_id, 'west-yard');
  assert.equal(requests[0].equipment_id, 'machine');
  assert.equal((new Date(requests[0].to_date) - new Date(requests[0].from_date)) / 86400000, 1);
  assert.equal('state' in requests[0] || 'pincode' in requests[0], false);
  console.log('Parking booking uses a listed yard selected by address, with no manual location fields.');

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('link', { name: 'Open parking notification' }).click();
  const declinedBooking = page.locator('[data-notification-ref="booking"].notification-highlight');
  await declinedBooking.getByText('Reason for decline', { exact: true }).waitFor();
  assert.equal(await declinedBooking.locator('.parking-decline-note p').innerText(), 'The yard is full on these dates.');
  const historyLink = page.getByRole('link', { name: 'Open in Maps' });
  await historyLink.waitFor();
  assert.equal(await historyLink.getAttribute('href'), mapUrl);
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('button', { name: /Request Operator/ }).click();
  const operatorSheet = page.getByRole('dialog', { name: 'Request an Operator' });
  assert.equal(await operatorSheet.getByLabel('Operator count').count(), 0);
  const duration = operatorSheet.getByLabel('Duration');
  assert.deepEqual(await duration.getByRole('option').allTextContents(), ['1 to 3 months', 'More than 3 months']);
  assert.equal(await duration.inputValue(), '1 to 3 months');
  await operatorSheet.getByLabel('Machine', { exact: true }).selectOption('machine');
  await duration.selectOption('More than 3 months');
  await operatorSheet.getByRole('button', { name: 'Submit Operator Request' }).click();
  await operatorSheet.getByText(/Request received/).waitFor();
  const operatorRequest = await page.evaluate(() => window.requests[1]);
  assert.equal(operatorRequest.duration, 'More than 3 months');
  assert.equal(operatorRequest.operator_count, 1);
  console.log('Operator request offers two durations and defaults to one operator.');

  await operatorSheet.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: /Expert Service/ }).click();
  const expertSheet = page.getByRole('dialog', { name: 'Request Expert Service' });
  const equipmentDropdown = expertSheet.getByRole('button', { name: 'Equipment', exact: true });
  assert.equal(await expertSheet.getByRole('button', { name: 'Add machine', exact: true }).count(), 0);
  await equipmentDropdown.click();
  const machinesPicker = page.getByRole('dialog', { name: 'Select machine' });
  await machinesPicker.getByRole('option', { name: 'JCB (Excavator)' }).waitFor();
  assert.equal(await machinesPicker.getByText('Other Machine', { exact: true }).count(), 0);
  const addMachine = machinesPicker.getByRole('button', { name: '+ Add machine', exact: true });
  assert.equal(await addMachine.evaluate(button => getComputedStyle(button).color), 'rgb(140, 61, 8)');
  await addMachine.click();
  await page.getByRole('heading', { name: 'Add machine', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.requests.length), 2);
  console.log('Expert Service opens Add Machine from the equipment field.');
} finally {
  await browser.close();
}
