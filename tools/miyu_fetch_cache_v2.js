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
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Song library request timed out'));
      }, requestTimeoutMs);
    });
    try {
      return await Promise.race([timeout, (async () => {
        const response = await nativeFetch(url, { ...init, cache: cacheMode, signal: controller.signal });
        const body = await response.text();
        if (response.ok) validateSongs(body);
        return {
          body,
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers.entries()]
        };
      })()]);
    } finally {
      clearTimeout(timer);
    }
  }

  function validateSongs(body) {
    const data = JSON.parse(body);
    const songs = Array.isArray(data) ? data : (data?.songs || data?.data);
    if (!Array.isArray(songs) || !songs.some(song => song?.name || song?.songName || song?.title)) {
      throw new Error('Invalid song library format');
    }
  }

  function showStatus(state) {
    const notice = document.getElementById('miyuLibraryNotice');
    if (!notice) return;
    notice.dataset.state = state;
    notice.hidden = state === 'online';
    notice.querySelector('span').textContent = state === 'backup'
      ? '线上曲库暂时连不上，已载入本机上次的曲库。'
      : '曲库载入失败，可以点「重试」或打开备用入口。';
  }

  async function loadSongs(input, init, key) {
    const storageKey = 'miyu-library-backup:' + key;
    const attempt = cacheMode => readOnce(input, init, cacheMode).catch(() => null);
    let snapshot = await attempt('no-cache');
    if (snapshot?.status !== 200) snapshot = await attempt('reload');
    if (snapshot?.status === 200) {
      try { localStorage.setItem(storageKey, snapshot.body); } catch {}
      showStatus('online');
      return snapshot;
    }

    try {
      const body = localStorage.getItem(storageKey);
      if (body) {
        validateSongs(body);
        showStatus('backup');
        return { body, status: 200, statusText: 'OK', headers: [['content-type', 'application/json']] };
      }
    } catch {}

    showStatus('failed');
    throw new Error('Song library unavailable');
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
      const pending = loadSongs(input, init, key);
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
