// Two lifecycles: staff see OrderStatus; customers see one of these simple labels.
export function customerStatus(order) {
  const pickup = order.fulfilment === 'PICKUP';
  switch (order.status) {
    case 'NEW': return 'PLACED';
    case 'PAYMENT_REJECTED': return 'PAYMENT_PROBLEM';
    case 'PAID': return 'PAYMENT_CONFIRMED';
    case 'PACKING':
    case 'RIDER_ASSIGNED': return 'PREPARING';
    case 'READY_FOR_PICKUP': return 'READY_FOR_PICKUP';
    case 'ON_THE_WAY': return 'ON_THE_WAY';
    case 'DELIVERED': return pickup ? 'COLLECTED' : 'DELIVERED';
    case 'REFUSED': return 'NOT_DELIVERED';
    case 'CANCELLED': return 'CANCELLED';
    default: return 'PLACED';
  }
}

// Allowed staff moves. Payment match/reject and handover have their own endpoints
// because they carry extra rules (stock, ID-check logging).
export const STAFF_MOVES = {
  PAID: ['PACKING', 'CANCELLED'],
  PACKING: ['RIDER_ASSIGNED', 'READY_FOR_PICKUP', 'CANCELLED'],
  RIDER_ASSIGNED: ['ON_THE_WAY', 'CANCELLED'],
  PAYMENT_REJECTED: ['CANCELLED'],
  NEW: ['CANCELLED']
};

export function canMove(order, to) {
  if (!(STAFF_MOVES[order.status] || []).includes(to)) return false;
  if (to === 'READY_FOR_PICKUP' && order.fulfilment !== 'PICKUP') return false;
  if ((to === 'RIDER_ASSIGNED' || to === 'ON_THE_WAY') && order.fulfilment !== 'DELIVERY') return false;
  return true;
}
