/*
 * Trial-list generation for the 2 (arrangement) x 2 (duration) design. Exposes window.TopoDesign.
 *
 * Positions 0..3 are the corners of a square, in order around it (0 top-right, 1 top-left,
 * 2 bottom-left, 3 bottom-right), so positions i and i+1 (mod 4) are adjacent and i and i+2 diagonal.
 *   segregated  : family A at s, s+1; family B at s+2, s+3   (same-family items adjacent)
 *   interleaved : family A at s, s+2; family B at s+1, s+3   (same-family items diagonal)
 * s even -> family A pair is horizontal (segregated) ; s odd -> vertical. Balanced within each cell.
 */
(function () {
  "use strict";

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const mod = (x, n) => ((x % n) + n) % n;
  function shuffle(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** One display: colours (integer hues 0..359) at positions 0..3. */
  function makeDisplay(arrangement, s, rnd, cfg) {
    const c = Math.floor(rnd() * 360);
    const half = cfg.within_family_deg / 2;
    const famA = shuffle([mod(c - half, 360), mod(c + half, 360)], rnd);
    const cB = c + cfg.family_offset_deg;
    const famB = shuffle([mod(cB - half, 360), mod(cB + half, 360)], rnd);
    const colours = new Array(4), family = new Array(4);
    const posA = arrangement === "seg" ? [s, s + 1] : [s, s + 2];
    const posB = arrangement === "seg" ? [s + 2, s + 3] : [s + 1, s + 3];
    posA.forEach((p, i) => { colours[mod(p, 4)] = famA[i]; family[mod(p, 4)] = "A"; });
    posB.forEach((p, i) => { colours[mod(p, 4)] = famB[i]; family[mod(p, 4)] = "B"; });
    const jitter = (rnd() * 2 - 1) * cfg.rotation_jitter_deg;
    const orient = arrangement === "seg" ? (s % 2 === 0 ? "horizontal" : "vertical") : (s % 2 === 0 ? "diag_02" : "diag_13");
    return { arrangement, start_pos: s, pair_orientation: orient,
             family_centre: c, colours, family, rotation_jitter_deg: +jitter.toFixed(3) };
  }

  function makeTrial(arrangement, duration, target, sParity, rnd, cfg) {
    const s = sParity + 2 * Math.floor(rnd() * 2); // 0/2 or 1/3
    const d = makeDisplay(arrangement, s, rnd, cfg);
    const adj1 = mod(target + 1, 4), adj2 = mod(target + 3, 4), diag = mod(target + 2, 4);
    const sameFam = [0, 1, 2, 3].find((p) => p !== target && d.family[p] === d.family[target]);
    return Object.assign(d, {
      duration_ms: duration,
      cell: `${arrangement}_${duration}`,
      target_pos: target,
      target_hue: d.colours[target],
      adj1_pos: adj1, adj2_pos: adj2, diag_pos: diag,
      adj1_hue: d.colours[adj1], adj2_hue: d.colours[adj2], diag_hue: d.colours[diag],
      same_family_pos: sameFam,
      same_family_role: sameFam === diag ? "diag" : "adj",
      wheel_rotation_deg: Math.floor(rnd() * 360),
    });
  }

  /** Trials for one cell, balanced over target position (4) x pair orientation (2). */
  function cellTrials(arrangement, duration, n, rnd, cfg) {
    const combos = [];
    for (let t = 0; t < 4; t++) for (let o = 0; o < 2; o++) combos.push([t, o]);
    const out = [];
    const order = shuffle(combos.slice(), rnd);
    for (let i = 0; i < n; i++) {
      if (i % combos.length === 0 && i > 0) shuffle(order, rnd);
      const [t, o] = order[i % combos.length];
      out.push(makeTrial(arrangement, duration, t, o, rnd, cfg));
    }
    return shuffle(out, rnd);
  }

  function cells(cfg) {
    const out = [];
    for (const a of ["seg", "int"]) for (const d of cfg.durations_ms) out.push([a, d]);
    return out;
  }

  /** Main task: array of blocks; every block holds an equal share of every cell, shuffled. */
  function mainBlocks(cfg, tpc, nBlocks, rnd) {
    const blocks = Array.from({ length: nBlocks }, () => []);
    for (const [a, d] of cells(cfg)) {
      cellTrials(a, d, tpc, rnd, cfg).forEach((tr, i) => blocks[i % nBlocks].push(tr));
    }
    return blocks.map((b) => shuffle(b, rnd));
  }

  function practice(cfg, perCell, rnd) {
    let out = [];
    for (const [a, d] of cells(cfg)) out = out.concat(cellTrials(a, d, perCell, rnd, cfg));
    return shuffle(out, rnd);
  }

  function ratingDisplays(cfg, perArr, rnd) {
    const out = [];
    for (const a of ["seg", "int"]) {
      for (let i = 0; i < perArr; i++) out.push(makeDisplay(a, Math.floor(rnd() * 4), rnd, cfg));
    }
    return shuffle(out, rnd).map((d, i) => Object.assign(d, { display_id: `R${i + 1}` }));
  }

  window.TopoDesign = { mulberry32, mainBlocks, practice, ratingDisplays, mod };
})();
