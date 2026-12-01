// Maps each community room to its own dedicated database tables so queries, sorting,
// inserts, edits, and deletes only visit that community's tables.
export const COMMUNITY_TABLES = {
  general: {
    threads: 'community_general_threads',
    messages: 'community_general_messages',
  },
  'delhi-ncr': {
    threads: 'community_delhi_ncr_threads',
    messages: 'community_delhi_ncr_messages',
  },
  'breakdown-support': {
    threads: 'community_breakdown_support_threads',
    messages: 'community_breakdown_support_messages',
  },
  'excavator-technical': {
    threads: 'community_excavator_technical_threads',
    messages: 'community_excavator_technical_messages',
  },
};

export function getCommunityTables(roomId) {
  return COMMUNITY_TABLES[roomId] || { threads: 'threads', messages: 'messages' };
}
