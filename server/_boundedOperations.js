// Complete each independent batch before advancing a dependent destructive phase.
export async function boundedOperations(items, operation, concurrency = 4) {
  for (let start = 0; start < items.length; start += concurrency) {
    const results = await Promise.allSettled(items.slice(start,start+concurrency).map(operation));
    const failed = results.find(result=>result.status==='rejected');
    if (failed) throw failed.reason;
  }
}
