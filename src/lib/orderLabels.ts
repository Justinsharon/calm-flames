/**
 * Phase 4K-0: one place for how an order's status and payment read in Admin and for customers,
 * and for the dashboard counts. Pure functions (no Firebase), shared by client and server.
 */
type OrderLike = { status?: string; paymentStatus?: string; paymentMethod?: string; total?: number };

/** Orders that never completed (payment not received, or creation failed). Kept in Firestore. */
export function isAbandoned(o: OrderLike): boolean {
  return o.status === 'EXPIRED' || o.status === 'FAILED';
}

const isCod = (o: OrderLike) => o.paymentMethod === 'cod';

export function codCollected(o: OrderLike): boolean {
  return isCod(o) && (o.paymentStatus === 'COD_COLLECTED' || o.status === 'DELIVERED');
}

/** Admin "Payment" column. */
export function paymentLabel(o: OrderLike): string {
  if (o.paymentStatus === 'REFUNDED' || o.paymentStatus === 'PARTIALLY_REFUNDED') return 'Refunded';
  if (isCod(o)) {
    if (o.status === 'CANCELLED') return 'COD · cancelled';
    if (isAbandoned(o)) return 'Not completed';
    return codCollected(o) ? 'COD · collected' : 'COD · due on delivery';
  }
  if (o.paymentStatus === 'PAID') return 'Paid online';
  if (o.status === 'PAYMENT_PENDING') return 'Awaiting payment';
  if (isAbandoned(o)) return 'Not completed';
  if (o.status === 'RECONCILIATION_REQUIRED') return 'Needs review';
  return 'Awaiting payment';
}

const STATUS_LABELS: Record<string, string> = {
  CREATING: 'Being placed',
  RESERVED: 'Being placed',
  PAYMENT_PENDING: 'Awaiting payment',
  PENDING: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  PROCESSING: 'Being packed',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  RETURNING: 'Returning',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
  EXPIRED: 'Not completed',
  FAILED: 'Not completed',
  RECONCILIATION_REQUIRED: 'Needs review'
};

/** Admin "Status" column. */
export function statusLabel(status: string | undefined): string {
  return STATUS_LABELS[status || ''] || status || '—';
}

/** Statuses the admin can set by hand, with their labels. */
export const ADMIN_STATUS_OPTIONS = ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const;

/** What a customer sees (account page, order lookup). */
export function customerStatusLabel(o: OrderLike): string {
  if (isCod(o) && o.status === 'CONFIRMED') return 'Confirmed · Pay on delivery';
  if (o.status === 'PAYMENT_PENDING') return 'Placed: confirming payment';
  return statusLabel(o.status);
}

export function visibleOrders<T extends OrderLike>(orders: T[], showAbandoned: boolean): T[] {
  return showAbandoned ? orders : orders.filter((o) => !isAbandoned(o));
}

export interface OrderCounts {
  orders: number;
  toPack: number;
  awaitingPayment: number;
  inTransit: number;
  revenue: number;
  codToCollect: number;
}

/** Dashboard numbers from real statuses; abandoned orders never count. */
export function orderCounts(orders: OrderLike[]): OrderCounts {
  const live = orders.filter((o) => !isAbandoned(o));
  const c: OrderCounts = { orders: live.length, toPack: 0, awaitingPayment: 0, inTransit: 0, revenue: 0, codToCollect: 0 };
  for (const o of live) {
    const total = typeof o.total === 'number' ? o.total : 0;
    const unshipped = o.status === 'CONFIRMED' || o.status === 'PROCESSING';
    if (unshipped && (isCod(o) || o.paymentStatus === 'PAID')) c.toPack++;
    if (!isCod(o) && o.status === 'PAYMENT_PENDING') c.awaitingPayment++;
    if (o.status === 'SHIPPED') c.inTransit++;
    if (o.status === 'CANCELLED' || o.paymentStatus === 'REFUNDED') continue;
    if (!isCod(o) && o.paymentStatus === 'PAID') c.revenue += total;
    else if (codCollected(o)) c.revenue += total;
    else if (isCod(o)) c.codToCollect += total;
  }
  return c;
}
