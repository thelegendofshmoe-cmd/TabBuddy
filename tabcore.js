// Fretlight core: text-tab import, pitch detection, wait-mode steps.
// No DOM access here, so it can be tested in Node as well as used in the page.
(function () {
  'use strict';

  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const PC = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };

  function noteName(midi, withOctave) {
    const m = Math.round(midi);
    return NAMES[((m % 12) + 12) % 12] + (withOctave ? String(Math.floor(m / 12) - 1) : '');
  }
  function freqToMidi(f) { return 69 + 12 * Math.log2(f / 440); }
  function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function texNote(midi) { return noteName(midi, false).toLowerCase() + (Math.floor(midi / 12) - 1); }

  // ---------- Text tab import ----------

  const STD_TUNINGS = {
    4: [43, 38, 33, 28],             // bass, high to low: G2 D2 A1 E1
    5: [43, 38, 33, 28, 23],         // 5-string bass
    6: [64, 59, 55, 50, 45, 40],     // guitar, high to low
    7: [64, 59, 55, 50, 45, 40, 35]  // 7-string guitar
  };
  const TAB_BODY = /^[-0-9xX|hpbrs\/\\~v()<>^*=.:\s]+$/;

  // Splits "e|--0--|" into a label and its body, or returns null if it is not a tab line.
  function splitTabLine(line) {
    const raw = line.replace(/\t/g, '    ').replace(/\s+$/, '');
    const m = raw.match(/^\s*([A-Ga-g][#b]?|[1-7])?\s*([|:])?(.*)$/);
    if (!m) return null;
    let label = m[1] || '';
    let body = (m[2] ? m[2] : '') + m[3];
    // A label with no bar after it and the body not starting with "-" is likely text, not tab.
    if (label && !m[2] && !/^\s*-/.test(m[3])) return null;
    if (!TAB_BODY.test(body)) return null;
    const dashes = (body.match(/-/g) || []).length;
    if (dashes < 4 || dashes < body.replace(/\s/g, '').length * 0.4) return null;
    if (/^[1-7]$/.test(label)) label = '';
    // Trim a single leading bar so columns line up after the label.
    if (body[0] === '|' || body[0] === ':') body = body.slice(1);
    return { label, body };
  }

  function guessTuning(labels, count) {
    const std = STD_TUNINGS[count] || STD_TUNINGS[6].slice(0, count);
    if (!labels.every(Boolean)) return std.slice();
    return labels.map((lab, i) => {
      const pc = PC[lab.toLowerCase()];
      if (pc === undefined) return std[i];
      let best = std[i], bestD = 99;
      for (let o = 0; o < 9; o++) {
        const p = o * 12 + pc;
        const d = Math.abs(p - std[i]);
        if (d < bestD) { bestD = d; best = p; }
      }
      return best;
    });
  }

  // Finds groups of consecutive tab lines (one group = one "system" of strings).
  function findSystems(text) {
    const lines = String(text || '').split(/\r?\n/);
    const systems = [];
    let cur = [];
    const flush = () => {
      if (cur.length >= 4 && cur.length <= 7) systems.push(cur);
      cur = [];
    };
    for (const line of lines) {
      const t = splitTabLine(line);
      if (t) cur.push(t);
      else flush();
    }
    flush();
    return systems;
  }

  // Representable lengths in grid units (sixteenths), largest first.
  const PIECES16 = [[16, '1', false], [12, '2', true], [8, '2', false], [6, '4', true], [4, '4', false], [3, '8', true], [2, '8', false], [1, '16', false]];
  function splitLength(units) {
    const out = [];
    let left = units;
    while (left > 0) {
      const p = PIECES16.find(x => x[0] <= left);
      out.push(p);
      left -= p[0];
    }
    return out;
  }

  function parseSystem(sys, strings) {
    const n = sys.length;
    const width = Math.max(...sys.map(s => s.body.length));
    const rows = sys.map(s => s.body.padEnd(width, '-'));
    const events = new Map(); // col -> {notes:[{string,fret,dead,fx}]}
    const barCols = [];
    for (let c = 0; c < width; c++) {
      let bars = 0;
      for (let r = 0; r < n; r++) if (rows[r][c] === '|') bars++;
      if (bars >= Math.ceil(n / 2)) barCols.push(c);
    }
    for (let r = 0; r < n; r++) {
      const row = rows[r];
      for (let c = 0; c < width; c++) {
        const ch = row[c];
        let fret = null, dead = false, len = 1;
        if (/[0-9]/.test(ch) && !/[0-9]/.test(row[c - 1] || '')) {
          let s = ch;
          if (/[0-9]/.test(row[c + 1] || '') && Number(ch + row[c + 1]) <= 24) { s += row[c + 1]; len = 2; }
          fret = Number(s);
        } else if (ch === 'x' || ch === 'X') {
          fret = 0; dead = true;
        } else continue;
        // Effect marks right after the number.
        const after = row[c + len] || '';
        const fx = [];
        if (after === 'h' || after === 'p') fx.push('h');
        else if (after === 'b') fx.push('b (0 4)');
        else if (after === '/' || after === '\\' || after === 's') fx.push('sl');
        else if (after === '~' || after === 'v') fx.push('v');
        // Two-digit numbers on another string may be right-aligned one column later.
        let col = c;
        if (!events.has(col) && events.has(col - 1) && events.get(col - 1).wide) col = col - 1;
        if (!events.has(col)) events.set(col, { notes: [], wide: false });
        const ev = events.get(col);
        if (len === 2) ev.wide = true;
        if (!ev.notes.some(x => x.string === r + 1)) ev.notes.push({ string: r + 1, fret, dead, fx });
      }
    }
    const cols = [...events.keys()].sort((a, b) => a - b);
    // Bars: segments between bar columns. With no bar lines, eight notes per bar.
    const segments = [];
    if (barCols.length >= 2 || (barCols.length === 1 && barCols[0] > 0)) {
      const edges = [-1, ...barCols, width];
      for (let i = 0; i < edges.length - 1; i++) {
        const a = edges[i] + 1, b = edges[i + 1];
        const inside = cols.filter(c => c >= a && c < b);
        if (inside.length) segments.push({ start: a, end: b, cols: inside });
      }
    } else {
      for (let i = 0; i < cols.length; i += 8) segments.push({ fixedEighths: true, cols: cols.slice(i, i + 8) });
    }
    return segments.map(seg => ({ seg, events: seg.cols.map(c => events.get(c)) }));
  }

  // Turns one bar of columns into note lengths in sixteenths (negative = rest).
  function barUnits(seg) {
    if (seg.fixedEighths) return seg.cols.map(() => 2);
    const cols = seg.cols;
    const gaps = cols.map((c, i) => (i + 1 < cols.length ? cols[i + 1] : seg.end) - c);
    // The most common spacing between notes is the basic step.
    const tally = {};
    gaps.forEach(g => { tally[g] = (tally[g] || 0) + 1; });
    const step = Number(Object.keys(tally).sort((x, y) => tally[y] - tally[x] || x - y)[0]) || 1;
    const lead = Math.max(0, Math.floor((cols[0] - seg.start - 1) / step)); // a dash or two of padding is not a rest
    const steps = gaps.map(g => Math.max(1, Math.round(g / step)));
    const total = lead + steps.reduce((x, y) => x + y, 0);
    // Pick the note value that makes the bar closest to 4/4.
    const size = total <= 2 ? 8 : total <= 5 ? 4 : total <= 11 ? 2 : 1;
    const units = [];
    if (lead > 0) units.push(-lead * size);
    steps.forEach(n => units.push(n * size));
    let sum = units.reduce((x, y) => x + Math.abs(y), 0);
    if (sum < 16) units[units.length - 1] += 16 - sum; // let the last note ring to the bar line
    return units;
  }

  function barToTex(bar) {
    const { seg, events } = bar;
    const parts = [];
    const units = barUnits(seg);
    let ei = 0;
    for (const u of units) {
      if (u < 0) {
        for (const p of splitLength(-u)) parts.push('r.' + p[1] + (p[2] ? '{d}' : ''));
        continue;
      }
      const ev = events[ei++];
      const pieces = splitLength(u);
      pieces.forEach((p, k) => {
        const dur = '.' + p[1];
        const dot = p[2] ? 'd' : '';
        let notes;
        if (k === 0) {
          notes = ev.notes.map(nt => (nt.dead ? 'x' : nt.fret) + '.' + nt.string + (nt.fx.length ? '{' + nt.fx.join(' ') + '}' : ''));
        } else {
          notes = ev.notes.filter(nt => !nt.dead).map(nt => '-.' + nt.string);
          if (!notes.length) { parts.push('r' + dur + (dot ? '{d}' : '')); return; }
        }
        const body = notes.length === 1 ? notes[0] : '(' + notes.join(' ') + ')';
        parts.push(body + dur + (dot ? '{d}' : ''));
      });
    }
    return parts.join(' ');
  }

  // Converts pasted text tab into alphaTex. Returns {tex, bars, strings, tuning, warnings}.
  function textTabToAlphaTex(text, opts) {
    opts = opts || {};
    const systems = findSystems(text);
    if (!systems.length) return { tex: '', bars: 0, strings: 0, tuning: [], warnings: ['No tab lines found. Each string should be its own line, like e|--0--3--|.'] };
    const counts = {};
    systems.forEach(s => { counts[s.length] = (counts[s.length] || 0) + 1; });
    const strings = Number(Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0]);
    const used = systems.filter(s => s.length === strings);
    const warnings = [];
    if (used.length < systems.length) warnings.push('Skipped ' + (systems.length - used.length) + ' block(s) with a different number of strings.');
    const tuning = guessTuning(used[0].map(s => s.label), strings);
    const bars = [];
    for (const sys of used) for (const b of parseSystem(sys, strings)) bars.push(barToTex(b));
    if (!bars.length) warnings.push('Found tab lines but no notes in them.');
    const title = (opts.title || 'Pasted tab').replace(/["\\]/g, '');
    const tempo = Math.max(30, Math.min(300, Math.round(opts.tempo || 90)));
    const tex = '\\title "' + title + '"\n\\tempo ' + tempo + '\n\\tuning (' + tuning.map(texNote).join(' ') + ')\n' + bars.join(' |\n');
    return { tex, bars: bars.length, strings, tuning, warnings };
  }

  // ---------- Pitch detection (McLeod pitch method) ----------

  function rmsOf(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  // Returns {freq, clarity, rms}; freq is 0 when nothing clear is heard.
  function detectPitch(buf, sampleRate, opts) {
    opts = opts || {};
    const minF = opts.minFreq || 60, maxF = opts.maxFreq || 1400;
    const rms = rmsOf(buf);
    if (rms < (opts.minRms || 0.006)) return { freq: 0, clarity: 0, rms };
    const n = Math.min(buf.length, opts.window || 2048);
    const maxLag = Math.min(n - 2, Math.ceil(sampleRate / minF));
    const minLag = Math.max(2, Math.floor(sampleRate / maxF));
    const nsdf = new Float32Array(maxLag + 2);
    for (let tau = 0; tau <= maxLag + 1; tau++) {
      let acf = 0, m = 0;
      const lim = n - tau;
      for (let i = 0; i < lim; i++) {
        const a = buf[i], b = buf[i + tau];
        acf += a * b;
        m += a * a + b * b;
      }
      nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
    }
    // Key maxima between positive-going zero crossings.
    const peaks = [];
    let tau = 1;
    while (tau < maxLag && nsdf[tau] > 0) tau++;
    while (tau < maxLag) {
      while (tau < maxLag && nsdf[tau] <= 0) tau++;
      let best = -1, bestT = -1;
      while (tau < maxLag && nsdf[tau] > 0) {
        if (nsdf[tau] > best) { best = nsdf[tau]; bestT = tau; }
        tau++;
      }
      if (bestT > 0) peaks.push(bestT);
    }
    if (!peaks.length) return { freq: 0, clarity: 0, rms };
    let top = 0;
    for (const p of peaks) top = Math.max(top, nsdf[p]);
    const thresh = top * (opts.k || 0.9);
    let pick = -1;
    for (const p of peaks) if (nsdf[p] >= thresh && p >= minLag) { pick = p; break; }
    if (pick < 0) return { freq: 0, clarity: 0, rms };
    const y0 = nsdf[pick - 1], y1 = nsdf[pick], y2 = nsdf[pick + 1];
    const den = y0 - 2 * y1 + y2;
    const shift = den !== 0 ? (0.5 * (y0 - y2)) / den : 0;
    const period = pick + Math.max(-1, Math.min(1, shift));
    const freq = sampleRate / period;
    if (freq < minF * 0.9 || freq > maxF * 1.1) return { freq: 0, clarity: 0, rms };
    return { freq, clarity: y1, rms };
  }

  // ---------- Wait mode steps ----------

  // Builds the list of things to play, in playback order, from an alphaTab tick lookup.
  // Each step: {tick, beat, midis:[...], notes:[Note]}; rests and tied notes are skipped.
  function buildSteps(tickCache, trackIndex) {
    const steps = [];
    if (!tickCache) return steps;
    for (const mb of tickCache.masterBars) {
      let b = mb.firstBeat;
      while (b) {
        const notes = [];
        let first = null;
        for (const h of b.highlightedBeats) {
          const beat = h.beat;
          if (beat.voice.bar.staff.track.index !== trackIndex) continue;
          if (h.playbackStart !== b.start) continue;
          if (!first) first = beat;
          for (const nt of beat.notes) if (!nt.isTieDestination && !nt.isDead) notes.push(nt);
        }
        if (first && notes.length) {
          const midis = [...new Set(notes.map(nt => nt.realValue))].sort((x, y) => x - y);
          steps.push({ tick: mb.start + b.start, beat: first, midis, notes });
        }
        b = b.nextBeat;
      }
    }
    return steps;
  }

  // Does a heard pitch match what the step asks for?
  function matches(heardMidi, midis, forgiving, centsTol) {
    const tol = (centsTol || 45) / 100;
    for (const m of midis) {
      const d = heardMidi - m;
      if (Math.abs(d) <= tol) return true;
      if (forgiving) {
        const pc = ((d % 12) + 12) % 12;
        if (pc <= tol || 12 - pc <= tol) return true;
      }
    }
    return false;
  }

  const STRING_NAMES6 = ['high e', 'B', 'G', 'D', 'A', 'low E'];
  function describeNote(fret, stringFromTop, stringCount, midi) {
    const sname = stringCount === 6 ? 'the ' + STRING_NAMES6[stringFromTop - 1] + ' string' : 'string ' + stringFromTop;
    const where = fret === 0 ? 'open ' + sname.replace(/^the /, '') : 'fret ' + fret + ' on ' + sname;
    return where + ' (' + noteName(midi, false) + ')';
  }

  const TUNINGS = [
    { id: 'standard', name: 'Standard (E A D G B E)', notes: [40, 45, 50, 55, 59, 64] },
    { id: 'dropd', name: 'Drop D (D A D G B E)', notes: [38, 45, 50, 55, 59, 64] },
    { id: 'halfdown', name: 'Half step down (Eb)', notes: [39, 44, 49, 54, 58, 63] },
    { id: 'dadgad', name: 'DADGAD', notes: [38, 45, 50, 55, 57, 62] },
    { id: 'openg', name: 'Open G (D G D G B D)', notes: [38, 43, 50, 55, 59, 62] },
    { id: 'opend', name: 'Open D (D A D F# A D)', notes: [38, 45, 50, 54, 57, 62] }
  ];

  const api = { noteName, freqToMidi, midiToFreq, texNote, textTabToAlphaTex, findSystems, detectPitch, rmsOf, buildSteps, matches, describeNote, TUNINGS };
  (typeof window !== 'undefined' ? window : globalThis).TabCore = api;
})();
