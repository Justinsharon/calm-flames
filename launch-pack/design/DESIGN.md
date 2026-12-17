# The Calm Flame · DESIGN.md · 2027 redesign ("Immersive")

Direction: one continuous, immersive room. Every page opens on a full-bleed candle photograph that drifts
slowly and follows the pointer (the owner's original hero), dives in on arrival, and each section dissolves into
the next through soft photo backdrops; nothing sits in a hard band. Candles float over it, cut out and whole,
with small labelled callouts and a frosted price card. Each page ends in a portal: the next page's opening photo.
Inspired by the spatial-product pattern of the DODD // Website shot the owner shared (lit set, floating
product, glass HUD, ghost type, box reveal). We take the pattern, not its look: the light, the motif and the
type are ours. Not based on UXKIN examples (not connected).

Kept from the owner, unchanged: the palette, the three fonts, every photo, product mockup, name, price and
description.

## Colour (roles)
| Token | Value | Role |
| --- | --- | --- |
| ink | #1E0B0F | page ground (the room) |
| ink-2 | #2A1015 | raised band, card ground |
| ink-3 | #140608 | footer, deepest shadow |
| wine | #5C1622 | text on ivory buttons; glass tint |
| ivory | #F4EDE7 | headings, primary button fill |
| ivory-2 | #F3E6E1 | body text on dark (13.9:1 on ink) |
| rose | #EBC9BF | the one accent: script words, active states, focus-adjacent marks |
| muted | #E0C9C3 | secondary text (11.9:1) |
| taupe | #C9A396 | micro labels, index numbers (7.6:1) |
| candle | rgba(255,190,140,·) | flame glow only. Never text, never fills |
No violet, no gradient text, no new hues.

## Typography (owner's three families)
- Cormorant Garamond 400/500 italic: display and headings. Scale: 168 / 112 / 72 / 52 / 36 / 26 px, line-height 0.92–1.1, tracking −0.02em on 72+.
- Pinyon Script: one word per heading at most, in rose.
- Nunito 400/600/700: body 17/16 px (1.6), UI 15 px, micro labels 11 px 700 uppercase, tracking 0.22em.
- Ghost type: Cormorant 300-weight-look via 1px rose stroke at 7% fill, 220–320 px, behind the product. One per screen.
- Micro index: "01 / 05", "SOY · 01", set in Nunito micro, tabular numerals.

## Space and grid
8-px scale (8 16 24 32 48 64 96 128 160). Container 1280 px, 12 columns, 24 px gutters, 80 px page margin at 1440.
Sections are one screen (900 px) or two. Alternate alignments: never centre every section.

## Shape and depth
Radius: 4 (micro tags), 14 (thumbs, inputs), 28 (cards, panels), 999 (buttons, chips). The arch (top radius = half width) is
the brand shape for photos of collections.
Depth comes from light, not shadow stacks: one contact shadow under floating products (blurred ellipse),
one panel shadow `0 40px 90px -40px rgba(0,0,0,.7)`.

## Components
- **Colour grade**: every section backdrop is tinted to wine (colour blend 80%) with a wine vignette at the sides, so no pale or grey photo edges show.
- **Backdrop**: full-bleed photo, 26 s drift (scale 1.12→1.2), pointer parallax, gradient to ink at the foot. Hero: sharp. Sections: blurred 26 px at 40% brightness, masked top and bottom so they dissolve into their neighbours.
- **Dive-in**: on arrival the page's backdrop scales from 1.45 with 18 px blur to rest (1.9 s); copy fades up after it.
- **Portal**: the last block of every page, a 520 px photo card of the next page's opening image; hover zooms it.
- **Stage**: blurred backdrop + flame glow behind the product + ghost word + floating cut-out (6 s float, ±8 px) + contact shadow.
- **HUD card**: glass `rgba(244,237,231,.06)`, 1px `rgba(244,237,231,.16)`, blur 24px, radius 28; micro label row on top, a hairline, content; tick marks bottom-right.
- **Callout**: 6-px rose dot with pulse ring → 1px leader line → micro tag "WAX / SOY · 01" and one short line. Max 3 per product.
- **Buttons**: primary ivory pill (wine text), secondary 1px ivory outline, quiet text+arrow with drawn underline. Hover: 2px lift; press: 0.98.
- **Product card**: cut-out or photo on ink-2 with the jaali light faint, name (Cormorant 26), price (Nunito 700), size chips. Hover: lift 2px, photo 1.03.
- **Collection bloom**: the five collection cut-outs set in a ring (72° apart), slowly turning; hover pauses and names the one in front.
- **Gift box (3D)**: rigid hinged box in CSS 3D. Wine outer walls with rose-gold (#C9A396) foil sprigs and the wordmark, rose-gold rim, cream interior, cream insert with wine velvet wells, a candle cut-out standing in each well. The lid hinges at the back: closed shows a satin ribbon cross (blush / ivory / wine); open (150°) shows the cream inner lid with a double rose-gold frame and the customer's gift note in script. Opens on load; Open/Close buttons; turns slightly with the pointer.
- Inputs: 52px, radius 14, visible label above, rose focus ring 2px + 3px offset.

## Motion
transform/opacity only. One deliberate moment per page (hero switcher / bloom / product callouts / box reveal), plus the shared backdrop drift and dive-in.
No fade-in-on-scroll, no parallax on text. Everything rests under prefers-reduced-motion.

## Imagery
Owner's catalogue photos (AI/third-party, private preview only; to be replaced by own photography before launch).
Background-removed cut-outs of the same photos for the stage. Photos never captioned.
