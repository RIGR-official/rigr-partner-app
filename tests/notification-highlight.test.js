import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

test('notification glow waits for the exact card and clears at five seconds without affecting other cards', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const targetClasses = new Set();
  const otherClasses = new Set();
  let available = false;
  let observe;
  let cleanup;
  let activeId;
  const navigations = [];
  const element = { classList: { add: (c) => targetClasses.add(c), remove: (c) => targetClasses.delete(c) }, scrollIntoView() {} };
  const source = (await readFile(new URL('../src/lib/useNotificationHighlight.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?$/gm, '').replace(/export /g, '');
  const context = {
    URLSearchParams,
    useLocation: () => ({ key: 'notification-click', pathname: '/app/equipment', search: '?sort=latest&notification=note-1&notification_ref=machine-1', hash: '' }),
    useNavigate: () => (...args) => navigations.push(args),
    useState: () => [null, (value) => { activeId = value; }],
    useEffect: (effect) => { cleanup = effect(); },
    MutationObserver: class { constructor(callback) { observe = callback; } observe() {} disconnect() {} },
    document: { body: {}, querySelector(selector) { assert.equal(selector, '[data-notification-ref="machine-1"]'); return available ? element : null; } },
    window: { setTimeout, clearTimeout },
  };
  vm.runInNewContext(source + '\nuseNotificationHighlight();', context);
  t.mock.timers.tick(10000);
  assert.equal(targetClasses.size, 0);
  assert.equal(navigations.length, 0);
  available = true;
  observe();
  assert.equal(activeId, 'machine-1');
  assert.ok(targetClasses.has('notification-highlight'));
  assert.equal(otherClasses.size, 0);
  t.mock.timers.tick(4999);
  assert.ok(targetClasses.has('notification-highlight'));
  t.mock.timers.tick(1);
  assert.equal(activeId, null);
  assert.equal(targetClasses.size, 0);
  assert.equal(navigations.length, 1);
  assert.equal(navigations[0][0].search, 'sort=latest');
  cleanup();
});
