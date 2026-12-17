import { useEffect, useState } from 'react';
import type { ProductReview } from '../../services/reviewsService';
import { whenLive } from '../../lib/firebaseLazy';

/** Every approved review (owner-imported testimonials and verified buyers). */
export function useApprovedReviews(): { reviews: ProductReview[]; loading: boolean } {
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    whenLive()
      .then(() => import('../../services/reviewsService'))
      .then((s) => s.getAllApprovedReviews())
      .then((r) => live && setReviews(r))
      .catch(() => live && setReviews([]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);
  return { reviews, loading };
}
