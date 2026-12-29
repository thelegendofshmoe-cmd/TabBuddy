// Tab Buddy: the page. Uses alphaTab for showing and playing tabs,
// and TabCore (tabcore.js) for listening, text tabs and the tuner.
{
  'use strict';
  const AT_VER = '1.9.0';
  const AT_DIR = 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@' + AT_VER + '/dist/';
  const AT_URL = AT_DIR + 'alphaTab.min.js';
  const T = window.TabCore;
  const SONGS = window.FRET_SONGS || [];
  const $ = id => document.getElementById(id);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- small helpers ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tabbuddy.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('tabbuddy.' + k, JSON.stringify(v)); } catch (e) { /* storage may be off */ } }
  };
  const prefs = Object.assign({
    speed: 100, zoom: innerWidth < 600 ? 100 : 130, notes: false, countIn: false, click: false,
    forgiving: true, waitPlay: false, keepAwake: true, tuning: 'standard', last: null
  }, store.get('prefs', {}));
  const savePrefs = () => store.set('prefs', prefs);

  const db = (() => {
    let p = null;
    function open() {
      if (p) return p;
      p = new Promise((res, rej) => {
        try {
          const r = indexedDB.open('tabbuddy', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        } catch (e) { rej(e); }
      });
      return p;
    }
    function run(mode, fn) {
      return open().then(d => new Promise((res, rej) => {
        const tx = d.transaction('songs', mode);
        const req = fn(tx.objectStore('songs'));
        tx.oncomplete = () => res(req ? req.result : undefined);
        tx.onerror = () => rej(tx.error);
      }));
    }
    return {
      all: () => run('readonly', s => s.getAll()).catch(() => []),
      get: id => run('readonly', s => s.get(id)).catch(() => null),
      put: x => run('readwrite', s => s.put(x)).catch(() => null),
      del: id => run('readwrite', s => s.delete(id)).catch(() => null)
    };
  })();

  let toastEl = null, toastTimer = 0;
  function toast(msg, ms) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.className = 'toast';
      toastEl.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:var(--toast-bottom,180px);z-index:2100;max-width:min(92vw,520px);background:var(--ink);color:var(--bg);padding:10px 14px;border-radius:12px;font-weight:700;font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.3);text-align:center;pointer-events:none';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.hidden = !msg;
    clearTimeout(toastTimer);
    if (msg && ms) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  function setStatus(text, pct) {
    $('statusText').textContent = text;
    if (pct != null) $('statusBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  // ---------- sheets ----------
  function openSheet(id) {
    document.querySelectorAll('.sheet.open').forEach(s => { if (s.id !== id) closeSheet(s.id); });
    $(id).classList.add('open');
    const first = $(id).querySelector('[data-close]');
    if (first) first.focus();
  }
  function closeSheet(id) {
    $(id).classList.remove('open');
    if (id === 'sheetTuner') Tuner.stop();
  }
  document.querySelectorAll('.sheet').forEach(s => {
    s.addEventListener('click', e => { if (e.target === s || e.target.hasAttribute('data-close')) closeSheet(s.id); });
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape') document.querySelectorAll('.sheet.open').forEach(s => closeSheet(s.id));
  });

  // ---------- practice time ----------
  function dayKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function addPractice(sec) {
    const log = store.get('practice', {});
    const k = dayKey(new Date());
    log[k] = (log[k] || 0) + sec;
    store.set('practice', log);
  }
  function renderStats() {
    const log = store.get('practice', {});
    const now = new Date();
    let week = 0;
    for (let i = 0; i < 7; i++) { const d = new Date(now); d.setDate(d.getDate() - i); week += log[dayKey(d)] || 0; }
    let streak = 0;
    const d = new Date(now);
    if (!((log[dayKey(d)] || 0) >= 60)) d.setDate(d.getDate() - 1);
    while ((log[dayKey(d)] || 0) >= 60) { streak++; d.setDate(d.getDate() - 1); }
    $('statToday').textContent = Math.floor((log[dayKey(now)] || 0) / 60);
    $('statWeek').textContent = Math.floor(week / 60);
    $('statStreak').textContent = streak;
  }

  // ---------- screen wake ----------
  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && prefs.keepAwake && 'wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { wakeLock = null; }
  }

  // ---------- microphone ----------
  const Mic = {
    ctx: null, stream: null, an: null, buf: null, users: 0,
    async start() {
      if (this.an) { this.users++; return true; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.error = 'This browser can\'t use the microphone here. Open Tab Buddy in Chrome over https.';
        return false;
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      } catch (e) {
        this.error = e && e.name === 'NotFoundError'
          ? 'No microphone was found on this device.'
          : 'The microphone isn\'t available here. If you opened this inside the Claude app, open the link in Chrome instead and allow the microphone when asked.';
        return false;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      try { await this.ctx.resume(); } catch (e) { /* ignore */ }
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 2048;
      this.buf = new Float32Array(this.an.fftSize);
      src.connect(this.an);
      this.users = 1;
      return true;
    },
    read() {
      this.an.getFloatTimeDomainData(this.buf);
      return T.detectPitch(this.buf, this.ctx.sampleRate, { minFreq: 60, maxFreq: 1400 });
    },
    stop() {
      if (!this.an) return;
      if (--this.users > 0) return;
      this.stream.getTracks().forEach(t => t.stop());
      this.ctx.close().catch(() => {});
      this.ctx = this.stream = this.an = this.buf = null;
      this.users = 0;
    }
  };

  // ---------- alphaTab ----------
  let api = null, score = null, trackIdx = 0, playing = false, playerReady = false, rendered = false;
  let currentSong = null; // {kind:'starter'|'saved', id}
  let pendingSave = null;
  let tower = null; // set when Tab Buddy is opened from the tower: {songs:[...]}

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('script failed'));
      document.head.appendChild(s);
    });
  }

  async function boot() {
    tower = await detectTower();
    if (tower) { await refreshTower(); document.body.classList.add('on-tower'); }
    renderLibrary();
    renderStats();
    setupTuner();
    applyPrefsToControls();
    try {
      await loadScript(AT_URL);
    } catch (e) {
      setStatus('The tab engine didn\'t load. Check the internet connection, then reload the page.', 0);
      return;
    }
    setStatus('Drawing the tab…', 60);
    const at = window.alphaTab;
    const s = new at.Settings();
    s.core.scriptFile = AT_URL;
    s.core.fontDirectory = AT_DIR + 'font/';
    s.core.includeNoteBounds = true;
    s.notation.elements.set(at.NotationElement.EffectDynamics, false);
    s.display.scale = prefs.zoom / 100;
    s.display.layoutMode = at.LayoutMode.Page;
    s.display.staveProfile = prefs.notes ? at.StaveProfile.Default : at.StaveProfile.Tab;
    s.notation.rhythmMode = at.TabRhythmMode.ShowWithBars;
    s.player.playerMode = at.PlayerMode.EnabledSynthesizer;
    s.player.soundFont = new URL('soundfont/sonivox.sf3', location.href).href;
    s.player.scrollElement = $('viewport');
    s.player.scrollMode = at.ScrollMode.Continuous;
    s.player.scrollOffsetY = -40;
    s.player.enableCursor = true;
    s.player.enableAnimatedBeatCursor = true;
    s.player.enableElementHighlighting = true;
    api = new at.AlphaTabApi($('at'), s);
    window.tabBuddyApi = api; // handy for debugging

    api.error.on(e => {
      console.error(e);
      const m = 'That file couldn\'t be opened. It may be damaged or a format Tab Buddy doesn\'t read.';
      $('msg').textContent = m;
      toast(m, 5000);
      pendingSave = null;
      if (!rendered) $('status').hidden = true;
    });
    api.soundFontLoad.on(e => {
      if (e.total) toast('Loading guitar sounds ' + Math.round((e.loaded / e.total) * 100) + '%');
    });
    api.soundFontLoadFailed && api.soundFontLoadFailed.on(() => toast('The guitar sounds didn\'t load, so playback is off. The tab and Listen mode still work.', 6000));
    api.playerReady.on(() => { playerReady = true; toast('', 0); updatePlayButton(); });
    api.scoreLoaded.on(onScoreLoaded);
    api.renderFinished.on(() => {
      rendered = true;
      $('status').hidden = true;
      if (W.on && W.steps[W.i]) setTimeout(() => { placeMarks(W.steps[W.i]); scrollToBeat(W.steps[W.i].beat, true); }, 50);
    });
    api.playerStateChanged.on(e => {
      playing = e.state === 1;
      updatePlayButton();
      keepAwake(playing || W.on);
    });
    api.midiLoaded.on(() => { if (W.on) rebuildSteps(true); });
    api.beatMouseDown.on(onBeatTap);
    applyPlayerPrefs();

    // Open the last song, or a friendly first one.
    const last = prefs.last;
    if (tower && last && last.kind === 'tower' && tower.songs.some(x => x.file === last.id)) {
      if (await openTower(last.id)) return;
    }
    if (last && last.kind === 'saved') {
      const rec = await db.get(last.id);
      if (rec) { openSaved(rec); return; }
    }
    const song = (last && SONGS.find(x => x.id === last.id)) || SONGS.find(x => x.id === 'ode') || SONGS[0];
    openStarter(song);
  }

  function applyPlayerPrefs() {
    if (!api) return;
    api.playbackSpeed = prefs.speed / 100;
    api.countInVolume = prefs.countIn ? 1 : 0;
    api.metronomeVolume = prefs.click ? 1 : 0;
  }

  function applyPrefsToControls() {
    $('speed').value = prefs.speed;
    $('zoom').value = prefs.zoom;
    $('zoomVal').textContent = prefs.zoom + '%';
    $('chipCount').setAttribute('aria-pressed', String(prefs.countIn));
    $('chipClick').setAttribute('aria-pressed', String(prefs.click));
    $('chipNotes').setAttribute('aria-pressed', String(prefs.notes));
    $('forgiving').checked = prefs.forgiving;
    $('waitPlay').checked = prefs.waitPlay;
    $('keepAwake').checked = prefs.keepAwake;
    updateSpeedLabel();
  }

  function onScoreLoaded(sc) {
    score = sc;
    clearLoop();
    if (W.on) stopWait();
    // Pick the first part that has tab.
    trackIdx = 0;
    const tabTrack = sc.tracks.findIndex(t => t.staves.some(st => st.showTablature && !st.isPercussion));
    if (tabTrack >= 0) trackIdx = tabTrack;
    const sel = $('track');
    sel.replaceChildren(...sc.tracks.map((t, i) => {
      const o = document.createElement('option');
      o.value = i;
      o.textContent = (t.name || 'Part ' + (i + 1)) + (t.staves[0] && t.staves[0].isPercussion ? ' (drums)' : '');
      return o;
    }));
    sel.value = trackIdx;
    $('trackField').hidden = sc.tracks.length < 2;
    $('chipBacking').hidden = sc.tracks.length < 2;
    $('chipBacking').setAttribute('aria-pressed', 'true');
    if (trackIdx !== 0 || sc.tracks.length > 1) setTimeout(() => api.renderTracks([sc.tracks[trackIdx]]), 0);
    const title = sc.title || (pendingSave && pendingSave.name) || 'Untitled';
    const st = sc.tracks[trackIdx].staves[0];
    const tn = st && st.tuningName && !/standard/i.test(st.tuningName) ? ' · ' + st.tuningName.replace(/ tuning$/i, '').replace(/^(guitar|bass) /i, '') : '';
    $('songTitle').textContent = title + (sc.artist ? ' – ' + sc.artist : '') + tn;
    document.title = title + ' · Tab Buddy';
    matchTunerToSong(st);
    updateSpeedLabel();
    if (pendingSave) {
      const rec = Object.assign(pendingSave, { name: title + (sc.artist ? ' – ' + sc.artist : '') });
      pendingSave = null;
      db.put(rec).then(() => { renderMine(); });
      currentSong = { kind: 'saved', id: rec.id };
      prefs.last = currentSong; savePrefs();
      $('msg').textContent = '';
      closeSheet('sheetSongs');
      closeSheet('sheetPaste');
      toast('Opened ' + title, 2500);
    }
    highlightCurrent();
  }

  function openStarter(song) {
    if (!api || !song) return;
    pendingSave = null;
    currentSong = { kind: 'starter', id: song.id };
    prefs.last = currentSong; savePrefs();
    $('viewport').scrollTop = 0;
    api.tex(song.tex);
    highlightCurrent();
  }

  function openSaved(rec) {
    if (!api || !rec) return;
    pendingSave = null;
    currentSong = { kind: 'saved', id: rec.id };
    prefs.last = currentSong; savePrefs();
    $('viewport').scrollTop = 0;
    rec.last = Date.now();
    db.put(rec);
    if (rec.kind === 'tex') api.tex(rec.data);
    else api.load(new Uint8Array(rec.data));
    highlightCurrent();
  }

  async function openFile(file) {
    if (!file || !api) return;
    if (tower) { towerAddFiles([file]); return; }
    $('msg').textContent = '';
    const name = file.name.replace(/\.[^.]+$/, '');
    const ext = (file.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    const buf = await file.arrayBuffer();
    const id = 'f' + Date.now().toString(36);
    if (['txt', 'tab', 'tex'].includes(ext)) {
      const text = new TextDecoder().decode(buf);
      if (/^\s*\\|\\title|\\tempo/.test(text)) {
        pendingSave = { id, name, kind: 'tex', data: text, added: Date.now(), last: Date.now() };
        api.tex(text);
        return;
      }
      const r = T.textTabToAlphaTex(text, { title: name, tempo: 90 });
      if (!r.bars) { $('msg').textContent = r.warnings[0] || 'No tab found in that file.'; return; }
      pendingSave = { id, name, kind: 'tex', data: r.tex, added: Date.now(), last: Date.now() };
      api.tex(r.tex);
      return;
    }
    pendingSave = { id, name, ext, kind: 'file', data: buf.slice(0), added: Date.now(), last: Date.now() };
    const ok = api.load(new Uint8Array(buf));
    if (ok === false) { pendingSave = null; $('msg').textContent = 'That file type isn\'t one Tab Buddy can open.'; }
  }

  // ---------- library ----------
  function songItem(title, about, cur, onOpen, onDelete) {
    const row = document.createElement('div');
    row.className = 'item' + (cur ? ' cur' : '');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 't';
    b.style.textAlign = 'left';
    const bt = document.createElement('b'); bt.textContent = title;
    const sp = document.createElement('span'); sp.textContent = about;
    b.append(bt, sp);
    b.addEventListener('click', onOpen);
    row.appendChild(b);
    if (onDelete) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'x'; x.textContent = 'Remove';
      let armed = false;
      x.addEventListener('click', () => {
        if (!armed) { armed = true; x.textContent = 'Sure?'; setTimeout(() => { armed = false; x.textContent = 'Remove'; }, 3000); return; }
        onDelete();
      });
      row.appendChild(x);
    }
    return row;
  }

  function renderLibrary() {
    const wrap = $('starter');
    wrap.replaceChildren();
    const groups = [...new Set(SONGS.map(s => s.group))];
    for (const g of groups) {
      const h = document.createElement('h3'); h.textContent = g;
      const list = document.createElement('div'); list.className = 'list';
      for (const s of SONGS.filter(x => x.group === g)) {
        const cur = currentSong && currentSong.kind === 'starter' && currentSong.id === s.id;
        list.appendChild(songItem(s.title, s.about, cur, () => { openStarter(s); closeSheet('sheetSongs'); }));
      }
      wrap.append(h, list);
    }
    renderTower();
    renderMine();
  }

  async function renderMine() {
    const recs = (await db.all()).sort((a, b) => (b.last || 0) - (a.last || 0));
    $('mineWrap').hidden = !recs.length;
    $('mineH').textContent = tower ? 'On this device only' : 'Your songs';
    $('btnSendTower').hidden = !tower || !recs.length;
    $('mine').replaceChildren(...recs.map(r => {
      const cur = currentSong && currentSong.kind === 'saved' && currentSong.id === r.id;
      const kind = r.kind === 'tex' ? 'Text tab' : 'Tab file';
      return songItem(r.name || 'Untitled', kind + ' · added ' + new Date(r.added).toLocaleDateString(), cur,
        () => { openSaved(r); closeSheet('sheetSongs'); },
        async () => { await db.del(r.id); renderMine(); });
    }));
  }

  function highlightCurrent() { renderLibrary(); }

  $('btnSongs').addEventListener('click', async () => { renderStats(); renderLibrary(); openSheet('sheetSongs'); if (tower) { await refreshTower(); renderLibrary(); } });
  $('btnSendTower').addEventListener('click', sendLocalToTower);
  $('btnOpenFile').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => { const fs = [...(e.target.files || [])]; e.target.value = ''; addFiles(fs); });
  $('btnSaveBackup').addEventListener('click', saveBackup);
  $('btnOpenBackup').addEventListener('click', () => $('backupFile').click());
  $('backupFile').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) openBackup(f); });

  // ---------- adding several files, and backups ----------
  const isJson = f => /\.json$/i.test(f.name);

  // Turns one picked file into a library record without showing it. Returns null if it isn't a tab.
  async function fileToRecord(file) {
    const name = file.name.replace(/\.[^.]+$/, '');
    const ext = (file.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    const buf = await file.arrayBuffer();
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const base = { id, name, added: Date.now(), last: Date.now() };
    if (['txt', 'tab', 'tex'].includes(ext)) {
      const text = new TextDecoder().decode(buf);
      if (/^\s*\\|\\title|\\tempo/.test(text)) return Object.assign(base, { kind: 'tex', data: text });
      const r = T.textTabToAlphaTex(text, { title: name, tempo: 90 });
      return r.bars ? Object.assign(base, { kind: 'tex', data: r.tex }) : null;
    }
    try {
      const sc = window.alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(buf), api.settings);
      if (sc && sc.title) base.name = sc.title + (sc.artist ? ' – ' + sc.artist : '');
    } catch (e) { return null; }
    return Object.assign(base, { kind: 'file', ext, data: buf });
  }

  async function addFiles(files) {
    if (!files.length || !api) return;
    $('msg').textContent = '';
    if (tower && !(files.length === 1 && isJson(files[0]))) { towerAddFiles(files); return; }
    if (files.length === 1 && isJson(files[0])) { openBackup(files[0]); return; }
    if (files.length === 1) { openFile(files[0]); return; }
    const recs = await db.all();
    let added = 0, skipped = [], dupes = 0, last = null;
    for (const f of files) {
      if (isJson(f)) { await openBackup(f); continue; }
      const rec = await fileToRecord(f);
      if (!rec) { skipped.push(f.name); continue; }
      const key = await songKey(rec);
      if (await hasKey(recs, key)) { dupes++; continue; }
      await db.put(rec); recs.push(rec); added++; last = rec;
    }
    renderMine();
    let m = 'Added ' + added + ' song' + (added === 1 ? '' : 's') + '.';
    if (dupes) m += ' ' + dupes + ' were already in your list.';
    if (skipped.length) m += ' Couldn\'t open: ' + skipped.join(', ') + '.';
    $('msg').textContent = skipped.length ? m : '';
    toast(m, 4000);
    if (last) openSaved(last);
  }

  // A fingerprint of a song's contents, so the same tab isn't added twice.
  async function songKey(rec) {
    const bytes = rec.kind === 'file' ? new Uint8Array(rec.data) : new TextEncoder().encode(rec.data);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
    return rec.kind + ':' + bytes.length + ':' + (h >>> 0).toString(16);
  }
  async function hasKey(recs, key) {
    for (const r of recs) if (await songKey(r) === key) return true;
    return false;
  }

  function toBase64(buf) {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(b64) {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  }

  async function saveBackup() {
    const recs = await db.all();
    if (!recs.length) { toast('There are no added songs to back up yet. Open a tab file first.', 4000); return; }
    const out = {
      app: 'Tab Buddy', format: 1, saved: new Date().toISOString(),
      songs: recs.map(r => ({ id: r.id, name: r.name, kind: r.kind, ext: r.ext, added: r.added, last: r.last, data: r.kind === 'file' ? toBase64(r.data) : r.data }))
    };
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tab-buddy-backup-' + dayKey(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Saved a backup of ' + recs.length + ' song' + (recs.length === 1 ? '' : 's') + ' to your Downloads. If nothing downloaded, open Tab Buddy from its GitHub Pages link.', 6000);
  }

  async function openBackup(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { data = null; }
    if (!data || data.app !== 'Tab Buddy' || !Array.isArray(data.songs)) {
      $('msg').textContent = 'That file isn\'t a Tab Buddy backup.';
      toast('That file isn\'t a Tab Buddy backup.', 4000);
      return;
    }
    if (tower) {
      const items = [];
      for (const x of data.songs) {
        try { if (x && (x.kind === 'file' || x.kind === 'tex') && typeof x.data === 'string') items.push(recToUpload({ name: x.name, kind: x.kind, ext: x.ext, data: x.kind === 'file' ? fromBase64(x.data) : x.data })); } catch (e) { /* skip unreadable */ }
      }
      towerAddData(items, false);
      return;
    }
    const recs = await db.all();
    let added = 0, dupes = 0, bad = 0;
    for (const s of data.songs) {
      if (!s || (s.kind !== 'file' && s.kind !== 'tex') || typeof s.data !== 'string') { bad++; continue; }
      let rec;
      try {
        rec = { id: String(s.id || ('b' + Date.now().toString(36) + added)), name: String(s.name || 'Untitled').slice(0, 200), kind: s.kind,
          added: Number(s.added) || Date.now(), last: Number(s.last) || Date.now(), data: s.kind === 'file' ? fromBase64(s.data) : s.data };
        if (typeof s.ext === 'string' && /^[a-z0-9]{1,8}$/.test(s.ext)) rec.ext = s.ext;
      } catch (e) { bad++; continue; }
      const key = await songKey(rec);
      if (await hasKey(recs, key)) { dupes++; continue; }
      if (recs.some(r => r.id === rec.id)) rec.id += '-' + Date.now().toString(36);
      await db.put(rec); recs.push(rec); added++;
    }
    renderMine();
    let m = 'Added ' + added + ' song' + (added === 1 ? '' : 's') + ' from the backup.';
    if (dupes) m += ' ' + dupes + ' were already here.';
    if (bad) m += ' ' + bad + ' couldn\'t be read.';
    $('msg').textContent = '';
    toast(m, 5000);
  }
  $('btnPaste').addEventListener('click', () => { closeSheet('sheetSongs'); openSheet('sheetPaste'); });
  $('pasteGo').addEventListener('click', () => {
    const text = $('pasteText').value;
    const title = $('pasteTitle').value.trim() || 'Pasted tab';
    const r = T.textTabToAlphaTex(text, { title, tempo: Number($('pasteTempo').value) || 90 });
    if (!r.bars) { $('pasteMsg').textContent = r.warnings[0] || 'No tab found.'; return; }
    $('pasteMsg').textContent = 'Found ' + r.bars + ' bars on ' + r.strings + ' strings.' + (r.warnings.length ? ' ' + r.warnings.join(' ') : '');
    if (tower) { towerAddData([{ name: title + '.tex', data: new TextEncoder().encode(r.tex) }], true); return; }
    pendingSave = { id: 'p' + Date.now().toString(36), name: title, kind: 'tex', data: r.tex, added: Date.now(), last: Date.now() };
    if (api) api.tex(r.tex);
  });

  // ---------- the tower's shared song library ----------
  async function detectTower() {
    if (!/^https?:$/.test(location.protocol)) return null;
    try {
      const r = await fetch('api/info', { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.tower === true ? { songs: [] } : null;
    } catch (e) { return null; }
  }

  async function refreshTower() {
    if (!tower) return;
    try {
      const r = await fetch('api/songs', { cache: 'no-store' });
      const j = await r.json();
      tower.songs = Array.isArray(j.songs) ? j.songs : [];
      tower.error = '';
    } catch (e) { tower.error = 'The tower didn\'t answer. Check that Tab Buddy is running there and Tailscale is on.'; }
  }

  const SONG_EXT = /\.(gp|gp3|gp4|gp5|gpx|gp7|xml|musicxml|mxl|txt|tab|tex|cap)$/i;

  // Guesses a Guitar Pro or MusicXML file's type from its first bytes (for songs saved without one).
  function sniffExt(buf) {
    const u = new Uint8Array(buf, 0, Math.min(64, buf.byteLength));
    const head = String.fromCharCode.apply(null, u);
    const m = head.match(/FICHIER GUITAR PRO v(\d)/);
    if (m) return 'gp' + m[1];
    if (head.startsWith('PK')) return 'gp';
    if (head.startsWith('BCF')) return 'gpx';
    if (/<\?xml|<score-partwise|<score-timewise/.test(head)) return 'xml';
    return 'gp';
  }

  function safeFileStem(name) {
    return String(name || 'song').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110) || 'song';
  }

  // A saved song as {name, data} ready to send to the tower.
  function recToUpload(rec) {
    if (rec.kind === 'tex') return { name: safeFileStem(rec.name) + '.tex', data: new TextEncoder().encode(rec.data) };
    const ext = rec.ext && SONG_EXT.test('.' + rec.ext) ? rec.ext : sniffExt(rec.data);
    return { name: safeFileStem(rec.name) + '.' + ext, data: rec.data };
  }

  async function towerUpload(name, data) {
    const r = await fetch('api/songs?name=' + encodeURIComponent(name), {
      method: 'POST', body: data, headers: { 'Content-Type': 'application/octet-stream' }
    });
    let j = {};
    try { j = await r.json(); } catch (e) { /* not JSON */ }
    if (!r.ok) throw new Error(j.error || 'The tower didn\'t take ' + name + '.');
    return j;
  }

  // Sends songs to the tower. items: [{name, data}]. openLast opens the last one afterwards.
  async function towerAddData(items, openLast) {
    if (!items.length) return;
    $('msg').textContent = '';
    toast('Sending ' + items.length + ' song' + (items.length === 1 ? '' : 's') + ' to the tower…');
    let added = 0, had = 0, lastFile = null;
    const failed = [];
    for (const it of items) {
      try {
        const j = await towerUpload(it.name, it.data);
        if (j.added) added++; else had++;
        lastFile = j.file;
      } catch (e) { failed.push(e.message); }
    }
    await refreshTower();
    renderLibrary();
    let m = 'Added ' + added + ' song' + (added === 1 ? '' : 's') + ' to the tower.';
    if (had) m += ' ' + had + ' ' + (had === 1 ? 'was' : 'were') + ' already there.';
    if (failed.length) { m += ' ' + failed.join(' '); $('msg').textContent = m; }
    toast(m, 5000);
    if (openLast && lastFile) {
      closeSheet('sheetSongs');
      closeSheet('sheetPaste');
      openTower(lastFile);
    }
  }

  async function towerAddFiles(files) {
    const items = [], bad = [];
    for (const f of files) {
      if (isJson(f)) { await openBackup(f); continue; }
      if (!SONG_EXT.test(f.name)) { bad.push(f.name); continue; }
      items.push({ name: f.name, data: await f.arrayBuffer() });
    }
    if (bad.length) $('msg').textContent = 'Not a tab file: ' + bad.join(', ');
    towerAddData(items, true);
  }

  async function openTower(file) {
    if (!api) return false;
    let buf;
    try {
      const r = await fetch('api/songs/' + encodeURIComponent(file), { cache: 'no-store' });
      if (!r.ok) throw new Error();
      buf = await r.arrayBuffer();
    } catch (e) {
      toast('Couldn\'t get that song from the tower.', 4000);
      return false;
    }
    pendingSave = null;
    currentSong = { kind: 'tower', id: file };
    prefs.last = currentSong; savePrefs();
    $('viewport').scrollTop = 0;
    const ext = (file.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    const stem = file.replace(/\.[^.]+$/, '');
    if (ext === 'tex') api.tex(new TextDecoder().decode(buf));
    else if (ext === 'txt' || ext === 'tab') {
      const text = new TextDecoder().decode(buf);
      if (/^\s*\\|\\title|\\tempo/.test(text)) api.tex(text);
      else {
        const r = T.textTabToAlphaTex(text, { title: stem, tempo: 90 });
        if (!r.bars) { toast('No tab found in ' + file + '.', 4000); return false; }
        api.tex(r.tex);
      }
    } else api.load(new Uint8Array(buf));
    highlightCurrent();
    return true;
  }

  function renderTower() {
    const wrap = $('towerWrap');
    wrap.hidden = !tower;
    if (!tower) return;
    $('towerNote').textContent = tower.error || (tower.songs.length
      ? tower.songs.length + ' song' + (tower.songs.length === 1 ? '' : 's') + ' everyone can play. Songs you add here go to the tower.'
      : 'No songs on the tower yet. Songs you add here go to the tower, and so do files dropped in its songs folder.');
    $('towerList').replaceChildren(...tower.songs.map(sg => {
      const cur = currentSong && currentSong.kind === 'tower' && currentSong.id === sg.file;
      const kind = /^(txt|tab)$/.test(sg.type) ? 'Text tab' : sg.type === 'tex' ? 'Pasted tab' : /xml/.test(sg.type) ? 'MusicXML' : 'Guitar Pro';
      return songItem(sg.name, kind + ' · added ' + new Date(sg.modified).toLocaleDateString(), cur,
        () => { closeSheet('sheetSongs'); openTower(sg.file); },
        async () => {
          try {
            const r = await fetch('api/songs/' + encodeURIComponent(sg.file), { method: 'DELETE' });
            if (!r.ok) throw new Error();
            toast('Removed ' + sg.name + '. It\'s kept in the tower\'s songs\\removed folder.', 4000);
          } catch (e) { toast('Couldn\'t remove that song.', 3000); }
          await refreshTower(); renderLibrary();
        });
    }));
  }

  async function sendLocalToTower() {
    const recs = await db.all();
    towerAddData(recs.map(recToUpload), false);
  }

  // ---------- transport ----------
  function updatePlayButton() {
    const p = $('playIcon');
    p.innerHTML = playing ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M7 4.5v15l13-7.5z"/>';
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('play').style.opacity = playerReady ? '1' : '.55';
  }
  $('play').addEventListener('click', () => {
    if (!api) return;
    if (!playerReady) { toast('The guitar sounds are still loading…', 2000); return; }
    if (W.on) stopWait();
    api.playPause();
  });
  $('btnRestart').addEventListener('click', () => {
    if (!api) return;
    if (W.on) { setStep(0); return; }
    api.stop();
    $('viewport').scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  function updateSpeedLabel() {
    const v = prefs.speed;
    const bpm = score ? Math.round((score.tempo || 120) * v / 100) : null;
    $('speedVal').innerHTML = '';
    $('speedVal').append(v + '%');
    const sm = document.createElement('small');
    sm.textContent = bpm ? bpm + ' bpm' : 'speed';
    $('speedVal').appendChild(sm);
  }
  function setSpeed(v) {
    prefs.speed = Math.max(25, Math.min(150, Math.round(v / 5) * 5));
    $('speed').value = prefs.speed;
    savePrefs();
    if (api) api.playbackSpeed = prefs.speed / 100;
    updateSpeedLabel();
  }
  $('speed').addEventListener('input', e => setSpeed(Number(e.target.value)));
  $('slower').addEventListener('click', () => setSpeed(prefs.speed - 5));
  $('faster').addEventListener('click', () => setSpeed(prefs.speed + 5));

  function chip(id, key, after) {
    $(id).addEventListener('click', () => {
      prefs[key] = !prefs[key];
      $(id).setAttribute('aria-pressed', String(prefs[key]));
      savePrefs();
      after();
    });
  }
  chip('chipCount', 'countIn', applyPlayerPrefs);
  chip('chipClick', 'click', applyPlayerPrefs);
  chip('chipNotes', 'notes', () => {
    if (!api) return;
    api.settings.display.staveProfile = prefs.notes ? window.alphaTab.StaveProfile.Default : window.alphaTab.StaveProfile.Tab;
    api.updateSettings();
    api.render();
  });
  $('chipBacking').addEventListener('click', () => {
    if (!api || !score) return;
    const on = $('chipBacking').getAttribute('aria-pressed') !== 'true';
    $('chipBacking').setAttribute('aria-pressed', String(on));
    const others = score.tracks.filter((t, i) => i !== trackIdx);
    api.changeTrackMute(others, !on);
    toast(on ? 'The whole band plays along' : 'Only your part plays', 2000);
  });
  $('track').addEventListener('change', e => {
    if (!api || !score) return;
    trackIdx = Number(e.target.value);
    clearLoop();
    if (W.on) stopWait();
    api.renderTracks([score.tracks[trackIdx]]);
    matchTunerToSong(score.tracks[trackIdx].staves[0]);
  });

  function setZoom(z) {
    prefs.zoom = Math.max(70, Math.min(180, z));
    $('zoom').value = prefs.zoom;
    $('zoomVal').textContent = prefs.zoom + '%';
    savePrefs();
    if (api) { api.settings.display.scale = prefs.zoom / 100; api.updateSettings(); api.render(); }
  }
  $('zoom').addEventListener('change', e => setZoom(Number(e.target.value)));
  $('zoom').addEventListener('input', e => { $('zoomVal').textContent = e.target.value + '%'; });
  $('zoomOut').addEventListener('click', () => setZoom(prefs.zoom - 10));
  $('zoomIn').addEventListener('click', () => setZoom(prefs.zoom + 10));
  $('btnMore').addEventListener('click', () => openSheet('sheetMore'));
  $('forgiving').addEventListener('change', e => { prefs.forgiving = e.target.checked; savePrefs(); });
  $('waitPlay').addEventListener('change', e => { prefs.waitPlay = e.target.checked; savePrefs(); });
  $('keepAwake').addEventListener('change', e => { prefs.keepAwake = e.target.checked; savePrefs(); keepAwake(e.target.checked && (playing || W.on)); });

  // ---------- loop a section ----------
  let loopStage = 0, loopA = null;
  function setLoopLabel(text, pressed) {
    $('loopSmall').textContent = text;
    $('btnLoop').setAttribute('aria-pressed', String(pressed));
  }
  function clearLoop() {
    loopStage = 0; loopA = null;
    if (api) {
      // alphaTab 1.9 keeps the old selection and redraws it after a re-render, so drop it too.
      // In the minified 1.9.0 build these two fields are named Y_ and K_.
      for (const k of ['_selectionStart', '_selectionEnd', 'Y_', 'K_']) {
        if (k in api && (api[k] === undefined || (api[k] && 'beat' in api[k]))) api[k] = undefined;
      }
      try { api.clearPlaybackRangeHighlight(); } catch (e) { /* older engine */ }
      api.playbackRange = null;
      api.isLooping = false;
    }
    setLoopLabel('a section', false);
  }
  $('btnLoop').addEventListener('click', () => {
    if (!api || !score) return;
    if (loopStage === 0) {
      loopStage = 1;
      setLoopLabel('tap first note', true);
      toast('Tap the first note of the part you want to loop', 3000);
    } else {
      clearLoop();
      if (W.on) rebuildSteps(true);
      toast('Loop cleared', 1500);
    }
  });
  function beatTick(b) {
    try { return api.tickCache.getBeatStart(b); } catch (e) { return b.absolutePlaybackStart; }
  }
  function onBeatTap(beat) {
    if (!beat) return;
    if (loopStage === 1) {
      loopA = beat; loopStage = 2;
      api.highlightPlaybackRange(beat, beat);
      setLoopLabel('tap last note', true);
      toast('Now tap the last note', 2500);
      return;
    }
    if (loopStage === 2) {
      let a = loopA, b = beat;
      if (beatTick(b) < beatTick(a)) { const t = a; a = b; b = t; }
      api.highlightPlaybackRange(a, b);
      api.applyPlaybackRangeFromHighlight();
      api.isLooping = true;
      loopStage = 3;
      const ba = a.voice.bar.index + 1, bb = b.voice.bar.index + 1;
      setLoopLabel(ba === bb ? 'bar ' + ba : 'bars ' + ba + '–' + bb, true);
      toast('Looping. Tap Loop again to clear it.', 2500);
      if (W.on) rebuildSteps(false, beatTick(a));
      return;
    }
    if (W.on) {
      const t = beatTick(beat);
      const i = W.steps.findIndex(s => s.tick >= t);
      if (i >= 0) setStep(i);
    }
  }

  // ---------- listen (wait) mode ----------
  const W = { on: false, steps: [], i: 0, timer: 0, hits: 0, wrong: 0, wrongShown: false, armed: true, minRms: 1, quiet: 0, muteUntil: 0, streak: 0, best: 0, slips: 0, done: 0, lastHeard: 0 };

  function stringCount() {
    const st = score && score.tracks[trackIdx] && score.tracks[trackIdx].staves[0];
    return st ? st.tuning.length : 6;
  }

  function rebuildSteps(keepPlace, fromTick) {
    const prevTick = W.steps[W.i] ? W.steps[W.i].tick : 0;
    let steps = T.buildSteps(api.tickCache, trackIdx);
    const r = api.playbackRange;
    if (r && loopStage === 3) steps = steps.filter(s => s.tick >= r.startTick && s.tick < r.endTick);
    W.steps = steps;
    const target = fromTick != null ? fromTick : keepPlace ? prevTick : api.tickPosition;
    let i = steps.findIndex(s => s.tick >= target);
    if (i < 0) i = 0;
    setStep(i);
  }

  async function startWait() {
    if (!api || !score) return;
    if (playing) api.pause();
    $('btnWait').setAttribute('aria-pressed', 'true');
    setMicFab(true);
    $('waitSmall').textContent = 'starting mic…';
    const ok = await Mic.start();
    if (!ok) {
      $('btnWait').setAttribute('aria-pressed', 'false');
      setMicFab(false);
      $('waitSmall').textContent = 'waits for you';
      toast(Mic.error, 7000);
      return;
    }
    W.on = true;
    W.streak = 0; W.slips = 0; W.done = 0;
    $('wait').classList.add('on');
    $('viewport').classList.add('waiting');
    $('viewport').style.setProperty('--padh', ($('wait').offsetHeight + 24) + 'px');
    $('waitSmall').textContent = 'tap to stop';
    rebuildSteps(false);
    clearInterval(W.timer);
    W.timer = setInterval(waitTick, 40);
    keepAwake(true);
  }

  function stopWait() {
    W.on = false;
    clearInterval(W.timer);
    Mic.stop();
    $('wait').classList.remove('on');
    $('viewport').classList.remove('waiting');
    placeMarks(null);
    $('btnWait').setAttribute('aria-pressed', 'false');
    setMicFab(false);
    $('waitSmall').textContent = 'waits for you';
    keepAwake(playing);
  }

  $('btnWait').addEventListener('click', () => { if (W.on) stopWait(); else startWait(); });
  $('micFab').addEventListener('click', () => { if (W.on) stopWait(); else startWait(); });
  function setMicFab(on) {
    $('micFab').setAttribute('aria-pressed', String(on));
    $('micFab').setAttribute('aria-label', on ? 'Stop listening' : 'Start listening');
    $('micFabText').textContent = on ? 'Stop' : 'Listen';
  }
  // Turning the phone changes the banner's height and redraws the tab: keep the note in view.
  let turnTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => {
      if (!W.on) return;
      $('viewport').style.setProperty('--padh', ($('wait').offsetHeight + 24) + 'px');
      const s = W.steps[W.i];
      if (s) { placeMarks(s); scrollToBeat(s.beat, true); }
    }, 250);
  });

  function setStep(i) {
    const prev = W.steps[W.i];
    W.i = i;
    const s = W.steps[i];
    W.hits = 0; W.wrong = 0; W.wrongShown = false; W.minRms = 1; W.quiet = 0;
    setHeard('', '', 'listening');
    if (!s) { finishRun(); return; }
    // The same note again needs a fresh pluck before it counts.
    W.armed = !(prev && prev !== s && prev.midis.some(m => s.midis.includes(m)));
    api.tickPosition = s.tick;
    const n = stringCount();
    if (s.notes.length === 1) {
      const nt = s.notes[0];
      $('waitLbl').textContent = 'Play this';
      $('waitNote').textContent = T.noteName(nt.realValue, false);
      $('waitWhere').textContent = T.describeNote(nt.fret, n - nt.string + 1, n, nt.realValue).replace(/ \([^)]*\)$/, '');
    } else {
      $('waitLbl').textContent = 'Chord · any of its notes counts';
      $('waitNote').textContent = s.midis.map(m => T.noteName(m, false)).join(' ');
      $('waitWhere').textContent = s.notes.slice().sort((a, b) => b.string - a.string)
        .map(nt => (nt.fret === 0 ? 'open' : nt.fret) + ' on ' + (n === 6 ? ['high e', 'B', 'G', 'D', 'A', 'low E'][n - nt.string] : 'string ' + (n - nt.string + 1))).join(', ');
    }
    $('waitCount').textContent = (i + 1) + ' of ' + W.steps.length;
    $('waitStreak').textContent = W.streak >= 3 ? W.streak + ' in a row' : '';
    placeMarks(s);
    scrollToBeat(s.beat);
  }

  function finishRun() {
    placeMarks(null);
    if (loopStage === 3 && W.steps.length) {
      toast('Loop done' + (W.slips ? ', ' + W.slips + ' slip' + (W.slips > 1 ? 's' : '') : ', clean') + '. Going again.', 2500);
      W.slips = 0;
      setStep(0);
      return;
    }
    $('waitLbl').textContent = 'You played it through';
    $('waitNote').textContent = W.slips ? W.slips + ' slip' + (W.slips > 1 ? 's' : '') : 'No slips';
    $('waitWhere').textContent = 'Best run: ' + W.best + ' notes in a row. Tap Restart to go again.';
    $('waitCount').textContent = W.steps.length + ' of ' + W.steps.length;
    $('waitStreak').textContent = '';
  }

  function setHeard(note, cls, say) {
    $('heardNote').textContent = note || '–';
    $('heardSay').textContent = say;
    $('heard').className = cls || '';
  }

  function waitTick() {
    if (!W.on || !Mic.an) return;
    const s = W.steps[W.i];
    if (!s) return;
    const r = Mic.read();
    const now = performance.now();
    const clear = r.freq > 0 && r.clarity >= 0.85;
    if (now < W.muteUntil) return;
    if (!clear) {
      W.quiet++;
      W.hits = 0;
      if (W.quiet > 12 && !W.wrongShown) setHeard('', '', 'listening');
    }
    if (!W.armed) {
      W.minRms = Math.min(W.minRms, r.rms);
      if (W.quiet >= 3 || (r.rms > 0.01 && r.rms > W.minRms * 2)) W.armed = true;
      else return;
    }
    if (!clear) return;
    W.quiet = 0;
    const m = T.freqToMidi(r.freq);
    const name = T.noteName(m, false);
    if (T.matches(m, s.midis, prefs.forgiving, 45)) {
      W.wrong = 0;
      W.hits++;
      setHeard(name, 'ok', 'got it');
      if (W.hits >= 2) success();
    } else {
      W.hits = 0;
      W.wrong++;
      if (W.wrong >= 6 && !W.wrongShown) {
        W.wrongShown = true;
        W.slips++;
        W.streak = 0;
        $('waitStreak').textContent = '';
      }
      setHeard(name, W.wrongShown ? 'no' : '', W.wrongShown ? 'not quite' : 'hearing');
    }
  }

  function success() {
    const s = W.steps[W.i];
    W.streak++; W.done++;
    W.best = Math.max(W.best, W.streak);
    const box = $('wait');
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
    if (prefs.waitPlay && playerReady) { api.playBeat(s.beat); W.muteUntil = performance.now() + 500; }
    setStep(W.i + 1);
  }

  $('waitSkip').addEventListener('click', () => { if (W.on) setStep(Math.min(W.steps.length, W.i + 1)); });
  $('waitBack').addEventListener('click', () => { if (W.on) setStep(Math.max(0, W.i - 1)); });
  $('waitHear').addEventListener('click', () => {
    const s = W.steps[W.i];
    if (!s || !playerReady) return;
    api.playBeat(s.beat);
    W.muteUntil = performance.now() + 1300;
    W.armed = true;
  });

  // Rings around the notes to play right now.
  function placeMarks(step) {
    const box = $('marks');
    box.replaceChildren();
    if (!step || !api) return;
    const lk = api.boundsLookup;
    const bb = lk && lk.findBeat(step.beat);
    if (!bb) return;
    const at = $('at');
    const ox = at.offsetLeft, oy = at.offsetTop;
    const heads = (bb.notes || []).filter(nb => step.notes.includes(nb.note)).map(nb => nb.noteHeadBounds);
    if (!heads.length) heads.push(bb.visualBounds);
    for (const hb of heads) {
      const r = Math.max(hb.w, hb.h) / 2 + 9;
      const m = document.createElement('div');
      m.className = 'mark';
      m.style.left = (ox + hb.x + hb.w / 2 - r) + 'px';
      m.style.top = (oy + hb.y + hb.h / 2 - r) + 'px';
      m.style.width = m.style.height = (2 * r) + 'px';
      box.appendChild(m);
    }
  }

  function scrollToBeat(beat, force) {
    const lk = api && api.boundsLookup;
    const bb = lk && lk.findBeat(beat);
    if (!bb) return;
    const vp = $('viewport');
    const y = bb.visualBounds.y + $('at').offsetTop;
    const h = vp.clientHeight;
    const top = vp.scrollTop;
    const pad = W.on ? $('wait').offsetHeight + 40 : 60;
    if (force || y < top + pad || y > top + h * 0.7) {
      vp.scrollTo({ top: Math.max(0, y - Math.max(pad, h * 0.3)), behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }

  // ---------- tuner ----------
  const Tuner = { on: false, timer: 0, hist: [], lock: -1, good: 0, done: new Set() };
  function tuning() { return T.TUNINGS.find(t => t.id === prefs.tuning) || T.TUNINGS[0]; }
  function setupTuner() {
    const sel = $('tuning');
    sel.replaceChildren(...T.TUNINGS.map(t => { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; return o; }));
    sel.value = prefs.tuning;
    sel.addEventListener('change', () => { prefs.tuning = sel.value; savePrefs(); Tuner.done.clear(); Tuner.lock = -1; drawStrings(); });
    drawStrings();
    $('tunerGo').addEventListener('click', () => { if (Tuner.on) Tuner.stop(); else Tuner.start(); });
    $('btnTuner').addEventListener('click', () => { openSheet('sheetTuner'); });
  }
  function drawStrings(near) {
    const t = tuning();
    $('strings').replaceChildren(...t.notes.map((m, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = (Tuner.done.has(i) ? 'done ' : '') + (near === i ? 'near' : '') + (Tuner.lock === i ? ' near' : '');
      b.textContent = T.noteName(m, false);
      const sm = document.createElement('small');
      sm.textContent = (6 - i) + (Tuner.lock === i ? ' · locked' : '');
      b.appendChild(sm);
      b.addEventListener('click', () => { Tuner.lock = Tuner.lock === i ? -1 : i; refTone(m); drawStrings(i); });
      return b;
    }));
  }
  let toneCtx = null;
  function refTone(m) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      toneCtx = toneCtx || new AC();
      toneCtx.resume();
      const o = toneCtx.createOscillator(), g = toneCtx.createGain();
      o.type = 'triangle';
      o.frequency.value = T.midiToFreq(m);
      const t0 = toneCtx.currentTime;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
      o.connect(g).connect(toneCtx.destination);
      o.start(t0); o.stop(t0 + 1.9);
      Tuner.hold = performance.now() + 1900;
    } catch (e) { /* audio blocked */ }
  }
  Tuner.start = async function () {
    $('tunerMsg').textContent = '';
    const ok = await Mic.start();
    if (!ok) { $('tunerMsg').textContent = Mic.error; return; }
    Tuner.on = true;
    $('tunerGo').textContent = 'Stop listening';
    Tuner.timer = setInterval(tunerTick, 50);
    keepAwake(true);
  };
  Tuner.stop = function () {
    if (!Tuner.on) return;
    Tuner.on = false;
    clearInterval(Tuner.timer);
    Mic.stop();
    $('tunerGo').textContent = 'Start listening';
    keepAwake(playing || W.on);
  };
  function tunerTick() {
    if (!Mic.an) return;
    if (Tuner.hold && performance.now() < Tuner.hold) return;
    const r = Mic.read();
    if (!(r.freq > 0 && r.clarity >= 0.9)) { Tuner.miss = (Tuner.miss || 0) + 1; if (Tuner.miss > 20) { Tuner.hist = []; $('tunerSay').textContent = ''; } return; }
    Tuner.miss = 0;
    Tuner.hist.push(r.freq);
    if (Tuner.hist.length > 5) Tuner.hist.shift();
    const f = Tuner.hist.slice().sort((a, b) => a - b)[Math.floor(Tuner.hist.length / 2)];
    const m = T.freqToMidi(f);
    const notes = tuning().notes;
    let idx = Tuner.lock;
    if (idx < 0) { idx = 0; notes.forEach((n, i) => { if (Math.abs(m - n) < Math.abs(m - notes[idx])) idx = i; }); }
    const target = notes[idx];
    const cents = (m - target) * 100;
    const shown = Math.max(-50, Math.min(50, cents));
    $('needle').style.left = (50 + shown) + '%';
    const nm = T.noteName(m, false), oc = Math.floor(Math.round(m) / 12) - 1;
    $('tunerNote').innerHTML = '';
    $('tunerNote').append(nm);
    const sup = document.createElement('sup'); sup.textContent = oc; $('tunerNote').appendChild(sup);
    $('tunerHz').textContent = f.toFixed(1) + ' Hz · string ' + (6 - idx) + ' wants ' + T.noteName(target, true) + ' (' + T.midiToFreq(target).toFixed(1) + ' Hz)';
    let say;
    if (Math.abs(cents) <= 5) { say = 'In tune'; Tuner.good++; } else { Tuner.good = 0; say = cents < 0 ? (cents < -50 ? 'Way low · tighten' : 'A bit low · tighten') : (cents > 50 ? 'Way high · loosen' : 'A bit high · loosen'); }
    $('tunerSay').textContent = say;
    $('tunerSay').style.color = Math.abs(cents) <= 5 ? 'var(--good)' : 'var(--ink)';
    if (Tuner.good === 10 && !Tuner.done.has(idx)) { Tuner.done.add(idx); drawStrings(idx); }
    else if (Tuner.lastNear !== idx) { Tuner.lastNear = idx; drawStrings(idx); }
  }
  function matchTunerToSong(st) {
    if (!st || st.tuning.length !== 6) return;
    const low2high = st.tuning.slice().reverse();
    const t = T.TUNINGS.find(x => x.notes.every((n, i) => n === low2high[i]));
    if (t && t.id !== prefs.tuning) {
      prefs.tuning = t.id; savePrefs();
      $('tuning').value = t.id; Tuner.done.clear(); drawStrings();
      if (t.id !== 'standard') toast('This song uses ' + t.name + '. The tuner is set to it.', 4000);
    }
  }

  // ---------- practice clock ----------
  setInterval(() => {
    if (document.visibilityState === 'visible' && (playing || W.on || Tuner.on)) addPractice(5);
  }, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (playing || W.on)) keepAwake(true);
  });

  // ---------- install as an app ----------
  let installPrompt = null;
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    $('installWrap').hidden = false;
  });
  addEventListener('appinstalled', () => { installPrompt = null; $('installWrap').hidden = true; toast('Tab Buddy is on your home screen now.', 4000); });
  $('btnInstall').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (e) { /* closed */ }
    installPrompt = null;
    $('installWrap').hidden = true;
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* still works without it */ });
  }

  boot();
}
