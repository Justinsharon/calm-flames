import React, { useEffect, useRef, useState } from 'react';
import type { Product } from '../../types';
import { useReducedMotion } from '../hooks/useMotion';

/** The engine models 13 candle shapes; each product is drawn as the closest one. */
const MAKER_KEYWORDS: [RegExp, number][] = [
  [/spiral|twist/i, 0],
  [/teddy.*jar|jar.*teddy/i, 5],
  [/teddy|bear/i, 2],
  [/carousel/i, 3],
  [/coconut|shell/i, 6],
  [/urli/i, 7],
  [/daisy/i, 9],
  [/tulip/i, 10],
  [/sunflower/i, 11],
  [/lily/i, 12],
  [/rose|peony|flower|bloom|bouquet/i, 8],
  [/jar|glass|wooden/i, 4],
  [/pillar|ribbed|geometric|sculpt/i, 1]
];
export function makerIndex(p: Pick<Product, 'id' | 'name'>): number {
  const s = `${p.id} ${p.name}`;
  return MAKER_KEYWORDS.find(([re]) => re.test(s))?.[1] ?? 1;
}

const RIBBON_COLOURS: Record<string, string> = { gold: '#C9A396', wine: '#6E1424', ivory: '#F1E6D6', blush: '#EBC9BF', red: '#86121F', pink: '#E89AA8' };
export const ribbonColour = (name: string) => RIBBON_COLOURS[name.trim().toLowerCase()] || '#EBC9BF';

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

export interface GiftBox3DHandle {
  /** Close the lid (the bow pops on); resolves when the animation has played. */
  close: () => Promise<void>;
  /** Lift the lid again. */
  open: () => void;
}

/**
 * The 3D gift box (three.js, loaded on demand). Without WebGL, or with reduced motion, it shows
 * the still image instead (`fallback`). The lid opens on load and closes with a bow on add.
 */
export const GiftBox3D = React.forwardRef<GiftBox3DHandle, { count: number; items?: Product[]; /** Engine shapes to show instead of products (decorative box on Home). */ shapes?: number[]; label?: string; ribbon: string; note: string; fallback: React.ReactNode }>(
  ({ count, items = [], shapes, label, ribbon, note, fallback }, ref) => {
    const reduce = useReducedMotion();
    const canvas = useRef<HTMLCanvasElement>(null);
    const engine = useRef<any>(null);
    const [mode, setMode] = useState<'loading' | '3d' | 'still'>('loading');
    const cfg = { n: count, items: shapes || items.map(makerIndex), ribbon: ribbonColour(ribbon || 'blush'), note: note.trim() || 'With love', open: true };
    const cfgRef = useRef(cfg);
    cfgRef.current = cfg;

    useEffect(() => {
      if (reduce || !webglAvailable()) {
        setMode('still');
        return;
      }
      let disposed = false;
      Promise.all([import('three'), import('../lib/calmBox3d')])
        .then(([THREE, mod]) => {
          if (disposed || !canvas.current) return;
          engine.current = mod.makeCalmBox(THREE);
          engine.current.mount(canvas.current, cfgRef.current);
          setMode('3d');
        })
        .catch(() => !disposed && setMode('still'));
      return () => {
        disposed = true;
        engine.current?.dispose();
        engine.current = null;
      };
    }, [reduce]);

    useEffect(() => {
      engine.current?.update(cfg);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cfg.n, cfg.items.join(','), cfg.ribbon, cfg.note]);

    React.useImperativeHandle(ref, () => ({
      close: () =>
        new Promise<void>((resolve) => {
          if (!engine.current) return resolve();
          engine.current.update({ ...cfgRef.current, open: false });
          setTimeout(resolve, 1900);
        }),
      open: () => engine.current?.update({ ...cfgRef.current, open: true })
    }));

    return (
      <div className="giftbox3d" style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3' }}>
        {mode !== 'still' && (
          <canvas
            ref={canvas}
            role="img"
            aria-label={label || `Your gift box of ${count}, ${items.length} candle${items.length === 1 ? '' : 's'} chosen. Drag to turn it.`}
            style={{ width: '100%', height: '100%', display: 'block', opacity: mode === '3d' ? 1 : 0, transition: 'opacity .6s' }}
          />
        )}
        {mode === 'still' && fallback}
      </div>
    );
  }
);
GiftBox3D.displayName = 'GiftBox3D';
