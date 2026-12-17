import { useEffect, useState } from 'react';
import { type ProductReview, getAllApprovedReviews } from '../../services/reviewsService';

/** Every approved review (owner-imported testimonials and verified buyers). */
export function useApprovedReviews(): { reviews: ProductReview[]; loading: boolean } {
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    getAllApprovedReviews()
      .then((r) => live && setReviews(r))
      .catch(() => live && setReviews([]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);
  return { reviews, loading };
}
