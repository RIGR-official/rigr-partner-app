import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReplyTree, loadReplyParents } from '../shared/communityReplies.js';

for (const room of ['Technical', 'Delhi/NCR', 'Gyan Center']) {
  test(`${room}: a refreshed reply stays under its exact saved parent`, async () => {
    const root = { id: 'root-message', parent_id: null };
    const parent = { id: 'parent-message', parent_id: root.id };
    const reply = { id: 'reply-message', parent_id: parent.id };
    const firstPage = JSON.parse(JSON.stringify([reply]));
    const olderRows = [root, parent];
    const requests = [];
    const restored = await loadReplyParents(firstPage, async (ids) => {
      requests.push(ids);
      return olderRows.filter((row) => ids.includes(row.id));
    });
    const tree = buildReplyTree([...firstPage, ...restored], 'helpful');
    assert.deepEqual(requests, [[parent.id], [root.id]]);
    assert.deepEqual(tree.get('root'), [root]);
    assert.deepEqual(tree.get(root.id), [parent]);
    assert.deepEqual(tree.get(parent.id), [reply]);
  });
}

test('a parent that cannot be read does not trigger repeated fetches', async () => {
  const replies = [{ id: 'one', parent_id: 'hidden' }, { id: 'two', parent_id: 'hidden' }];
  const requests = [];
  const parents = await loadReplyParents(replies, async (ids) => { requests.push(ids); return []; });
  assert.deepEqual(requests, [['hidden']]);
  assert.deepEqual(parents, []);
});

test('newest chat messages are ordered before older messages', () => {
  const tree = buildReplyTree([
    { id: 'old', parent_id: null, created_at: '2026-01-01T10:00:00.000Z' },
    { id: 'new', parent_id: null, created_at: '2026-01-01T12:00:00.000Z' },
    { id: 'old-reply', parent_id: 'new', created_at: '2026-01-01T12:01:00.000Z' },
    { id: 'new-reply', parent_id: 'new', created_at: '2026-01-01T12:02:00.000Z' },
  ], 'new');
  assert.deepEqual(tree.get('root').map((row) => row.id), ['new', 'old']);
  assert.deepEqual(tree.get('new').map((row) => row.id), ['new-reply', 'old-reply']);
});
