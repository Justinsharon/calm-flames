import crypto from 'crypto';

/**
 * Constant-time string comparison (Phase 4J). Both sides are hashed first so different lengths
 * take the same time and timingSafeEqual never throws. Non-strings and empty strings never match.
 */
export function safeEqual(given: unknown, expected: unknown): boolean {
  if (typeof given !== 'string' || typeof expected !== 'string' || !given || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
