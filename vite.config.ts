import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({ isSsrBuild }) => {
  return {
    plugins: [react(), tailwindcss()],
    // Phase 4H2: the server reads dist/.vite/manifest.json to preload the first screen's
    // bundled backdrop (hashed file names) on routes that open on one.
    // Phase 4H3: plus fonts and page chunks. The SSR build (dist-ssr) needs none.
    build: { manifest: !isSsrBuild, copyPublicDir: !isSsrBuild },
    // The server renderer bundles its dependencies (React, react-router…) so the production
    // image installs nothing extra for it.
    ssr: { noExternal: true },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
