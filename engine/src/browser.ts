// The browser used to read a site: a fresh, headless Chromium that Playwright downloads
// itself. Honest by design: the default Chromium identity, no stealth, no proxy, and
// no use of the user's own browser profile or cookies (a new, empty context every time).

export interface PageResult {
  /** HTTP status of the main document, null when there was none (e.g. a cached or file response). */
  status: number | null;
  /** Final address, after any redirect. */
  url: string;
}

export interface PageLike {
  goto(url: string, opts?: { timeoutMs?: number }): Promise<PageResult>;
  /** The HTML of the page as it stands now. */
  content(): Promise<string>;
  close(): Promise<void>;
}

export interface BrowserLike {
  newPage(): Promise<PageLike>;
  /** Closes everything, including a page load in progress (which then rejects). */
  close(): Promise<void>;
}

/** Only the HTML is needed: pictures, fonts, media and stylesheets are never downloaded. */
const BLOCKED_TYPES = new Set(['image', 'font', 'media', 'stylesheet']);

export function shouldBlockResource(resourceType: string): boolean {
  return BLOCKED_TYPES.has(resourceType);
}

/** Only free-work.com and its subdomains are ever contacted: no tracker, no third-party bundle. */
export function isAllowedHost(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'free-work.com' || h.endsWith('.free-work.com');
  } catch {
    return false;
  }
}

export function shouldBlockRequest(resourceType: string, url: string): boolean {
  return shouldBlockResource(resourceType) || !isAllowedHost(url);
}

const DEFAULT_NAV_TIMEOUT_MS = 30_000;

export async function openBrowser(): Promise<BrowserLike> {
  // Loaded on demand so that the pure parts (and their tests) never need Chromium.
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    if (shouldBlockRequest(route.request().resourceType(), route.request().url())) return route.abort();
    return route.continue();
  });
  return {
    async newPage(): Promise<PageLike> {
      const page = await context.newPage();
      return {
        async goto(url, opts) {
          const res = await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: opts?.timeoutMs ?? DEFAULT_NAV_TIMEOUT_MS,
          });
          return { status: res ? res.status() : null, url: page.url() };
        },
        content: () => page.content(),
        close: () => page.close(),
      };
    },
    async close(): Promise<void> {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
