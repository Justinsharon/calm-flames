// Phase 4H3: self-hosted fonts (were Google Fonts, a render-blocking cross-origin stylesheet).
// Every face uses font-display: swap; per-subset unicode-range files download only when used
// (latin for text, latin-ext for ₹). The server preloads the two above the fold (src/server/ssr.ts).
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/pinyon-script/400.css';
