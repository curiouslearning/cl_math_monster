/**
 * file://-safe binary asset loader.
 *
 * On `file://` (Android WebView in the offline container) we MUST use XHR —
 * `window.fetch()` rejects file:// with TypeError, and `Cache.put()` rejects
 * with "scheme 'file' is unsupported". Both are by-spec.
 *
 * On HTTP(S) we keep the existing fetch + Cache Storage flow so PWA / CDN
 * builds remain offline-first.
 */
const IS_FILE_ORIGIN =
  typeof window !== 'undefined' &&
  !!window.location &&
  window.location.protocol === 'file:';

const CACHE_NAME = 'mathmonster-assets-v1';

export async function loadBinary(url: string): Promise<ArrayBuffer> {
  if (IS_FILE_ORIGIN) {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = () => {
        // file:// returns status === 0 on success (no HTTP layer).
        if (xhr.status === 0 || xhr.status === 200) {
          resolve(xhr.response as ArrayBuffer);
        } else {
          reject(new Error(`XHR ${xhr.status} for ${url}`));
        }
      };
      xhr.onerror = () => reject(new Error(`XHR network error for ${url}`));
      xhr.send();
    });
  }

  // HTTP(S): keep PWA-style fetch + Cache for offline-first behaviour.
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(url);
    if (cached) return await cached.arrayBuffer();
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    cache.put(url, response.clone()).catch(() => {
      /* cache full or unavailable, ignore — we still have the response. */
    });
    return await response.arrayBuffer();
  } catch (e) {
    // If the Cache API isn't available for any reason, fall back to plain fetch.
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return await response.arrayBuffer();
  }
}

export const isFileOrigin = (): boolean => IS_FILE_ORIGIN;
