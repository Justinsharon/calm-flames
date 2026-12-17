import React from 'react';
import type { ProductReview } from '../../services/reviewsService';

/** One approved review (no product-type label). */
export const ReviewCard: React.FC<{ review: ProductReview }> = ({ review: r }) => (
  <li className="hud" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10, listStyle: 'none' }}>
    {r.title && <strong className="serif" style={{ fontSize: 22, fontWeight: 400 }}>{r.title}</strong>}
    <p style={{ margin: 0, fontSize: 15 }}>“{r.body}”</p>
    <span style={{ fontSize: 13, color: 'var(--color-taupe)' }}>{[r.authorName, r.city].filter(Boolean).join(', ')}</span>
  </li>
);
