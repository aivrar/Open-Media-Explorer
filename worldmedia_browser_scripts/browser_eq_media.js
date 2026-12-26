
(() => {
  if (window.__wmBrowserEq) return;
  const jsonStringify = JSON.stringify;
  // Null-prototype payloads: a page-defined Object.prototype.toJSON can never rewrite what we serialize.
  const objAssign = Object.assign;
  const objCreate = Object.create;
  const objSetProto = Object.setPrototypeOf;
  const bare = (fields) => objAssign(objCreate(null), fields);
  const bareList = (list) => objSetProto(list, null);
  const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const TYPES = [
    'lowshelf', 'peaking', 'peaking', 'peaking', 'peaking',
    'peaking', 'peaking', 'peaking', 'peaking', 'highshelf',
  ];
  const DEFAULT_Q = [1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, 1];
  const PASS_STAGE_COUNT = 4;
  const PASS_SLOPES = [12, 24, 48];
  const PASS_Q_DB = {
    12: [Math.SQRT1_2].map((q) => 20 * Math.log10(q)),
    24: [0.54119610, 1.30656296].map((q) => 20 * Math.log10(q)),
    48: [0.50979558, 0.60134489, 0.89997622, 2.56291545].map((q) => 20 * Math.log10(q)),
  };

  let curve = { preamp: 0, bands: Array(10).fill(0), q: [...DEFAULT_Q], highPassHz: 0, lowPassHz: 0, passSlope: 12, bypassed: true };
  let ctx = null;
  let preamp = null;
  let highPassStages = [];
  let lowPassStages = [];
  let filters = [];
  const hooked = new WeakMap();
  const sourceEntries = new Set(); // { elRef, node, bypassed }
  const pendingEme = new WeakSet();
  let pageUsesEme = false;
  const isDrmPlatform = /(^|\.)(tubitv\.com|pluto\.tv|netflix\.com|hulu\.com|disneyplus\.com|max\.com|peacocktv\.com|primevideo\.com|paramountplus\.com)$/i.test(location.hostname || '');

  // Track EME/DRM capability early so recycled blob: <video> elements on DRM platforms
  // (which play clear pre-rolls before calling setMediaKeys) are never hooked into Web Audio.
  try {
    if (navigator.requestMediaKeySystemAccess) {
      const origReqEme = navigator.requestMediaKeySystemAccess.bind(navigator);
      navigator.requestMediaKeySystemAccess = function wmReqEme(...args) {
        pageUsesEme = true;
        return origReqEme(...args);
      };
    }
  } catch (_) {}
  try {
    const origSetMediaKeys = HTMLMediaElement.prototype.setMediaKeys;
    if (typeof origSetMediaKeys === 'function') {
      HTMLMediaElement.prototype.setMediaKeys = function wmSetMediaKeys(keys) {
        if (keys) {
          pageUsesEme = true;
          pendingEme.add(this);
        }
        return origSetMediaKeys.call(this, keys);
      };
    }
  } catch (_) {}
  window.addEventListener('encrypted', (event) => {
    pageUsesEme = true;
    if (event?.target) pendingEme.add(event.target);
  }, true);

  // SomaFM Icecast servers send Access-Control-Allow-Origin: *, so enabling
  // crossOrigin='anonymous' on somafm.com <audio> before load unlocks full 10-band EQ,
  // and widening .container fixes SomaFM's narrow 525px popup layout on desktop.
  const isSomaFm = /(^|\.)somafm\.com$/i.test(location.hostname || '');
  if (isSomaFm) {
    const ensureSomaLayout = () => {
      if (document.getElementById('wm-soma-desktop-fix')) return;
      const parent = document.head || document.documentElement;
      if (!parent) return;
      const style = document.createElement('style');
      style.id = 'wm-soma-desktop-fix';
      style.textContent = [
        'body { min-height: 100vh; }',
        '.container { max-width: min(1080px, 96vw) !important; width: 96% !important; margin-inline: auto !important; }',
      ].join('\n');
      parent.appendChild(style);
    };
    const ensureSomaCors = (el) => {
      if (!el || el.tagName !== 'AUDIO' || el.crossOrigin) return;
      // Only set crossOrigin before the element begins loading a network stream.
      if (el.readyState > 0 || el.currentSrc) return;
      try { el.crossOrigin = 'anonymous'; } catch (_) {}
    };
    try {
      const origCreate = document.createElement.bind(document);
      document.createElement = function wmCreateEl(tag, opts) {
        const el = origCreate(tag, opts);
        if (String(tag || '').toLowerCase() === 'audio') ensureSomaCors(el);
        return el;
      };
    } catch (_) {}
    try {
      const OrigAudio = window.Audio;
      if (typeof OrigAudio === 'function') {
        window.Audio = function wmSomaAudio(src) {
          const el = new OrigAudio();
          ensureSomaCors(el);
          if (src !== undefined) el.src = src;
          return el;
        };
        window.Audio.prototype = OrigAudio.prototype;
      }
    } catch (_) {}
    try {
      const origLoad = HTMLMediaElement.prototype.load;
      if (typeof origLoad === 'function') {
        HTMLMediaElement.prototype.load = function wmSomaLoad(...args) {
          ensureSomaCors(this);
          return origLoad.apply(this, args);
        };
      }
    } catch (_) {}
    const mo = new MutationObserver(() => {
      ensureSomaLayout();
      for (const a of document.querySelectorAll('audio')) ensureSomaCors(a);
    });
    const startObs = () => {
      ensureSomaLayout();
      for (const a of document.querySelectorAll('audio')) ensureSomaCors(a);
      if (document.documentElement) mo.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObs, { once: true });
    } else {
      startObs();
    }
  }

  // Track all HTMLMediaElements (including detached new Audio() instances)
  // so bottom-bar Pause/Play/Stop and two-way Volume/Mute work across every site.
  const trackedRefs = new Set();
  const trackedWeak = new WeakSet();
  const volAppliedWeak = new WeakSet();
  const handledVolEvents = new WeakSet();
  let lastActiveRef = null;
  let lastPausedRef = null;
  let appVolPct = null;
  let appMuted = null;
  let videoFlipped = false;
  let applyingUntil = 0;
  let lastAppliedAt = 0;
  let lastUserInputAt = 0;
  let lastEnforcedAt = 0;
  let lastAppliedHref = '';
  let pageVolSeq = 0;
  let pageVolPct = null;
  let pageMuted = null;

  const isYouTubeHost = /(^|\.)(youtube\.com|youtu\.be)$/i.test(location.hostname || '');

  function clampPct(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(100, Math.round(num)));
  }

  function getYouTubePlayer() {
    if (!isYouTubeHost) return null;
    for (const sel of ['#movie_player', '#shorts-player', '.html5-video-player']) {
      try {
        const el = document.querySelector(sel);
        if (el && typeof el.getVolume === 'function' && typeof el.setVolume === 'function') {
          return el;
        }
      } catch (_) {}
    }
    return null;
  }

  function isInsideYouTubePlayer(el, ytPlayer) {
    if (!el || !ytPlayer || typeof ytPlayer.contains !== 'function') return false;
    try { return ytPlayer.contains(el); } catch (_) { return false; }
  }

  function isPrimerSrc(el) {
    if (el?.srcObject) return false;
    const src = String(el?.currentSrc || el?.getAttribute?.('src') || (el?.tagName === 'AUDIO' ? el?.src : '') || '').trim();
    if (!src || src.startsWith('data:')) return true;
    if (/1-second-of-silence|silence\.mp3|silent\.mp3|blank\.mp3/i.test(src)) return true;
    if (Number.isFinite(el?.duration) && el.duration > 0 && el.duration < 2.5) return true;
    return false;
  }

  function readElementVolume(el) {
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer && (!el || isInsideYouTubePlayer(el, ytPlayer))) {
      try {
        const vol = clampPct(ytPlayer.getVolume());
        const muted = typeof ytPlayer.isMuted === 'function'
          ? Boolean(ytPlayer.isMuted())
          : Boolean(el?.muted);
        if (vol !== null) return bare({ volume: vol, muted });
      } catch (_) {}
    }
    if (!el) return null;
    const vol = clampPct(Number(el.volume) * 100);
    if (vol === null) return null;
    return bare({ volume: vol, muted: Boolean(el.muted) });
  }

  function applyAppVolumeToElement(el) {
    if (appVolPct === null && appMuted === null) return;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer && (!el || isInsideYouTubePlayer(el, ytPlayer))) {
      try {
        if (appVolPct !== null) {
          const curVol = clampPct(ytPlayer.getVolume());
          const wasMuted = typeof ytPlayer.isMuted === 'function' ? Boolean(ytPlayer.isMuted()) : false;
          if (curVol !== appVolPct) ytPlayer.setVolume(appVolPct);
          if (appMuted === true && typeof ytPlayer.mute === 'function') {
            ytPlayer.mute();
          } else if (appMuted === false && typeof ytPlayer.unMute === 'function' && wasMuted) {
            ytPlayer.unMute();
          } else if (appMuted === null && wasMuted && typeof ytPlayer.mute === 'function') {
            // Preserve mute state if ytPlayer.setVolume() auto-unmuted while muted.
            ytPlayer.mute();
          }
        } else if (appMuted === true && typeof ytPlayer.mute === 'function') {
          ytPlayer.mute();
        } else if (appMuted === false && typeof ytPlayer.unMute === 'function') {
          ytPlayer.unMute();
        }
        if (el) volAppliedWeak.add(el);
        lastAppliedHref = String(location.href || '');
        return;
      } catch (_) {}
    }
    if (!el || isPrimerSrc(el)) return;
    try {
      if (appVolPct !== null) {
        const targetVol = appVolPct / 100;
        if (Math.abs(Number(el.volume) - targetVol) > 0.005) el.volume = targetVol;
      }
      if (appMuted !== null && Boolean(el.muted) !== appMuted) {
        el.muted = appMuted;
      }
      volAppliedWeak.add(el);
      lastAppliedHref = String(location.href || '');
    } catch (_) {}
  }

  function onVolumeChange(event) {
    if (!event || handledVolEvents.has(event)) return;
    handledVolEvents.add(event);
    const target = event.target;
    if (!target || (target.tagName !== 'VIDEO' && target.tagName !== 'AUDIO')) return;
    if (isPrimerSrc(target)) return;
    const now = Date.now();
    const hasTrustedPostApplyGesture = lastUserInputAt > lastAppliedAt && (now - lastUserInputAt) <= 1200;
    if (now <= applyingUntil && !hasTrustedPostApplyGesture) return;
    const snap = readElementVolume(target);
    if (!snap || snap.volume === null) return;
    const isUserGesture = (now - lastUserInputAt) <= 1200;
    if (isUserGesture) {
      const refVol = pageVolPct !== null ? pageVolPct : appVolPct;
      const volChanged = refVol === null || snap.volume !== refVol;
      const refMuted = pageMuted !== null ? pageMuted : appMuted;
      const muteChanged = refMuted !== null ? (snap.muted !== refMuted) : (snap.muted === true);
      if (volChanged || muteChanged) {
        appVolPct = snap.volume;
        pageVolPct = snap.volume;
        appMuted = snap.muted;
        pageMuted = snap.muted;
        pageVolSeq += 1;
        volAppliedWeak.add(target);
        lastAppliedHref = String(location.href || '');
      }
      return;
    }
    // No recent user input in the page: prevent site startup cookies/ads from hijacking app volume.
    if (appVolPct !== null && Math.abs(snap.volume - appVolPct) >= 2 && (now - lastEnforcedAt) > 200) {
      lastEnforcedAt = now;
      applyAppVolumeToElement(target);
    }
  }

  function trackElement(el) {
    if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return;
    if (!trackedWeak.has(el)) {
      trackedWeak.add(el);
      if (typeof WeakRef === 'function') trackedRefs.add(new WeakRef(el));
      try { el.addEventListener('volumechange', onVolumeChange); } catch (_) {}
    }
    if (!isPrimerSrc(el) && typeof WeakRef === 'function') {
      lastActiveRef = new WeakRef(el);
      if (!el.paused) lastPausedRef = null;
    }
  }

  function setVolume(pct) {
    const level = clampPct(pct);
    if (level === null) return getVolumeState();
    appVolPct = level;
    pageVolPct = level;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer) {
      try {
        const wasMuted = typeof ytPlayer.isMuted === 'function' ? Boolean(ytPlayer.isMuted()) : false;
        ytPlayer.setVolume(level);
        if ((appMuted === true || (appMuted === null && wasMuted)) && typeof ytPlayer.mute === 'function') {
          ytPlayer.mute();
        }
      } catch (_) {}
    }
    const targetVol = level / 100;
    for (const el of collectAllMedia()) {
      if (ytPlayer && isInsideYouTubePlayer(el, ytPlayer)) {
        volAppliedWeak.add(el);
        continue;
      }
      if (isPrimerSrc(el)) continue;
      try {
        if (Math.abs(Number(el.volume) - targetVol) > 0.005) el.volume = targetVol;
        volAppliedWeak.add(el);
      } catch (_) {}
    }
    lastAppliedHref = String(location.href || '');
    return getVolumeState();
  }

  // CSS does not cross a shadow boundary or an iframe document.
  function visitMediaRoots(root, visit, seen = new Set()) {
    if (!root || seen.has(root)) return;
    seen.add(root);
    if (root.nodeType !== 1) visit(root);
    const inspect = (el) => {
      if (el.shadowRoot) {
        bindRootMediaEvents(el.shadowRoot);
        visitMediaRoots(el.shadowRoot, visit, seen);
      }
      if (el.tagName !== 'IFRAME') return;
      if (!watchedFrames.has(el)) {
        el.addEventListener?.('load', onFrameLoad);
        watchedFrames.add(el);
      }
      let child;
      try {
        child = el.contentDocument;
        if (child) instrumentWindow(el.contentWindow);
      } catch (_) { return; }
      if (child) visitMediaRoots(child, visit, seen);
    };
    if (root.nodeType === 1) inspect(root);
    for (const el of root.querySelectorAll('*')) inspect(el);
  }

  const trackedShadowRoots = new Set();
  const observedRoots = new WeakSet();

  function visitAllRoots(visit) {
    const seen = new Set();
    visitMediaRoots(document, visit, seen);
    for (const ref of trackedShadowRoots) {
      const root = ref.deref();
      if (!root) trackedShadowRoots.delete(ref);
      else if (root.host?.isConnected !== false) visitMediaRoots(root, visit, seen);
    }
  }

  const flipStyleId = 'wm-browser-video-flip';
  const flipRule = 'video { scale: -1 1 !important; }';
  const flipRoots = new Set();
  const watchedFrames = new WeakSet();
  const instrumentedWindows = new WeakSet();
  const mediaBoundRoots = new WeakSet();
  let flipObserver = null;

  function styleFlipRoot(root) {
    const doc = root.ownerDocument || root;
    const parent = root === doc ? doc.head || doc.documentElement : root;
    if (!parent) {
      doc.addEventListener('DOMContentLoaded', applyVideoFlip, { once: true });
      return;
    }
    flipRoots.add(root);
    let style = root.getElementById(flipStyleId);
    if (!style) {
      style = doc.createElement('style');
      style.id = flipStyleId;
      style.textContent = flipRule;
      parent.appendChild(style);
    } else if (style.textContent !== flipRule) {
      style.textContent = flipRule;
    }
    if (flipObserver && !observedRoots.has(root)) {
      flipObserver.observe(root.documentElement || root, { childList: true, subtree: true });
      observedRoots.add(root);
    }
  }

  function bindRootMediaEvents(root) {
    if (!root || mediaBoundRoots.has(root) || typeof root.addEventListener !== 'function') return;
    mediaBoundRoots.add(root);
    for (const type of ['play', 'playing', 'loadedmetadata']) root.addEventListener(type, onMediaEvent, true);
    root.addEventListener('volumechange', onVolumeChange, true);
  }

  function instrumentWindow(win) {
    if (!win) return;
    try {
      // A frame's WindowProxy survives navigation, but its document and Element change.
      if (instrumentedWindows.has(win) && (win === window || mediaBoundRoots.has(win.document))) return;
      instrumentedWindows.add(win);
      if (win !== window) bindRootMediaEvents(win.document);
      const options = { capture: true, passive: true };
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click', 'keydown']) {
        win.addEventListener?.(type, markUserInput, options);
      }
      win.addEventListener?.('pointerdown', resumeCtxIfHooked, options);
      win.addEventListener?.('keydown', resumeCtxIfHooked, options);
      const proto = win.Element?.prototype;
      const original = proto?.attachShadow;
      if (typeof original !== 'function') return;
      // attachShadow on an existing host produces no childList mutation.
      proto.attachShadow = function wmAttachShadow(init) {
        const root = original.apply(this, arguments);
        try {
          if (init?.mode === 'open' && root) {
            if (typeof WeakRef === 'function') trackedShadowRoots.add(new WeakRef(root));
            bindRootMediaEvents(root);
            if (videoFlipped) styleFlipRoot(root);
          }
        } catch (_) {} // Never break the site's component construction.
        return root;
      };
    } catch (_) {} // A frame may have navigated across origins.
  }

  function onFrameLoad() {
    instrumentWindow(this.contentWindow);
    if (videoFlipped) applyVideoFlip();
  }

  function onFlipMutations(records) {
    if (!videoFlipped) return;
    // Only inspect affected scopes and newly inserted subtrees on busy pages.
    const scopes = new Set();
    for (const record of records) {
      scopes.add(record.target.getRootNode());
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.id !== flipStyleId) {
          visitMediaRoots(node, styleFlipRoot);
        }
      }
    }
    for (const root of scopes) {
      if (flipRoots.has(root)) styleFlipRoot(root);
    }
    for (const root of flipRoots) {
      if (root.host?.isConnected === false || (root !== document && root.nodeType === 9 && !root.defaultView)) {
        root.getElementById(flipStyleId)?.remove();
        observedRoots.delete(root);
        flipRoots.delete(root);
      }
    }
  }

  function applyVideoFlip() {
    if (!videoFlipped) {
      flipObserver?.disconnect();
      flipObserver = null;
      visitAllRoots(root => flipRoots.add(root));
      for (const root of flipRoots) {
        observedRoots.delete(root);
        root.getElementById(flipStyleId)?.remove();
      }
      flipRoots.clear();
      return;
    }
    if (!flipObserver && typeof MutationObserver === 'function') {
      flipObserver = new MutationObserver(onFlipMutations);
    }
    visitAllRoots(styleFlipRoot);
  }

  function setVideoFlip(flipped) {
    const previous = videoFlipped;
    videoFlipped = Boolean(flipped);
    try {
      applyVideoFlip();
      return videoFlipped;
    } catch (error) {
      // Undo any scopes styled before the failure and report it to WebView.
      videoFlipped = previous;
      try { applyVideoFlip(); } catch (_) {}
      throw error;
    }
  }

  function setMuted(muted) {
    const want = Boolean(muted);
    appMuted = want;
    pageMuted = want;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer) {
      try {
        if (want && typeof ytPlayer.mute === 'function') ytPlayer.mute();
        else if (!want && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch (_) {}
    }
    for (const el of collectAllMedia()) {
      if (ytPlayer && isInsideYouTubePlayer(el, ytPlayer)) continue;
      if (isPrimerSrc(el)) continue;
      try { el.muted = want; } catch (_) {}
    }
    return getVolumeState();
  }

  function isVisualVideo(el) {
    return Boolean(el && el.tagName === 'VIDEO' && !el.ended && !isPrimerSrc(el)
      && Number(el.videoWidth) > 0 && Number(el.videoHeight) > 0);
  }

  function hasActiveVideo(primary, media) {
    if (primary) return isVisualVideo(primary);
    return media.some(el => !el.paused && isVisualVideo(el));
  }

  function pickPrimaryMedia(all) {
    const isUsable = (el) => Boolean(
      el
      && (el.tagName === 'VIDEO' || el.tagName === 'AUDIO')
      && !isPrimerSrc(el)
      && (Boolean(el.srcObject) || el.readyState !== 0 || Number(el.currentTime) > 0)
    );
    const derefUsable = (ref) => {
      const el = ref && typeof ref.deref === 'function' ? ref.deref() : null;
      return isUsable(el) ? el : null;
    };
    const videoArea = (el) => {
      if (!el || el.tagName !== 'VIDEO' || typeof el.getBoundingClientRect !== 'function') return 0;
      try {
        const rect = el.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) return rect.width * rect.height;
      } catch (_) {}
      return 0;
    };
    const candidates = all.filter(isUsable);
    const playing = candidates.filter((el) => !el.paused && !el.ended);
    if (playing.length > 0) {
      const active = derefUsable(lastActiveRef);
      if (active && !active.paused && !active.ended) return active;
      let bestVideo = null;
      let bestArea = -1;
      for (const el of playing) {
        if (el.tagName !== 'VIDEO') continue;
        const area = videoArea(el);
        if (bestVideo === null || area > bestArea) {
          bestVideo = el;
          bestArea = area;
        }
      }
      if (bestVideo) return bestVideo;
      return playing[0];
    }
    const hasProgressOrMeta = (el) => Boolean(
      el && (el.readyState >= 1 || Number(el.duration) > 0 || Number(el.currentTime) > 0)
    );
    const pausedRef = derefUsable(lastPausedRef);
    if (hasProgressOrMeta(pausedRef)) return pausedRef;
    const activeRef = derefUsable(lastActiveRef);
    if (hasProgressOrMeta(activeRef)) return activeRef;
    let bestReady = null;
    let bestReadyArea = -1;
    for (const el of candidates) {
      if (!(el.readyState >= 1 || Number(el.duration) > 0)) continue;
      const area = el.tagName === 'VIDEO' ? videoArea(el) : -1;
      if (bestReady === null || (el.tagName === 'VIDEO' && (bestReady.tagName !== 'VIDEO' || area > bestReadyArea))) {
        bestReady = el;
        bestReadyArea = area;
      }
    }
    return bestReady;
  }

  function playbackTarget() {
    const media = collectAllMedia();
    const el = pickPrimaryMedia(media);
    const player = getYouTubePlayer();
    const ytPlayer = !el || isInsideYouTubePlayer(el, player) ? player : null;
    return { media, el, ytPlayer };
  }

  function getPlaybackState() {
    const { media, el, ytPlayer } = playbackTarget();
    const hasVideo = hasActiveVideo(el, media);
    if (
      ytPlayer
      && typeof ytPlayer.getCurrentTime === 'function'
      && typeof ytPlayer.getDuration === 'function'
    ) {
      try {
        const pos = Number(ytPlayer.getCurrentTime());
        const dur = Number(ytPlayer.getDuration());
        const videoData = typeof ytPlayer.getVideoData === 'function' ? ytPlayer.getVideoData() : null;
        const rawState = typeof ytPlayer.getPlayerState === 'function' ? Number(ytPlayer.getPlayerState()) : NaN;
        const playerState = Number.isFinite(rawState) ? rawState : null;
        const video = el;
        const unstarted = (playerState === -1 || playerState === 5)
          && !(Number.isFinite(dur) && dur > 0)
          && (!video || video.paused || video.ended);
        if (!unstarted) {
          const isLive = Boolean(videoData && videoData.isLive)
            || !Number.isFinite(dur)
            || (dur <= 0 && (playerState === 1 || Boolean(video && !video.paused && !video.ended)));
          const hasFiniteDur = !isLive && Number.isFinite(dur) && dur > 0;
          const paused = playerState !== null
            ? (playerState !== 1)
            : Boolean(!video || video.paused || video.ended);
          const rawRate = typeof ytPlayer.getPlaybackRate === 'function'
            ? Number(ytPlayer.getPlaybackRate())
            : Number(video?.playbackRate);
          const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
          const safePos = Number.isFinite(pos) && pos >= 0
            ? (hasFiniteDur ? Math.min(pos, dur) : pos)
            : 0;
          if (hasFiniteDur) {
            return bare({
              position: safePos,
              duration: dur,
              paused,
              live: false,
              seekable: true,
              hasVideo,
              rate,
            });
          }
          if (isLive) {
            return bare({
              position: safePos,
              duration: 0,
              paused,
              live: true,
              seekable: false,
              hasVideo,
              rate,
            });
          }
        }
      } catch (_) {}
    }

    if (!el) return null;
    const rawDur = Number(el.duration);
    const rawPos = Number(el.currentTime);
    const hasFiniteDur = Number.isFinite(rawDur) && rawDur > 0;
    const seekableRanges = Boolean(el.seekable && el.seekable.length > 0);
    const isLive = rawDur === Infinity || (!hasFiniteDur && !el.paused && !el.ended);
    const seekable = !isLive && hasFiniteDur && (!el.seekable || seekableRanges);
    const position = Number.isFinite(rawPos) && rawPos >= 0
      ? (hasFiniteDur ? Math.min(rawPos, rawDur) : rawPos)
      : 0;
    const duration = hasFiniteDur && !isLive ? rawDur : 0;
    const paused = Boolean(el.paused || el.ended);
    const rawRate = Number(el.playbackRate);
    const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
    return bare({ position, duration, paused, live: isLive, seekable, hasVideo, rate });
  }

  function getPlaybackStateJson() {
    return jsonStringify(getPlaybackState());
  }

  function seekTo(seconds) {
    const raw = Number(seconds);
    if (!Number.isFinite(raw) || raw < 0) return null;
    const { el, ytPlayer } = playbackTarget();
    if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
      try {
        const dur = Number(typeof ytPlayer.getDuration === 'function' ? ytPlayer.getDuration() : 0);
        const videoData = typeof ytPlayer.getVideoData === 'function' ? ytPlayer.getVideoData() : null;
        const isLive = Boolean(videoData && videoData.isLive);
        if (isLive) return null;
        if (Number.isFinite(dur) && dur > 0) {
          const target = Math.max(0, Math.min(dur, raw));
          ytPlayer.seekTo(target, true);
          return getPlaybackStateJson();
        }
      } catch (_) {}
    }
    if (!el || el.seekable?.length === 0 || el.duration === Infinity) return null;
    let minT = 0;
    let maxT = null;
    try {
      if (el.seekable && el.seekable.length > 0) {
        const s0 = Number(el.seekable.start(0));
        const eLast = Number(el.seekable.end(el.seekable.length - 1));
        if (Number.isFinite(s0) && s0 >= 0) minT = s0;
        if (Number.isFinite(eLast) && eLast > minT) maxT = eLast;
      }
    } catch (_) {}
    if (maxT === null) {
      const dur = Number(el.duration);
      if (Number.isFinite(dur) && dur > 0) maxT = dur;
    }
    if (maxT === null) return null;
    const target = Math.max(minT, Math.min(maxT, raw));
    try { el.currentTime = target; } catch (_) {}
    return getPlaybackStateJson();
  }

  function getVolumeState() {
    return bare({ seq: pageVolSeq, volume: pageVolPct, muted: pageMuted, playback: getPlaybackState() });
  }

  function getVolumeStateJson() {
    return jsonStringify(getVolumeState());
  }

  function collectAllMedia() {
    const out = new Set(collectLightMedia());
    visitAllRoots(root => {
      if (root === document) return;
      for (const el of root.querySelectorAll('video, audio')) out.add(el);
    });
    return Array.from(out);
  }

  try {
    const origPlay = HTMLMediaElement.prototype.play;
    if (typeof origPlay === 'function') {
      HTMLMediaElement.prototype.play = function wmTrackedPlay(...args) {
        try {
          trackElement(this);
          const href = String(location.href || '');
          if (appVolPct !== null && (!volAppliedWeak.has(this) || (lastAppliedHref && href !== lastAppliedHref))) {
            applyAppVolumeToElement(this);
          }
          // Defer hooking blob: <video> until 'playing' so async setMediaKeys() (DRM/EME) runs first.
          const src = String(this.currentSrc || this.getAttribute?.('src') || '').trim();
          if (!(this.tagName === 'VIDEO' && src.startsWith('blob:'))) {
            hookElement(this);
          }
          if (ctx && ctx.state === 'suspended' && !isFlatBypassed(curve)) {
            ctx.resume().catch(() => {});
          }
        } catch (_) {}
        return origPlay.apply(this, args);
      };
    }
  } catch (_) {}

  function pauseAll() {
    let paused = 0;
    for (const el of collectAllMedia()) {
      try {
        if (!el.paused) {
          if (!isPrimerSrc(el) && typeof WeakRef === 'function') {
            lastPausedRef = new WeakRef(el);
            lastActiveRef = lastPausedRef;
          }
          el.pause();
          paused += 1;
        }
      } catch (_) {}
    }
    return paused;
  }

  function resumeLast() {
    const pickValid = (ref) => {
      const el = ref && typeof ref.deref === 'function' ? ref.deref() : null;
      if (!el || isPrimerSrc(el)) return null;
      return el;
    };
    const all = collectAllMedia();
    const target = pickValid(lastPausedRef)
      || pickValid(lastActiveRef)
      || all.find((el) => el.paused && !isPrimerSrc(el) && el.readyState >= 1)
      || all.find((el) => el.paused && !isPrimerSrc(el));
    if (target) {
      try {
        const res = target.play();
        if (res && typeof res.catch === 'function') res.catch(() => {});
        return 1;
      } catch (_) {}
    }
    return 0;
  }

  function normalizePassSlope(raw) {
    if (typeof raw === 'boolean') return 12;
    const num = Number(raw);
    return PASS_SLOPES.includes(num) ? num : 12;
  }

  function clampCutoff(raw, lo, hi) {
    if (typeof raw === 'boolean') return 0;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.round(Math.max(lo, Math.min(hi, num)));
  }

  function isFlatBypassed(c) {
    if (!c || c.bypassed === true) return true;
    if ((Number(c.highPassHz) || 0) > 0 || (Number(c.lowPassHz) || 0) > 0) return false;
    const pre = Math.abs(Number(c.preamp) || 0);
    if (pre >= 0.05) return false;
    const bands = Array.isArray(c.bands) ? c.bands : [];
    return bands.every((g) => Math.abs(Number(g) || 0) < 0.05);
  }

  function ensureGraph() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    preamp = ctx.createGain();
    const makePassStage = (defaultHz) => {
      const node = ctx.createBiquadFilter();
      node.type = 'peaking';
      node.frequency.value = defaultHz;
      node.Q.value = 1;
      node.gain.value = 0;
      return node;
    };
    highPassStages = Array.from({ length: PASS_STAGE_COUNT }, () => makePassStage(20));
    lowPassStages = Array.from({ length: PASS_STAGE_COUNT }, () => makePassStage(20000));
    filters = FREQS.map((freq, idx) => {
      const node = ctx.createBiquadFilter();
      node.type = TYPES[idx];
      node.frequency.value = freq;
      node.Q.value = DEFAULT_Q[idx];
      node.gain.value = 0;
      return node;
    });
    let prev = preamp;
    for (const node of [...highPassStages, ...lowPassStages, ...filters]) {
      prev.connect(node);
      prev = node;
    }
    prev.connect(ctx.destination);
    return ctx;
  }

  function isSafeElement(el, { fromPlaying = false } = {}) {
    if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return false;
    if (el.mediaKeys || pendingEme.has(el)) return false;
    if (el.tagName === 'VIDEO' && (isDrmPlatform || pageUsesEme)) return false;
    if (isPrimerSrc(el)) return false;
    const src = String(el.currentSrc || el.getAttribute('src') || '').trim();
    if (!src) return false;
    // Only hook MSE blob: streams or explicitly CORS-enabled media elements.
    if (src.startsWith('blob:')) {
      if (el.tagName === 'VIDEO' && !fromPlaying && el.readyState < 3) return false;
      return true;
    }
    return Boolean(el.crossOrigin);
  }

  function pruneSources() {
    for (const entry of Array.from(sourceEntries)) {
      const el = entry.elRef ? entry.elRef.deref() : null;
      if (!el) {
        try { entry.node.disconnect(); } catch (_) {}
        sourceEntries.delete(entry);
      }
    }
  }

  function routeEntry(entry, force = false) {
    if (!ctx || !preamp) return;
    const wantBypass = isFlatBypassed(curve);
    if (!force && entry.bypassed === wantBypass) return;
    try { entry.node.disconnect(); } catch (_) {}
    if (wantBypass) {
      entry.node.connect(ctx.destination);
    } else {
      entry.node.connect(preamp);
    }
    entry.bypassed = wantBypass;
  }

  function hookElement(el, opts = {}) {
    if (!el || hooked.has(el)) return;
    if (isFlatBypassed(curve)) return;
    if (!isSafeElement(el, opts)) return;
    const audioCtx = ensureGraph();
    if (!audioCtx) return;
    try {
      const srcNode = audioCtx.createMediaElementSource(el);
      const entry = {
        elRef: typeof WeakRef === 'function' ? new WeakRef(el) : null,
        node: srcNode,
        bypassed: null,
      };
      hooked.set(el, entry);
      sourceEntries.add(entry);
      routeEntry(entry, true);
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    } catch (_) {
      // Element already owned by site's own Web Audio graph or unsupported.
    }
  }

  function resumeCtxIfHooked() {
    if (ctx && ctx.state === 'suspended' && sourceEntries.size > 0) {
      ctx.resume().catch(() => {});
    }
  }

  function applyPassStages(stages, activeType, hz, slope, defaultHz, now) {
    if (!Array.isArray(stages)) return;
    const qList = hz > 0 ? (PASS_Q_DB[slope] || PASS_Q_DB[12]) : [];
    for (let i = 0; i < stages.length; i += 1) {
      const node = stages[i];
      if (!node) continue;
      if (i < qList.length) {
        const qDb = qList[i];
        if (node.type !== activeType) {
          node.frequency.setValueAtTime(hz, now);
          node.Q.setValueAtTime(qDb, now);
          node.gain.setValueAtTime(0, now);
          node.type = activeType;
        } else {
          node.frequency.setTargetAtTime(hz, now, 0.015);
          node.Q.setTargetAtTime(qDb, now, 0.015);
        }
      } else {
        if (node.type !== 'peaking') node.type = 'peaking';
        node.gain.setValueAtTime(0, now);
        node.Q.setValueAtTime(1, now);
        node.frequency.setValueAtTime(defaultHz, now);
      }
    }
  }

  function applyParams() {
    if (!ctx || !preamp || filters.length !== 10) return;
    pruneSources();
    const now = ctx.currentTime;
    const gain = Math.pow(10, Number(curve.preamp || 0) / 20);
    preamp.gain.setTargetAtTime(gain, now, 0.015);
    applyPassStages(highPassStages, 'highpass', Number(curve.highPassHz) || 0, curve.passSlope, 20, now);
    applyPassStages(lowPassStages, 'lowpass', Number(curve.lowPassHz) || 0, curve.passSlope, 20000, now);
    for (let i = 0; i < 10; i += 1) {
      const g = Number(curve.bands?.[i] || 0);
      const q = Number(curve.q?.[i] || DEFAULT_Q[i]);
      filters[i].gain.setTargetAtTime(g, now, 0.015);
      filters[i].Q.setTargetAtTime(q, now, 0.015);
    }
    for (const entry of sourceEntries) routeEntry(entry, false);
    resumeCtxIfHooked();
  }

  function collectLightMedia() {
    const out = new Set(document.querySelectorAll('video, audio'));
    for (const ref of Array.from(trackedRefs)) {
      const el = ref.deref();
      if (!el) trackedRefs.delete(ref);
      else out.add(el);
    }
    return Array.from(out);
  }

  function status() {
    pruneSources();
    if (sourceEntries.size > 0 && ctx && ctx.state === 'suspended') {
      return bare({ state: 'suspended', reason: 'suspended', hooked: sourceEntries.size });
    }
    if (isFlatBypassed(curve)) return bare({ state: 'idle', reason: '', hooked: sourceEntries.size });
    if (sourceEntries.size > 0) {
      return bare({ state: 'attached', reason: '', hooked: sourceEntries.size });
    }
    const all = collectLightMedia();
    const active = all.filter((el) => !el.paused && !el.ended && !isPrimerSrc(el));
    if (active.length === 0) return bare({ state: 'idle', reason: '', hooked: 0 });
    const hasDrm = isDrmPlatform || pageUsesEme || active.some((el) => Boolean(el.mediaKeys || pendingEme.has(el)));
    return bare({ state: 'direct', reason: hasDrm ? 'drm' : 'cors', hooked: 0 });
  }

  function apply(nextCurve) {
    if (!nextCurve || typeof nextCurve !== 'object') return jsonStringify(status());
    curve = {
      preamp: Number(nextCurve.preamp) || 0,
      bands: Array.from({ length: 10 }, (_, i) => Number(nextCurve.bands?.[i]) || 0),
      q: Array.from({ length: 10 }, (_, i) => Number(nextCurve.q?.[i]) || DEFAULT_Q[i]),
      highPassHz: clampCutoff(nextCurve.highPassHz, 20, 600),
      lowPassHz: clampCutoff(nextCurve.lowPassHz, 1000, 20000),
      passSlope: normalizePassSlope(nextCurve.passSlope),
      bypassed: nextCurve.bypassed === true,
    };
    if (!isFlatBypassed(curve)) {
      for (const el of collectAllMedia()) hookElement(el);
    }
    applyParams();
    return jsonStringify(status());
  }

  const onMediaEvent = (event) => {
    if (videoFlipped) applyVideoFlip();
    const target = (typeof event?.composedPath === 'function' ? event.composedPath()[0] : null) || event?.target;
    if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
      trackElement(target);
      const href = String(location.href || '');
      if (appVolPct !== null && (!volAppliedWeak.has(target) || (lastAppliedHref && href !== lastAppliedHref))) {
        applyAppVolumeToElement(target);
      }
      const fromPlaying = event.type === 'playing';
      const src = String(target.currentSrc || target.getAttribute?.('src') || '').trim();
      if (fromPlaying || !(target.tagName === 'VIDEO' && src.startsWith('blob:'))) {
        hookElement(target, { fromPlaying });
      }
      resumeCtxIfHooked();
    }
  };

  const MEDIA_KEY_SET = new Set([
    'ArrowUp', 'ArrowDown', 'm', 'M', 'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute',
    ' ', 'Enter',
  ]);
  const isEditableTarget = (node) => {
    if (!node || typeof node !== 'object') return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(node.isContentEditable);
  };
  const markUserInput = (event) => {
    if (!event || !event.isTrusted) return;
    if (event.type === 'pointermove' && !(event.buttons > 0)) return;
    if (event.type === 'keydown') {
      if (isEditableTarget(event.target) || !MEDIA_KEY_SET.has(event.key)) return;
    }
    lastUserInputAt = Date.now();
  };

  bindRootMediaEvents(window);
  instrumentWindow(window);

  Object.defineProperty(window, '__wmBrowserMedia', {
    value: Object.freeze({
      pauseAll,
      resumeLast,
      setVolume,
      setMuted,
      setVideoFlip,
      getVolumeState,
      getVolumeStateJson,
      getPlaybackState,
      getPlaybackStateJson,
      seekTo,
      stringify: jsonStringify,
      bare,
      bareList,
    }),
    configurable: false,
    enumerable: false,
    writable: false,
  });

  Object.defineProperty(window, '__wmBrowserEq', {
    value: Object.freeze({ apply, status }),
    configurable: false,
    enumerable: false,
    writable: false,
  });
})();
