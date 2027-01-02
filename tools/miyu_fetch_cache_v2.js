(() => {
  if (window.__MIYU_FETCH_CACHE_V2__) return;
  window.__MIYU_FETCH_CACHE_V2__ = true;

  const nativeFetch = window.fetch.bind(window);
  const cache = new Map();
  const requestTimeoutMs = 5000;

  function getKey(input) {
    try {
      const raw = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
      if (!raw) return '';
      const url = new URL(raw, location.href);
      const match = url.pathname.match(/\/data\/([^/]+)\/songs\.json$/i);
      return match && url.origin === location.origin
        ? `songs:${decodeURIComponent(match[1]).toLowerCase()}` : '';
    } catch {
      return '';
    }
  }

  async function readOnce(input, init, cacheMode) {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    const url = new URL(raw, location.href);
    url.searchParams.delete('t');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const response = await nativeFetch(url, { ...init, cache: cacheMode, signal: controller.signal });
      const body = await response.text();
      if (response.ok) {
        const data = JSON.parse(body);
        const songs = Array.isArray(data) ? data : (data?.songs || data?.data);
        if (!Array.isArray(songs)) throw new Error('Invalid song library format');
      }
      return {
        body,
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers.entries()]
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadSongs(input, init) {
    const first = await readOnce(input, init, 'no-cache').catch(() => null);
    if (first && first.status < 500) return first;
    return readOnce(input, init, 'reload');
  }

  function cloneResponse(snapshot) {
    return new Response(snapshot.body, {
      status: snapshot.status,
      statusText: snapshot.statusText,
      headers: snapshot.headers
    });
  }

  window.fetch = async function(input, init) {
    const key = getKey(input);
    if (!key || init?.signal || (init?.method && init.method !== 'GET') ||
        (typeof Request !== 'undefined' && input instanceof Request)) return nativeFetch(input, init);

    if (!cache.has(key)) {
      const pending = loadSongs(input, init);
      cache.set(key, pending);
      const clearFailedRequest = () => {
        if (cache.get(key) === pending) cache.delete(key);
      };
      pending.then(snapshot => {
        if (snapshot.status < 200 || snapshot.status >= 300) clearFailedRequest();
      }, clearFailedRequest);
    }

    const snapshot = await cache.get(key);
    return cloneResponse(snapshot);
  };

  window.MiyuFetchCache = {
    clearSongs(streamer = 'miyu') {
      cache.delete(`songs:${String(streamer).toLowerCase()}`);
    },
    hasSongs(streamer = 'miyu') {
      return cache.has(`songs:${String(streamer).toLowerCase()}`);
    }
  };
})();
