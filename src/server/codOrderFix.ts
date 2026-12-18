/**
 * Phase 4K-0: cash-on-delivery orders placed before the fix were left at status PAYMENT_PENDING.
 * This moves each one to CONFIRMED + paymentStatus COD_DUE (what /api/orders/create now writes)
 * and commits its stock reservation if it is still held. Nothing else on the order changes.
 * Razorpay orders are never touched. Each order is re-checked inside its own transaction, so the
 * fix is idempotent and safe to run twice.
 */
import { getAdminDb, doc, runTransaction } from './firestoreAdmin';
import { planReservationConsume } from './inventoryService';

export interface CodFixChange {
  orderNumber: string;
  from: { status: string; paymentStatus: string };
  to: { status: 'CONFIRMED'; paymentStatus: 'COD_DUE' };
  stock: 'committed' | 'already-committed' | 'not-held';
  stockNote?: string;
}

export interface CodFixReport {
  apply: boolean;
  scanned: number;
  changes: CodFixChange[];
  skipped: { orderNumber: string; reason: string }[];
  failed: { orderNumber: string; error: string }[];
}

export async function fixCodOrders(opts: { apply: boolean; now?: () => Date }): Promise<CodFixReport> {
  const db = getAdminDb();
  const now = opts.now ?? (() => new Date());
  const report: CodFixReport = { apply: opts.apply, scanned: 0, changes: [], skipped: [], failed: [] };
  // Single-field query (no composite index); the payment method is checked per order.
  const snap = await db.collection('orders').where('status', '==', 'PAYMENT_PENDING').get();
  report.scanned = snap.size;

  for (const d of snap.docs) {
    const orderNumber = d.id;
    if (d.get('paymentMethod') !== 'cod') {
      report.skipped.push({ orderNumber, reason: `payment method ${d.get('paymentMethod') || 'unknown'}` });
      continue;
    }
    try {
      const change = await runTransaction(db, async (tx) => {
        const ref = doc(db, 'orders', orderNumber);
        const cur = await tx.get(ref);
        const o = cur.exists() ? cur.data() : null;
        if (!o || o.paymentMethod !== 'cod' || o.status !== 'PAYMENT_PENDING') return null;
        const resId = o.reservationId || o.reservationToken;
        const plan = resId ? await planReservationConsume(tx, db, resId) : null;
        const stock: CodFixChange['stock'] = plan?.kind === 'consume' ? 'committed' : plan?.kind === 'already_consumed' ? 'already-committed' : 'not-held';
        const c: CodFixChange = {
          orderNumber,
          from: { status: o.status, paymentStatus: String(o.paymentStatus ?? '') },
          to: { status: 'CONFIRMED', paymentStatus: 'COD_DUE' },
          stock,
          ...(plan?.kind === 'blocked' ? { stockNote: plan.error } : !resId ? { stockNote: 'order has no reservation' } : {})
        };
        if (opts.apply) {
          if (plan?.kind === 'consume') plan.apply();
          const iso = now().toISOString();
          tx.update(ref, {
            status: 'CONFIRMED',
            paymentStatus: 'COD_DUE',
            stockCommitted: stock !== 'not-held',
            codFixedAt: iso,
            updatedAt: iso
          });
        }
        return c;
      });
      if (change) report.changes.push(change);
      else report.skipped.push({ orderNumber, reason: 'changed while running' });
    } catch (e: any) {
      report.failed.push({ orderNumber, error: e?.message || String(e) });
    }
  }
  return report;
}
