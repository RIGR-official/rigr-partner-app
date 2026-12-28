export function sortEquipment(machines, sort) {
  if (sort === 'latest') return machines;
  return [...machines].sort((a, b) => {
    if (sort === 'oldest') {
      const dateA = Date.parse(a.created_at);
      const dateB = Date.parse(b.created_at);
      const hasA = Number.isFinite(dateA);
      const hasB = Number.isFinite(dateB);
      if (hasA !== hasB) return hasA ? -1 : 1;
      return hasA ? dateA - dateB : 0;
    }
    if (sort === 'location') {
      const cityA = (a.city || '').trim();
      const cityB = (b.city || '').trim();
      if (!cityA || !cityB) return Number(!cityA) - Number(!cityB);
      return cityA.localeCompare(cityB, 'en-IN', { sensitivity: 'base' });
    }
    if (sort === 'alphabetical') {
      return String(a.make_model || a.type || '').localeCompare(String(b.make_model || b.type || ''), 'en', { sensitivity: 'base', numeric: true });
    }
    const priceA = Number(a.monthly_rate);
    const priceB = Number(b.monthly_rate);
    const hasA = Number.isFinite(priceA) && priceA > 0;
    const hasB = Number.isFinite(priceB) && priceB > 0;
    // Machines without a quoted rate follow priced machines in both directions.
    if (hasA !== hasB) return hasA ? -1 : 1;
    if (!hasA) return 0;
    return sort === 'price-high' ? priceB - priceA : priceA - priceB;
  });
}
