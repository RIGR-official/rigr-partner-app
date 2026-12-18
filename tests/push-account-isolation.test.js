import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('phone push shows only notifications for the bound account and suppresses queued messages after logout', async () => {
  const handlers = new Map();
  const stores = new Map();
  const shown = [];
  const closed = [];
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(key, response) { store.set(key, await response.text()); },
        async match(key) { return store.has(key) ? new Response(store.get(key)) : undefined; },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const self = {
    addEventListener(type, handler) { handlers.set(type, handler); },
    registration: {
      async getNotifications() { return [{ data: { userId: 'old-account' }, close() { closed.push(true); } }]; },
      async showNotification(title, options) { shown.push({ title, ...options }); },
    },
    clients: { async claim() {} },
  };
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, Response, URL });
  const accountA = '10000000-0000-0000-0000-000000000001';
  const accountB = '10000000-0000-0000-0000-000000000002';
  const bind = async (userId) => {
    let promise;
    let ack;
    handlers.get('message')({ data: { type: 'RIGR_PUSH_ACCOUNT', userId }, ports: [{ postMessage(value) { ack = value; } }], waitUntil(value) { promise = value; } });
    await promise;
    assert.equal(ack.ok, true);
  };
  const push = async (userId) => {
    let promise;
    handlers.get('push')({ data: { json: () => ({ title: 'RIGR', body: 'Account update', userId }) }, waitUntil(value) { promise = value; } });
    await promise;
  };
  await push(accountA);
  assert.equal(shown.length, 0);
  await bind(accountA);
  await push(accountB);
  assert.equal(shown.length, 0);
  await push(accountA);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].data.userId, accountA);
  await bind(null);
  await push(accountA);
  assert.equal(shown.length, 1);
  await bind(accountB);
  await push(accountA);
  await push(accountB);
  assert.equal(shown.length, 2);
  assert.equal(closed.length, 3);
  let activate;
  handlers.get('activate')({ waitUntil(value) { activate = value; } });
  await activate;
  await push(accountB);
  assert.equal(shown.length, 3, 'worker upgrades preserve the signed-in account binding');
});
