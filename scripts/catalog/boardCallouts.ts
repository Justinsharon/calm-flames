/**
 * Phase 4K-4: read the stage callouts from a product board (launch-pack/design/P-<id>.dc.html).
 *
 * The board places the cut-out in a box (`left/top/width/height … perspective`) and each callout
 * (`<div class="co [l]" style="left|right: Npx; top: Npx">`) with a micro label, a bold value and an
 * optional sub-line. Wording is copied exactly; the board's live placeholders become callout tokens:
 *   {{burn}} → {burn} · {{weight}} → {weight} · {{optName}} → {colour} · {{coSub}} → {size}
 * ({{coSub}} reads "<size> urli" on the board for inch sizes, so it becomes "{size} urli" there).
 * The dot position is stored as a percentage of the box (dot = vertical centre of the tag).
 */
import { MAX_CALLOUTS, type ProductCallout, type StageCopy } from '../../src/lib/callouts';

const unescape = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();

/** Vertical offset of the dot below the callout's top: half the tag's height. */
const TAG_HALF = { withSub: 46, noSub: 36 };

export interface BoardCalloutsResult {
  callouts: ProductCallout[];
  /** Why nothing (or not everything) could be read. */
  problems: string[];
}

export function boardCallouts(html: string, sizes: string[] = [], burnTimes: string[] = []): BoardCalloutsResult {
  const problems: string[] = [];
  const box = /position:\s*absolute;\s*left:\s*(\d+)px;\s*top:\s*(\d+)px;\s*width:\s*(\d+)px;\s*height:\s*(\d+)px;\s*perspective/.exec(html);
  if (!box) return { callouts: [], problems: ['no stage box'] };
  const w = Number(box[3]);
  const h = Number(box[4]);
  const inch = sizes.some((s) => /inch/i.test(s));
  const token = (s: string): string | null => {
    const out = s
      .replace(/\{\{burn\}\}/g, '{burn}')
      .replace(/\{\{weight\}\}/g, '{weight}')
      .replace(/\{\{optName\}\}/g, '{colour}')
      .replace(/\{\{coSub\}\}/g, inch ? '{size} urli' : '{size}');
    return /\{\{/.test(out) ? null : out;
  };
  const re = /<div class="co( l)?\s*" style="(left|right):\s*(-?\d+)px;\s*top:\s*(-?\d+)px"[^>]*>(?:(?!<div class="co[ "])[\s\S])*?<span class="micro">([^<]*)<\/span><b>([^<]*)<\/b>(?:<span[^>]*>([^<]*)<\/span>)?/g;
  const callouts: ProductCallout[] = [];
  const found = [...html.matchAll(re)];
  for (const m of found) {
    const left = Boolean(m[1]);
    const px = Number(m[3]);
    const top = Number(m[4]);
    const label = token(unescape(m[5]));
    const raw = token(unescape(m[6]));
    // A burn time printed on the board stays live: it is the variant's own burn time.
    const value = raw && burnTimes.includes(raw) ? '{burn}' : raw;
    const sub = m[7] !== undefined ? token(unescape(m[7])) : '';
    if (!label || !value || sub === null) {
      problems.push(`unknown placeholder in "${unescape(m[5])}"`);
      continue;
    }
    const xPx = m[2] === 'left' ? px : w - px;
    const yPx = top + (sub ? TAG_HALF.withSub : TAG_HALF.noSub);
    const pct = (n: number, of: number) => Math.round((n / of) * 1000) / 10;
    callouts.push({ label, value, ...(sub ? { sub } : {}), x: pct(xPx, w), y: pct(yPx, h), side: left ? 'left' : 'right' });
  }
  const drawn = (html.match(/<div class="co[ "]/g) || []).length;
  if (drawn > found.length) problems.push(`${drawn - found.length} callout(s) without a readable label`);
  if (callouts.length > MAX_CALLOUTS) problems.push(`${callouts.length} callouts on the board, only the first ${MAX_CALLOUTS} kept`);
  if (!callouts.length && !problems.length) problems.push('no callouts found');
  return { callouts: callouts.slice(0, MAX_CALLOUTS), problems };
}

/** The board's other product wording: heading (main + script part), ghost word and ingredients line. */
export function boardStageCopy(html: string): { stage?: StageCopy; ingredients?: string; care?: string } {
  const h1 = /<h1[^>]*>([^<]*)<span class="script"[^>]*>([^<]*)<\/span>/.exec(html);
  const ghost = /<div class="ghost"[^>]*>([^<]*)</.exec(html);
  const ing = /<summary>Ingredients<\/summary><div class="b">([^<]*)</.exec(html);
  const care = /<summary>How to burn &amp; care<\/summary><div class="b">([^<]*)</.exec(html);
  const script = h1 ? unescape(h1[2]) : '';
  return {
    ...(script ? { stage: { title: unescape(h1![1]), script, ...(ghost ? { ghost: unescape(ghost[1]) } : {}) } } : {}),
    ...(ing ? { ingredients: unescape(ing[1]) } : {}),
    ...(care ? { care: unescape(care[1]) } : {})
  };
}

/** The Help & Support board's "Common questions" as FAQ markdown (`## question` + answer). '' when the board has none. */
export function boardSupportFaq(html: string): string {
  const from = html.indexOf('id="faq"');
  const block = html.slice(from < 0 ? 0 : from, html.indexOf('id="contact"') > 0 ? html.indexOf('id="contact"') : undefined);
  return [...block.matchAll(/<details class="acc"[^>]*><summary>([^<]*)<\/summary><div class="b">([^<]*)</g)].map((m) => `## ${unescape(m[1])}\n\n${unescape(m[2])}`).join('\n\n');
}

/** Card notes under a design's name ("Multiple heights"), read from the boards that show its card. */
export function boardCardNotes(boards: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const html of Object.values(boards)) {
    for (const m of html.matchAll(/<a href="P-([a-z0-9-]+)\.dc\.html" class="pc">(?:(?!<\/a>)[\s\S])*?<span class="nm">[^<]*<\/span><span class="muted"[^>]*>([^<]*)</g)) out[m[1]] ??= unescape(m[2]);
  }
  return out;
}
