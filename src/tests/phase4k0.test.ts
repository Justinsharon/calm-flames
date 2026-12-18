/** Phase 4K-0 order labels and dashboard counts (pure functions; no Firebase, no mocks needed). */
import { describe, it, expect } from 'vitest';
import { customerStatusLabel, isAbandoned, orderCounts, paymentLabel, statusLabel, visibleOrders } from '../lib/orderLabels';

const cod = (status: string, paymentStatus = 'COD_DUE', total = 1000) => ({ paymentMethod: 'cod', status, paymentStatus, total });
const online = (status: string, paymentStatus: string, total = 2000) => ({ paymentMethod: 'razorpay', status, paymentStatus, total });

describe('4K-0 payment and status labels', () => {
  it('payment column', () => {
    expect(paymentLabel(online('CONFIRMED', 'PAID'))).toBe('Paid online');
    expect(paymentLabel(cod('CONFIRMED'))).toBe('COD · due on delivery');
    expect(paymentLabel(cod('SHIPPED'))).toBe('COD · due on delivery');
    expect(paymentLabel(cod('DELIVERED'))).toBe('COD · collected');
    expect(paymentLabel(cod('SHIPPED', 'COD_COLLECTED'))).toBe('COD · collected');
    expect(paymentLabel(online('PAYMENT_PENDING', 'PENDING'))).toBe('Awaiting payment');
    expect(paymentLabel(online('EXPIRED', 'PENDING'))).toBe('Not completed');
  });

  it('status column uses words, not codes', () => {
    expect(['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED', 'FAILED'].map(statusLabel)).toEqual([
      'Confirmed', 'Being packed', 'Shipped', 'Delivered', 'Cancelled', 'Not completed', 'Not completed'
    ]);
  });

  it('customers read COD orders as "Confirmed · Pay on delivery"', () => {
    expect(customerStatusLabel(cod('CONFIRMED'))).toBe('Confirmed · Pay on delivery');
    expect(customerStatusLabel(online('CONFIRMED', 'PAID'))).toBe('Confirmed');
  });
});

describe('4K-0 dashboard counts', () => {
  const orders = [
    cod('CONFIRMED', 'COD_DUE', 1000), // to pack, COD to collect
    online('CONFIRMED', 'PAID', 2000), // to pack, revenue
    online('PROCESSING', 'PAID', 500), // to pack, revenue
    online('PAYMENT_PENDING', 'PENDING', 700), // awaiting payment
    cod('SHIPPED', 'COD_DUE', 300), // in transit, COD to collect
    cod('DELIVERED', 'COD_COLLECTED', 400), // revenue
    online('SHIPPED', 'PAID', 600), // in transit, revenue
    online('EXPIRED', 'PENDING', 9999), // abandoned: never counted
    online('FAILED', 'PENDING', 9999),
    cod('CANCELLED', 'COD_DUE', 800) // cancelled: no money either way
  ];

  it('counts from real statuses; abandoned orders never count', () => {
    expect(orderCounts(orders)).toEqual({ orders: 8, toPack: 3, awaitingPayment: 1, inTransit: 2, revenue: 2000 + 500 + 400 + 600, codToCollect: 1000 + 300 });
  });

  it('abandoned orders are hidden unless asked for, and stay in the data', () => {
    expect(visibleOrders(orders, false)).toHaveLength(8);
    expect(visibleOrders(orders, true)).toHaveLength(10);
    expect(orders.filter(isAbandoned)).toHaveLength(2);
  });
});
