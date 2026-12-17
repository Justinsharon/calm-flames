/**
 * Phase 4H3 server renderer (built with `vite build --ssr`, loaded by server.ts). Renders a
 * storefront URL from a data snapshot with React's streaming renderer, waiting for every lazy
 * page chunk so crawlers and the first paint get the full page.
 */
import { PassThrough } from 'node:stream';
import { renderToPipeableStream } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { AppProviders, StorefrontRoutes } from './App';
import type { SiteSnapshot } from './lib/siteSnapshot';

export async function render(url: string, snapshot: SiteSnapshot, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = '';
    let failed: unknown = null;
    const sink = new PassThrough();
    sink.setEncoding('utf8');
    sink.on('data', (c: string) => (html += c));
    sink.on('end', () => {
      clearTimeout(timer);
      if (failed) reject(failed);
      else resolve(html);
    });
    const stream = renderToPipeableStream(
      <StaticRouter location={url}>
        <AppProviders snapshot={snapshot}>
          <StorefrontRoutes />
        </AppProviders>
      </StaticRouter>,
      {
        // We send the page once it is complete, so keep every finished boundary inline (React
        // otherwise moves big ones to the end of the stream and reveals them with a script).
        progressiveChunkSize: Number.POSITIVE_INFINITY,
        onAllReady: () => stream.pipe(sink),
        onShellError: reject,
        onError: (e) => {
          failed = e;
        }
      }
    );
    const timer = setTimeout(() => stream.abort(), timeoutMs);
  });
}
