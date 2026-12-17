import { isOpenAt, nextOpening, nairobiParts } from '../domain/hours.js';

export async function loadStore(db) {
  const [settings, hours] = await Promise.all([
    db.storeSettings.findUnique({ where: { id: 1 } }),
    db.storeHours.findMany({ orderBy: { weekday: 'asc' } })
  ]);
  if (!settings) throw new Error('Store settings missing: run the seed.');
  return { settings, hours };
}

export function licenceState(settings, now = new Date()) {
  if (!settings.licenceNo || !settings.licenceExpiry) return { valid: false, daysLeft: null };
  const n = nairobiParts(now);
  const today = Date.UTC(n.year, n.month - 1, n.day);
  const exp = settings.licenceExpiry.getTime(); // date column, UTC midnight
  const daysLeft = Math.round((exp - today) / 86400000);
  return { valid: daysLeft >= 0, daysLeft }; // valid through the expiry day itself
}

// Every reason the store can't take an order right now. Empty list = open for orders.
export function orderingBlocks({ settings, hours }, now = new Date()) {
  const blocks = [];
  if (settings.salesMode !== 'DELIVERY') blocks.push({ code: 'SHOWCASE_MODE', message: 'Ordering is paused. You can still browse.' });
  if (!licenceState(settings, now).valid) blocks.push({ code: 'LICENCE_INVALID', message: 'Ordering is paused for now.' });
  if (!isOpenAt(hours, now)) {
    const nx = nextOpening(hours, now);
    const day = nx ? (nx.inDays === 0 ? 'today' : nx.inDays === 1 ? 'tomorrow' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][nx.weekday]) : null;
    blocks.push({ code: 'STORE_CLOSED', message: nx ? `We're closed. We open ${day} at ${nx.opensAt}.` : "We're closed.", nextOpening: nx });
  }
  return blocks;
}
