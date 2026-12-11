import { db } from './db.js';

export function sendRequestReceipt(type, event, refId) {
  if (refId) {
    // The request is already saved. A notification issue should not invite a duplicate submission.
    void db.callFn('notify', { receipt: { type, event }, refId }).catch(() => {});
  }
}
