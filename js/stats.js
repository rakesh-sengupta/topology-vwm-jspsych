/*
 * Mixture-model fitting and statistics for the analysis page. Exposes window.TopoStats.
 * analysis/analyze_topovwm.py implements exactly the same algorithms (same optimiser, starting
 * points and tolerances), so the two produce the same numbers.
 */
(function () {
  "use strict";
  const TWO_PI = 2 * Math.PI;
  const D2R = Math.PI / 180;

  /* ---------- von Mises ---------- */
  // log I0(k), Abramowitz & Stegun 9.8.1 / 9.8.2
  function logI0(x) {
    if (x <= 3.75) {
      const t = (x / 3.75) ** 2;
      return Math.log(1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813))))));
    }
    const t = 3.75 / x;
    const p = 0.39894228 + t * (0.01328592 + t * (0.00225319 + t * (-0.00157565 + t * (0.00916281 + t * (-0.02057706 + t * (0.02635537 + t * (-0.01647633 + t * 0.00392377)))))));
    return x - 0.5 * Math.log(x) + Math.log(p);
  }
  function vmPdf(x, k) { return Math.exp(k * Math.cos(x) - logI0(k)) / TWO_PI; }

  /* ---------- Nelder-Mead ---------- */
  function nelderMead(f, x0, step = 0.5, maxIter = 3000, fatol = 1e-8, xatol = 1e-6) {
    const n = x0.length;
    let simplex = [x0.slice()];
    for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += step; simplex.push(x); }
    let fs = simplex.map(f);
    for (let it = 0; it < maxIter; it++) {
      const idx = fs.map((v, i) => i).sort((a, b) => fs[a] - fs[b]);
      simplex = idx.map((i) => simplex[i]); fs = idx.map((i) => fs[i]);
      let fspread = 0, xspread = 0;
      for (let i = 1; i <= n; i++) {
        fspread = Math.max(fspread, Math.abs(fs[i] - fs[0]));
        for (let j = 0; j < n; j++) xspread = Math.max(xspread, Math.abs(simplex[i][j] - simplex[0][j]));
      }
      if (fspread <= fatol && xspread <= xatol) break;
      const c = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i][j] / n;
      const w = simplex[n];
      const xr = c.map((cj, j) => cj + (cj - w[j])), fr = f(xr);
      if (fr < fs[0]) {
        const xe = c.map((cj, j) => cj + 2 * (xr[j] - cj)), fe = f(xe);
        if (fe < fr) { simplex[n] = xe; fs[n] = fe; } else { simplex[n] = xr; fs[n] = fr; }
      } else if (fr < fs[n - 1]) {
        simplex[n] = xr; fs[n] = fr;
      } else {
        let xc, fc, ok;
        if (fr < fs[n]) { xc = c.map((cj, j) => cj + 0.5 * (xr[j] - cj)); fc = f(xc); ok = fc <= fr; }
        else { xc = c.map((cj, j) => cj + 0.5 * (w[j] - cj)); fc = f(xc); ok = fc < fs[n]; }
        if (ok) { simplex[n] = xc; fs[n] = fc; }
        else {
          for (let i = 1; i <= n; i++) {
            simplex[i] = simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j]));
            fs[i] = f(simplex[i]);
          }
        }
      }
    }
    let b = 0; for (let i = 1; i <= n; i++) if (fs[i] < fs[b]) b = i;
    return { x: simplex[b], fun: fs[b] };
  }

  function softmaxTail(z) { // weights for [z..., 0]
    const v = z.concat([0]); const m = Math.max(...v);
    const e = v.map((x) => Math.exp(x - m)); const s = e.reduce((a, b) => a + b, 0);
    return e.map((x) => x / s);
  }
  const kOf = (lk) => Math.exp(Math.min(6.5, Math.max(-5, lk)));

  /**
   * trials: [{e, a1, a2, d}] errors in degrees relative to target, adjacent 1/2 and diagonal non-targets.
   * Standard model (Bays et al., 2009): pT, pNT (spread equally over the 3 non-targets), pU.
   */
  function fitStandard(trials) {
    const E = trials.map((t) => [t.e * D2R, t.a1 * D2R, t.a2 * D2R, t.d * D2R]);
    const nll = (p) => {
      const k = kOf(p[0]), w = softmaxTail([p[1], p[2]]);
      let s = 0;
      for (const r of E) {
        const L = w[0] * vmPdf(r[0], k) + w[1] * (vmPdf(r[1], k) + vmPdf(r[2], k) + vmPdf(r[3], k)) / 3 + w[2] / TWO_PI;
        s -= Math.log(L + 1e-300);
      }
      return s;
    };
    let best = null;
    for (const s0 of [[Math.log(8), 2.5, 0.5], [Math.log(3), 1.5, 1.0], [Math.log(20), 3.0, 0.0]]) {
      const r = nelderMead(nll, s0);
      if (best === null || r.fun < best.fun) best = r;
    }
    const w = softmaxTail([best.x[1], best.x[2]]);
    return { kappa: kOf(best.x[0]), pT: w[0], pNT: w[1], pU: w[2], nll: best.fun };
  }

  /** Role-specific model: pT, pA (split equally over the two adjacent items), pD (diagonal), pU. */
  function fitRoles(trials) {
    const E = trials.map((t) => [t.e * D2R, t.a1 * D2R, t.a2 * D2R, t.d * D2R]);
    const nll = (p) => {
      const k = kOf(p[0]), w = softmaxTail([p[1], p[2], p[3]]);
      let s = 0;
      for (const r of E) {
        const L = w[0] * vmPdf(r[0], k) + w[1] * (vmPdf(r[1], k) + vmPdf(r[2], k)) / 2 + w[2] * vmPdf(r[3], k) + w[3] / TWO_PI;
        s -= Math.log(L + 1e-300);
      }
      return s;
    };
    let best = null;
    for (const s0 of [[Math.log(8), 3, 1, 0.5], [Math.log(4), 2, 0.5, 1], [Math.log(16), 3.5, 1.5, 0]]) {
      const r = nelderMead(nll, s0);
      if (best === null || r.fun < best.fun) best = r;
    }
    const w = softmaxTail([best.x[1], best.x[2], best.x[3]]);
    return { kappa: kOf(best.x[0]), pT: w[0], pA: w[1], pD: w[2], pU: w[3], nll: best.fun };
  }

  /* ---------- distributions ---------- */
  function lgamma(x) {
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61503916999185, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1; let a = c[0]; const t = x + g + 0.5;
    for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function betacf(a, b, x) {
    const MAXIT = 300, EPS = 3e-16, FPMIN = 1e-300;
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d;
      const del = d * c; h *= del; if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  function ibeta(x, a, b) { // regularised incomplete beta I_x(a, b)
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }
  function tTwoSidedP(t, df) { return ibeta(df / (df + t * t), df / 2, 0.5); }
  function tUpperP(t, df) { const p2 = tTwoSidedP(t, df) / 2; return t >= 0 ? p2 : 1 - p2; }

  /** JZS Bayes factor BF10 for a one-sample / paired t-test (Rouder et al., 2009), Cauchy scale r. */
  function jzsBF10(t, n, r = Math.SQRT1_2) {
    const nu = n - 1;
    const lnull = -((nu + 1) / 2) * Math.log(1 + (t * t) / nu);
    const f = (u) => {
      const g = Math.exp(u), a = 1 + n * g * r * r;
      const l = -0.5 * Math.log(a) - ((nu + 1) / 2) * Math.log(1 + (t * t) / (a * nu))
        - 0.5 * Math.log(2 * Math.PI) - 1.5 * u - 1 / (2 * g);
      return Math.exp(l - lnull + u);
    };
    const lo = -20, hi = 20, N = 4000, h = (hi - lo) / N;
    let s = f(lo) + f(hi);
    for (let i = 1; i < N; i++) s += (i % 2 ? 4 : 2) * f(lo + i * h);
    return (s * h) / 3;
  }

  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

  /** Paired / one-sample test on differences. tail: "two" | "greater". */
  function oneSample(diffs, tail = "two") {
    const n = diffs.length;
    if (n < 2) return { n, mean: n ? diffs[0] : NaN, sd: NaN, t: NaN, df: NaN, p: NaN, dz: NaN, bf10: NaN, bf01: NaN, tail };
    const m = mean(diffs), s = sd(diffs), t = m / (s / Math.sqrt(n)), df = n - 1;
    const p = tail === "greater" ? tUpperP(t, df) : tTwoSidedP(t, df);
    const bf10 = jzsBF10(t, n);
    return { n, mean: m, sd: s, t, df, p, dz: m / s, bf10, bf01: 1 / bf10, tail };
  }

  function pearson(x, y) {
    const n = x.length; if (n < 3) return { n, r: NaN, p: NaN };
    const mx = mean(x), my = mean(y);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    const r = sxy / Math.sqrt(sxx * syy), df = n - 2;
    const t = r * Math.sqrt(df / Math.max(1e-300, 1 - r * r));
    return { n, r, p: tTwoSidedP(t, df) };
  }

  window.TopoStats = { logI0, vmPdf, nelderMead, fitStandard, fitRoles, ibeta, tTwoSidedP, tUpperP, jzsBF10, oneSample, pearson, mean, sd };
})();
