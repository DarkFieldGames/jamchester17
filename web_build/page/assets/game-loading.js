/* Shared loading presentation. Game-ready, rather than download completion, ends loading. */
(() => {
  const root = new URL('./', location.href);
  const active = new Map();
  let finished = false;
  let panel;
  let pending;
  let last = {label: 'Preparing game…', value: null};
  let batchLoaded = 0;
  let batchTotal = 0;

  function paint() {
    pending = null;
    if (finished) return;
    if (panel) {
      const bar = panel.querySelector('progress');
      panel.querySelector('span').textContent = last.label;
      if (last.value === null) bar.removeAttribute('value');
      else bar.value = last.value;
    }
    if (parent !== window) parent.postMessage({type: 'dfg-game-progress', ...last}, location.origin);
  }
  function show(label, value = null) {
    if (finished) return;
    last = {label, value};
    // Stream chunks can arrive much faster than the screen can paint.
    if (!pending) pending = setTimeout(paint, 50);
  }
  function update() {
    if (!active.size) {
      batchLoaded = batchTotal = 0;
      show('Starting game…');
      return;
    }
    const transfers = [...active.values()];
    const loaded = batchLoaded + transfers.reduce((sum, item) => sum + item.loaded, 0);
    const total = batchTotal + transfers.reduce((sum, item) => sum + item.total, 0);
    const known = transfers.every(item => item.total > 0);
    const value = known && total > 0 ? Math.min(99, Math.floor(loaded / total * 100)) : null;
    const amount = (loaded / 1048576).toFixed(1);
    show(value === null ? `Downloading game files · ${amount} MB received` : `Downloading game files · ${value}% of current downloads`, value);
  }
  function start() {
    const key = {};
    active.set(key, {loaded: 0, total: 0});
    update();
    return key;
  }
  function advance(key, loaded, total) {
    if (finished || !active.has(key)) return;
    active.set(key, {loaded, total});
    update();
  }
  function end(key) {
    const item = active.get(key);
    if (!item) return;
    batchLoaded += item.loaded;
    batchTotal += item.total || item.loaded;
    active.delete(key);
    update();
  }
  function isGameURL(input) {
    try {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      return url.origin === root.origin && url.pathname.startsWith(root.pathname);
    } catch { return false; }
  }
  const originalFetch = window.fetch;
  const trackedFetch = async function(input, options) {
    if (finished || !isGameURL(input)) return originalFetch.call(this, input, options);
    const key = start();
    try {
      const response = await originalFetch.call(this, input, options);
      if (!response.ok || !response.body || finished) { end(key); return response; }
      // Fetch exposes decoded bytes. A compressed Content-Length is not a useful denominator.
      const length = response.headers.get('Content-Encoding') ? 0 : Number(response.headers.get('Content-Length')) || 0;
      let received = 0;
      advance(key, 0, length);
      const signal = options?.signal === undefined ? (input instanceof Request ? input.signal : null) : options.signal;
      const reader = response.body.getReader();
      let releaseSignal = () => {};
      const abortReason = () => signal.reason ?? new DOMException('Download aborted', 'AbortError');
      const body = new ReadableStream({
        start(controller) {
          if (!signal) return;
          const abort = () => { releaseSignal(); end(key); controller.error(abortReason()); };
          releaseSignal = () => signal.removeEventListener('abort', abort);
          signal.addEventListener('abort', abort, {once:true});
          if (signal.aborted) abort();
        },
        async pull(controller) {
          try {
            const {done, value} = await reader.read();
            if (done) { releaseSignal(); end(key); controller.close(); return; }
            received += value.byteLength;
            advance(key, received, length);
            controller.enqueue(value);
          } catch (error) {
            releaseSignal();
            end(key);
            // Chromium's locked fetch reader can report TypeError after an abort.
            // Preserve the caller's abort reason on the replacement response body.
            controller.error(signal?.aborted ? abortReason() : error);
          }
        },
        cancel(reason) { releaseSignal(); end(key); return reader.cancel(reason); },
      });
      const tracked = new Response(body, {status: response.status, statusText: response.statusText, headers: response.headers});
      // Runtime loaders use response.url to resolve their own dependencies.
      function preserveMetadata(value) {
        for (const name of ['url', 'redirected', 'type']) Object.defineProperty(value, name, {value: response[name]});
        // Chromium converts a JS response-stream error to TypeError in body helpers.
        // Retain native fetch's AbortError while leaving used/locked-body errors alone.
        for (const name of ['arrayBuffer', 'blob', 'formData', 'json', 'text', 'bytes']) {
          if (typeof value[name] !== 'function') continue;
          const consume = value[name].bind(value);
          Object.defineProperty(value, name, {value: (...args) => {
            const available = !value.bodyUsed && !value.body.locked;
            return consume(...args).catch(error => { throw available && signal?.aborted ? abortReason() : error; });
          }});
        }
        const clone = value.clone.bind(value);
        Object.defineProperty(value, 'clone', {value: () => preserveMetadata(clone())});
        return value;
      }
      return preserveMetadata(tracked);
    } catch (error) { end(key); throw error; }
  };
  window.fetch = trackedFetch;

  const originalSend = XMLHttpRequest.prototype.send;
  const trackedSend = function(...args) {
    if (finished) return originalSend.apply(this, args);
    const key = start();
    const progress = event => advance(key, event.loaded, event.lengthComputable ? event.total : 0);
    const complete = () => {
      this.removeEventListener('progress', progress);
      this.removeEventListener('loadend', complete);
      end(key);
    };
    this.addEventListener('progress', progress);
    this.addEventListener('loadend', complete);
    try { return originalSend.apply(this, args); }
    catch (error) { complete(); throw error; }
  };
  XMLHttpRequest.prototype.send = trackedSend;

  function stop() {
    finished = true;
    clearTimeout(pending);
    active.clear();
    if (panel) panel.hidden = true;
    if (window.fetch === trackedFetch) window.fetch = originalFetch;
    if (XMLHttpRequest.prototype.send === trackedSend) XMLHttpRequest.prototype.send = originalSend;
  }
  window.dfgLoading = Object.freeze({
    progress(label, loaded, total) {
      if (typeof label !== 'string' || !Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0 || loaded < 0) return;
      const value = Math.min(99, Math.floor(loaded / total * 100));
      show(`${label} · ${value}%`, value);
    },
  });
  addEventListener('message', event => {
    const source = parent === window ? window : parent;
    // Existing games notify their parent. Also accept our own standalone message.
    if (event.origin !== location.origin || ![source, window].includes(event.source)) return;
    if (['dfg-game-ready', 'dfg-game-error'].includes(event.data?.type)) stop();
  });
  // The parent receives the game's ready/error directly; it tells this adapter to stop too.
  // In a standalone page, the existing parent.postMessage targets this same window.
  addEventListener('pagehide', stop, {once:true});
  function mount() {
    panel = document.createElement('div');
    panel.dataset.gameLoading = '';
    panel.className = 'dfg-loading';
    panel.hidden = finished || parent !== window;
    const label = document.createElement('span');
    label.textContent = last.label;
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.setAttribute('aria-label', 'Game loading progress');
    panel.append(label, bar);
    document.body.append(panel);
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
  else mount();
  paint();
})();
