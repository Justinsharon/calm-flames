/**
 * Phase 4K-4: the product stage's callouts (board P-*.dc.html).
 *
 * A product may carry up to three owner-editable `callouts` [{label, value, sub?, x?, y?}] in board
 * order. The wording is data (the catalogue importer copies it from each product's board; Admin
 * edits it). Live values use tokens filled at render time from the chosen size / option:
 *   {burn} {size} {weight} {colour}
 * A callout whose label or value has a token without a value is dropped; a sub-line with one is left
 * out on its own, since the callout still reads correctly without it. `x`/`y` place the dot as a percentage of the
 * cut-out box (from the board); absent = default spots.
 * Products without callouts get Wax / Finish / Burn built from existing fields.
 */
import type { Product } from '../types';
import type { ProductVariant } from './variants';

export interface ProductCallout {
  label: string;
  value: string;
  sub?: string;
  /** Dot position, % of the cut-out box (0–100). */
  x?: number;
  y?: number;
  /** Which side of the dot the tag sits on (board `.co.l` = left). */
  side?: 'left' | 'right';
}

/** Product-page wording from the board (owner-editable): "Ribbed Pillar" + script "Candle", etc. */
export interface StageCopy {
  title: string;
  script: string;
  /** The giant outlined word behind the candle. */
  ghost?: string;
  /** Short line under the name on "Other designs" cards. */
  note?: string;
}

export interface ResolvedCallout {
  label: string;
  value: string;
  sub?: string;
  x: number;
  y: number;
  /** true = the tag sits left of the dot. */
  left: boolean;
}

export const CALLOUT_TOKENS = ['burn', 'size', 'weight', 'colour'] as const;
export const MAX_CALLOUTS = 3;
const MAX_LEN = 60;

/** Default dot spots (board order: first goes left, the other two right). */
const DEFAULT_SPOTS = [
  { x: 40, y: 48 },
  { x: 60, y: 30 },
  { x: 58, y: 66 }
];

const clampPct = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 10) / 10)) : undefined);
const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_LEN) : '');

/** Firestore → callouts (bad entries dropped; at most 3). undefined = field absent. */
export function parseCallouts(v: unknown): ProductCallout[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: ProductCallout[] = [];
  for (const c of v) {
    if (!c || typeof c !== 'object') continue;
    const label = str((c as any).label);
    const value = str((c as any).value);
    if (!label || !value) continue;
    const sub = str((c as any).sub);
    const x = clampPct((c as any).x);
    const y = clampPct((c as any).y);
    const side = (c as any).side === 'left' || (c as any).side === 'right' ? (c as any).side : undefined;
    out.push({ label, value, ...(sub ? { sub } : {}), ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), ...(side ? { side } : {}) });
    if (out.length === MAX_CALLOUTS) break;
  }
  return out;
}

export function parseStage(v: unknown): StageCopy | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const d = v as Record<string, unknown>;
  const s = { title: str(d.title), script: str(d.script), ghost: str(d.ghost), note: str(d.note) };
  if (!s.script && !s.ghost && !s.note) return undefined;
  return { title: s.title, script: s.script, ...(s.ghost ? { ghost: s.ghost } : {}), ...(s.note ? { note: s.note } : {}) };
}

/** "Soy" from an ingredients line that starts "Soy wax · …", "Beeswax" from "Beeswax · …"; undefined when it names no wax first. */
export function waxName(p: Pick<Product, 'ingredients'>): string | undefined {
  const m = /^\s*([A-Za-z][A-Za-z -]{0,28}?)\s+wax\b/i.exec(p.ingredients || '');
  return m ? m[1] : /^\s*([A-Za-z]+wax)\b/i.exec(p.ingredients || '')?.[1];
}

/** Admin validation: null = fine. */
export function validateCallouts(cs: ProductCallout[]): string | null {
  if (cs.length > MAX_CALLOUTS) return `At most ${MAX_CALLOUTS} callouts.`;
  for (const c of cs) {
    if (!c.label.trim() || !c.value.trim()) return 'Each callout needs a label and a value.';
    if (c.label.length > MAX_LEN || c.value.length > MAX_LEN || (c.sub || '').length > MAX_LEN) return `Callout text is too long (max ${MAX_LEN}).`;
    const bad = `${c.label} ${c.value} ${c.sub || ''}`.match(/\{([a-z]+)\}/g)?.find((t) => !(CALLOUT_TOKENS as readonly string[]).includes(t.slice(1, -1)));
    if (bad) return `Unknown token ${bad}. Use {burn}, {size}, {weight} or {colour}.`;
  }
  return null;
}

/** Replace tokens; null when a token has no value (the callout is then dropped). */
export function fillTokens(text: string, vals: Record<string, string | null | undefined>): string | null {
  let missing = false;
  const out = text.replace(/\{([a-z]+)\}/g, (m, k: string) => {
    if (!(CALLOUT_TOKENS as readonly string[]).includes(k)) return m;
    const v = vals[k];
    if (!v) {
      missing = true;
      return '';
    }
    return v;
  });
  return missing ? null : out.replace(/\s{2,}/g, ' ').trim();
}

/** Wax / Finish / Burn from existing fields (each dropped when its data is missing). */
export function fallbackCallouts(p: Product): ProductCallout[] {
  const wax = waxName(p);
  const poured = /hand-poured/i.test(`${p.shortDescription || ''} ${p.description || ''}`);
  return [
    ...(wax ? [{ label: 'Wax', value: wax, ...(poured ? { sub: 'Hand-poured' } : {}) }] : []),
    { label: 'Finish', value: '{colour}' },
    { label: 'Burn', value: '{burn}', sub: '{size}' }
  ];
}

/** The callouts to draw for the chosen variant / option, tokens filled, missing ones dropped. */
export function resolveCallouts(p: Product, variant: ProductVariant | undefined, option: string | null | undefined): ResolvedCallout[] {
  const src = p.callouts && p.callouts.length ? p.callouts : fallbackCallouts(p);
  const vals = { burn: variant?.burnTime || null, size: variant?.size || null, weight: variant?.weight || null, colour: option || null };
  const out: ResolvedCallout[] = [];
  src.slice(0, MAX_CALLOUTS).forEach((c, i) => {
    const value = fillTokens(c.value, vals);
    const label = fillTokens(c.label, vals);
    if (!value || !label) return;
    const sub = c.sub ? fillTokens(c.sub, vals) : null;
    const spot = DEFAULT_SPOTS[i];
    const x = c.x ?? spot.x;
    out.push({ label, value, ...(sub ? { sub } : {}), x, y: c.y ?? spot.y, left: c.side ? c.side === 'left' : c.x !== undefined ? x < 50 : i === 0 });
  });
  return out;
}
