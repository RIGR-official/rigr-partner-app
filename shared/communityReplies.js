export function buildReplyTree(messages, sort) {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const children = new Map();
  for (const message of messages) {
    const key = message.parent_id && byId.has(message.parent_id) ? message.parent_id : 'root';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(message);
  }
  const oldestFirst = (a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''));
  const rootOrder = sort === 'helpful'
    ? (a, b) => ((b.helpful_count || 0) - (a.helpful_count || 0)) || oldestFirst(a, b)
    : (a, b) => oldestFirst(b, a);
  children.get('root')?.sort(rootOrder);
  for (const [key, rows] of children) {
    if (key !== 'root') rows.sort(sort === 'helpful' ? oldestFirst : (a, b) => oldestFirst(b, a));
  }
  return children;
}

export async function loadReplyParents(messages, fetchByIds) {
  const seen = new Set(messages.map((message) => message.id));
  const parents = [];
  let layer = messages;
  // The server permits up to three nested reply levels.
  for (let depth = 0; depth < 3; depth++) {
    const ids = [...new Set(layer.map((message) => message.parent_id).filter((id) => id && !seen.has(id)))];
    if (!ids.length) break;
    ids.forEach((id) => seen.add(id));
    layer = await fetchByIds(ids);
    parents.push(...layer);
  }
  return parents;
}
