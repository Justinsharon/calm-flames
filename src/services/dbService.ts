import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { Product, CustomerDetails, OrderRecord, CartItem, InventoryReservationRecord, ReservationStatus } from '../types';

export interface InventoryRecord {
  productId: string;
  sku: string;
  inStock?: boolean;
  status?: 'in_stock' | 'out_of_stock' | 'unknown';
  quantity?: number;
  reservedQuantity?: number;
  availableQuantity?: number;
  lowStockThreshold?: number;
  updatedAt: string;
}

/**
 * Fetch inventory levels
 */
export async function fetchInventory(): Promise<InventoryRecord[]> {
  try {
    const invRef = collection(db, 'inventory');
    const snapshot = await getDocs(invRef);
    const records: InventoryRecord[] = [];
    snapshot.forEach((d) => {
      records.push({ productId: d.id, ...d.data() } as InventoryRecord);
    });
    return records;
  } catch (error) {
    return [];
  }
}

/**
 * Fetch a specific durable reservation by ID
 */
export async function fetchInventoryReservation(
  reservationId: string
): Promise<InventoryReservationRecord | null> {
  try {
    const resRef = doc(db, 'inventoryReservations', reservationId);
    const snap = await getDoc(resRef);
    if (!snap.exists()) return null;
    return snap.data() as InventoryReservationRecord;
  } catch (err) {
    return null;
  }
}

/**
 * Fetch all orders (Admin or specific user)
 */
export async function fetchOrders(customerId?: string): Promise<OrderRecord[]> {
  try {
    const ordersRef = collection(db, 'orders');
    let q = query(ordersRef, orderBy('createdAt', 'desc'));
    if (customerId) {
      q = query(ordersRef, where('customerId', '==', customerId), orderBy('createdAt', 'desc'));
    }
    const snapshot = await getDocs(q);
    const orders: OrderRecord[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      orders.push({
        id: d.id,
        orderId: data.orderNumber || data.orderId || d.id,
        orderNumber: data.orderNumber || d.id,
        customerId: data.customerId,
        date: data.createdAt ? new Date(data.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : data.date || 'Recent',
        items: data.items || [],
        lines: Array.isArray(data.lines) ? data.lines : undefined,
        giftMessage: data.giftMessage || null,
        codFee: data.codFee || 0,
        trackingUrl: data.trackingUrl || null,
        subtotal: data.subtotal || 0,
        discount: data.discount || 0,
        shipping: data.shipping || 0,
        total: data.total || 0,
        paymentMethod: data.paymentMethod || 'razorpay',
        paymentId: data.razorpayPaymentId || data.paymentId || '',
        customer: data.shippingAddress || data.customer || { fullName: 'Customer', email: '', phone: '', addressLine1: '', city: '', state: '', pincode: '' },
        status: data.status || 'CONFIRMED',
        paymentStatus: data.paymentStatus || 'PAID',
        fulfillmentStatus: data.fulfillmentStatus || 'Processing'
      });
    });
    return orders;
  } catch (error) {
    // If composite index is pending or rule applies, fallback gracefully
    console.warn('Orders query fallback:', error);
    try {
      const ordersRef = collection(db, 'orders');
      const snapshot = await getDocs(ordersRef);
      const orders: OrderRecord[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        if (!customerId || data.customerId === customerId) {
          orders.push({
            id: d.id,
            orderId: data.orderNumber || data.orderId || d.id,
            orderNumber: data.orderNumber || d.id,
            customerId: data.customerId,
            date: data.createdAt ? new Date(data.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : data.date || 'Recent',
            items: data.items || [],
            lines: Array.isArray(data.lines) ? data.lines : undefined,
            giftMessage: data.giftMessage || null,
            codFee: data.codFee || 0,
            trackingUrl: data.trackingUrl || null,
            subtotal: data.subtotal || 0,
            discount: data.discount || 0,
            shipping: data.shipping || 0,
            total: data.total || 0,
            paymentMethod: data.paymentMethod || 'razorpay',
            paymentId: data.razorpayPaymentId || data.paymentId || '',
            customer: data.shippingAddress || data.customer || { fullName: 'Customer', email: '', phone: '', addressLine1: '', city: '', state: '', pincode: '' },
            status: data.status || 'CONFIRMED',
            paymentStatus: data.paymentStatus || 'PAID',
            fulfillmentStatus: data.fulfillmentStatus || 'Processing'
          });
        }
      });
      return orders.sort((a, b) => (b.date > a.date ? 1 : -1));
    } catch (e2) {
      return [];
    }
  }
}

/**
 * Update order status (Admin only)
 */
/** Owner pastes the courier's tracking link (https only; empty clears it). */
/**
 * Owner pastes the courier's tracking link (https only; empty clears it). Saved by the server so
 * the customer's "your order has shipped" email is sent exactly once.
 */
export async function updateOrderTracking(orderId: string, trackingUrl: string | null): Promise<{ email?: string }> {
  const url = trackingUrl?.trim() || null;
  if (url && !/^https:\/\/[^\s]+$/.test(url)) throw new Error('Tracking link must start with https://');
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/tracking`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ trackingUrl: url })
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Could not save the tracking link.');
  return d;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderRecord['status'],
  fulfillmentStatus?: string
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    const docRef = doc(db, 'orders', orderId);
    await updateDoc(docRef, {
      status,
      ...(fulfillmentStatus ? { fulfillmentStatus } : {}),
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}


// Phase 4I: Shiprocket admin actions (server holds the Shiprocket credentials).
async function adminPost(path: string, body: unknown = {}): Promise<any> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Request failed.');
  return d;
}
export const shipOrderNow = (orderId: string, pickupLocation?: string) =>
  adminPost(`/api/admin/orders/${encodeURIComponent(orderId)}/ship`, pickupLocation ? { pickupLocation } : {});
export const switchOrderPickup = (orderId: string, pickupLocation: string) =>
  adminPost(`/api/admin/orders/${encodeURIComponent(orderId)}/pickup`, { pickupLocation });
export const cancelShipment = (orderId: string) => adminPost(`/api/admin/orders/${encodeURIComponent(orderId)}/ship-cancel`);
export async function listPickupLocations(): Promise<{ configured: boolean; locations: { id: string; nickname: string; pincode: string; spoc: string; active: boolean }[] }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch('/api/admin/shipping/locations', { headers: { Authorization: `Bearer ${token}` } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Could not load pickup locations.');
  return d;
}
