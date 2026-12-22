/* Shared graphical startup lifecycle. Hosts retain responsibility for game readiness. */
(function (root) {
  'use strict';
  if (root.dfgIntro) return;
  const scriptURL = document.currentScript && document.currentScript.src || location.href;
  const media = new URL('./', scriptURL);
  const minimum = 4000;
  const originalFrame = root.requestAnimationFrame;
  const originalCancel = root.cancelAnimationFrame;
  const requestFrame = originalFrame.bind(root);
  const cancelFrame = originalCancel.bind(root);
  const listeners = [];
  const attached = new WeakSet();
  const heldKeys = new Set();
  const heldPointers = new Set();
  let overlay, image, label, bar, timer, poll;
  let started, gameReady, dismissed, active, completed, padNeutral, padPressed;
  let suppressClick = false;
  const legacyFrames = new Map();
  let legacyGate = false, pausedAt = null, pausedTime = 0;

  // Legacy initialization frames establish real readiness. After that signal,
  // suspend callbacks covered by branding and keep their simulation clock steady.
  function legacyFrame(callback) {
    let token;
    const deliver = now => {
      if (gameReady && active) {
        if (pausedAt === null) pausedAt = now;
        legacyFrames.set(token, requestFrame(deliver));
        return;
      }
      if (pausedAt !== null) { pausedTime += now - pausedAt; pausedAt = null; }
      legacyFrames.delete(token);
      callback(now - pausedTime);
    };
    token = requestFrame(deliver);
    legacyFrames.set(token, token);
    return token;
  }
  function cancelLegacyFrame(token) {
    cancelFrame(legacyFrames.get(token) ?? token);
    legacyFrames.delete(token);
  }
  function teardownLegacyFrames() {
    for (const id of legacyFrames.values()) cancelFrame(id);
    legacyFrames.clear();
    if (root.requestAnimationFrame === legacyFrame) root.requestAnimationFrame = originalFrame;
    if (root.cancelAnimationFrame === cancelLegacyFrame) root.cancelAnimationFrame = originalCancel;
    root.removeEventListener('pagehide', teardownLegacyFrames);
    legacyGate = false;
    pausedAt = null; pausedTime = 0;
  }
  function enableLegacyFrameGate() {
    if (legacyGate) return;
    legacyGate = true;
    root.requestAnimationFrame = legacyFrame;
    root.cancelAnimationFrame = cancelLegacyFrame;
    root.addEventListener('pagehide', teardownLegacyFrames, {once: true});
  }

  function listen(target, type, callback, options) {
    target.addEventListener(type, callback, options);
    listeners.push(() => target.removeEventListener(type, callback, options));
  }
  function removePresentation() {
    clearTimeout(timer);
    cancelFrame(poll);
    while (listeners.length) listeners.pop()();
    if (overlay) overlay.remove();
    overlay = image = label = bar = null;
  }
  function finish(reason) {
    if (!active) return;
    active = false;
    removePresentation();
    if (suppressClick) {
      // Removing the pressed overlay may suppress the browser's synthesized
      // click entirely. A later independent gesture belongs to the game.
      root.addEventListener('pointerdown', nextGesture, true);
      root.addEventListener('keydown', nextGesture, true);
    } else clearClickGuard();
    if (!heldKeys.size) {
      root.removeEventListener('keydown', releaseKeys, true);
      root.removeEventListener('keyup', releaseKeys, true);
    }
    if (reason === 'complete' && !completed) {
      completed = true;
      root.dispatchEvent(new CustomEvent('dfg-intro-complete'));
      if (root.parent !== root) root.parent.postMessage({type: 'dfg-intro-complete'}, location.origin);
    }
  }
  function check() {
    if (active && gameReady && !heldPointers.size && (dismissed || performance.now() - started >= minimum)) finish('complete');
  }
  function skip() { dismissed = true; check(); }
  function consume(event) {
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  }
  function releaseKeys(event) {
    const key = event.code || event.key;
    if (!active && heldKeys.has(key)) {
      consume(event);
      if (event.type === 'keyup') heldKeys.delete(key);
    }
    if (!active && !heldKeys.size) {
      root.removeEventListener('keydown', releaseKeys, true);
      root.removeEventListener('keyup', releaseKeys, true);
    }
  }
  function input(event) {
    if (!active) return;
    // Skip on release: the complete gesture belongs to the intro, never the game.
    consume(event);
    if (event.type === 'keydown') heldKeys.add(event.code || event.key);
    if (event.type === 'keyup') heldKeys.delete(event.code || event.key);
    if (event.type === 'pointerdown') heldPointers.add(event.pointerId);
    if (event.type === 'pointercancel') { heldPointers.delete(event.pointerId); check(); }
    if (event.type === 'pointerup' && heldPointers.has(event.pointerId)) {
      heldPointers.delete(event.pointerId);
      suppressClick = true;
      skip();
    }
    if (event.type === 'keyup' && !['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) skip();
  }
  function click(event) {
    if (active || suppressClick) {
      const skipButton = active && event.target.closest && event.target.closest('[data-dfg-intro-skip]');
      suppressClick = false;
      consume(event);
      if (skipButton) skip();
    }
    if (!active) clearClickGuard();
  }
  function clearClickGuard() {
    suppressClick = false;
    root.removeEventListener('click', click, true);
    root.removeEventListener('pointerdown', nextGesture, true);
    root.removeEventListener('keydown', nextGesture, true);
  }
  function nextGesture() {
    if (!active) clearClickGuard();
  }
  function gamepad() {
    if (!active) return;
    try {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(p => p && p.connected && p.mapping === 'standard') : [];
      const down = pads.some(p => p.buttons.some(b => b.pressed || b.value > .5));
      const neutral = pads.length > 0 && !down && pads.every(p => p.axes.every(a => Math.abs(a) < .25));
      if (!padNeutral) { if (neutral) padNeutral = true; }
      else if (down) padPressed = true;
      else if (padPressed && neutral) { padPressed = false; skip(); }
    } catch (_) { /* Controller access is optional. Keyboard and touch remain usable. */ }
    if (active) poll = requestFrame(gamepad);
  }
  function progress(text, value) {
    if (!active || typeof text !== 'string') return;
    label.textContent = text.slice(0, 200);
    if (Number.isFinite(value) && value >= 0 && value <= 100) bar.value = value;
    else bar.removeAttribute('value');
  }
  function restart() {
    removePresentation();
    clearClickGuard();
    started = performance.now();
    gameReady = completed = padNeutral = padPressed = suppressClick = false;
    heldPointers.clear();
    dismissed = root.matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).get('skip_intro') === '1';
    active = true;
    root.addEventListener('keydown', releaseKeys, true);
    root.addEventListener('keyup', releaseKeys, true);
    overlay = document.createElement('section');
    overlay.dataset.dfgIntro = '';
    overlay.setAttribute('aria-label', 'Darkfield Games startup');
    overlay.innerHTML = '<div class="dfg-intro-content"><img alt="Darkfield Games" draggable="false"><span class="dfg-intro-name">Darkfield Games</span><p data-dfg-intro-status role="status" aria-live="polite">Loading game…</p><progress max="100" aria-label="Game loading progress"></progress><button type="button" data-dfg-intro-skip>Skip intro</button></div>';
    image = overlay.querySelector('img');
    label = overlay.querySelector('[data-dfg-intro-status]');
    bar = overlay.querySelector('progress');
    image.src = new URL(root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'poster.png' : 'intro.gif', media).href;
    image.addEventListener('error', () => {
      if (!image) return;
      if (!image.src.endsWith('/poster.png')) image.src = new URL('poster.png', media).href;
      else image.hidden = true;
    });
    (document.body || document.documentElement).append(overlay);
    for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'mousedown', 'mouseup']) listen(root, type, input, {capture: true, passive: false});
    // Keep the click guard for the click synthesized after a skip pointerup.
    root.addEventListener('click', click, true);
    listen(root, 'pagehide', () => finish('destroy'), {once: true});
    listen(root, 'error', event => {
      if (event.target && event.target.tagName === 'SCRIPT' && event.target.src !== scriptURL) finish('error');
    }, true);
    timer = setTimeout(check, minimum);
    poll = requestFrame(gamepad);
    root.dispatchEvent(new CustomEvent('dfg-intro-start'));
  }
  function attachModule(mod, options) {
    if (!mod || attached.has(mod)) return mod;
    attached.add(mod);
    options = options || {};
    const initialized = mod.onRuntimeInitialized;
    const aborted = mod.onAbort;
    const status = mod.setStatus;
    mod.onRuntimeInitialized = function () {
      try {
        if (initialized) initialized.apply(this, arguments);
        if (!options.manualReady) { gameReady = true; check(); }
      } catch (error) { finish('error'); throw error; }
    };
    mod.onAbort = function () {
      finish('error');
      if (aborted) return aborted.apply(this, arguments);
    };
    mod.setStatus = function (text) {
      if (status) status.apply(this, arguments);
      // Emscripten status strings may describe dependencies, not measured bytes.
      if (text) progress(text, null);
    };
    if (mod.calledRun && !options.manualReady) { gameReady = true; check(); }
    return mod;
  }
  root.dfgIntro = Object.freeze({
    blocking: () => active,
    ready() { gameReady = true; check(); },
    fail() { finish('error'); },
    progress, attachModule, skip, restart, enableLegacyFrameGate,
    destroy() {
      finish('destroy'); clearClickGuard();
      heldKeys.clear();
      root.removeEventListener('keydown', releaseKeys, true);
      root.removeEventListener('keyup', releaseKeys, true);
      teardownLegacyFrames();
    },
  });
  restart();
})(window);
