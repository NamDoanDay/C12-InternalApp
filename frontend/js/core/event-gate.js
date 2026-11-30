'use strict';

window.C12EventGate = (limit = 512) => {
  const seen = new Map();
  return eventId => {
    if (!eventId) return true;
    if (seen.has(eventId)) {
      seen.delete(eventId);
      seen.set(eventId, true);
      return false;
    }
    seen.set(eventId, true);
    if (seen.size > limit) seen.delete(seen.keys().next().value);
    return true;
  };
};

window.C12RealtimeRefreshHandler = refresh => async (...args) => {
  if (document.querySelector('#overlay')?.childElementCount > 0) {
    window.c12PendingRealtimeRefresh = true;
    return false;
  }
  await refresh(...args);
  return true;
};

window.C12FlushPendingRealtimeRefresh = refresh => {
  if (!window.c12PendingRealtimeRefresh) return false;
  window.c12PendingRealtimeRefresh = false;
  Promise.resolve().then(refresh);
  return true;
};
