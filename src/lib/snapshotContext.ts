import { createContext, useContext } from 'react';
import type { SiteSnapshot } from './siteSnapshot';

export const SnapshotContext = createContext<SiteSnapshot | null>(null);

/** The snapshot this page was server-rendered from (null on client-only pages). */
export function useSnapshot(): SiteSnapshot | null {
  return useContext(SnapshotContext);
}
