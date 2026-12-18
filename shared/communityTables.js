export const MACHINE_CHANNELS = ['Exclavator', 'Jcb', 'Hdd'];

// Dedicated room tables created by the per-community schema block.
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

export function getHelpfulMarksTable(messageTable) {
  return messageTable === 'messages' ? 'helpful_marks' : messageTable.replace(/_messages$/, '_helpful_marks');
}
