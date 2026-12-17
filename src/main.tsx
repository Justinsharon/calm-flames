import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.tsx';
import './fonts';
import './index.css';

// Phase 4H3: storefront pages arrive server-rendered with their data inlined; hydrate those.
// Client-only pages (cart, checkout, account, sign-in, build-a-box) arrive empty and render here.
const root = document.getElementById('root')!;
const snapshot = window.__TCF_DATA__ ?? null;
if (snapshot && root.firstElementChild) hydrateRoot(root, <App snapshot={snapshot} />);
else createRoot(root).render(<App />);
