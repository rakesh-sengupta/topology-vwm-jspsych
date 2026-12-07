/* Analysis page: load participant files, run TopoPipeline, show tables and figures, download a zip. */
(function () {
  "use strict";
  const P = window.TopoPipeline;
  const $ = (id) => document.getElementById(id);
  let FILES = [], RESULT = null, FIGS = {};

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // CSV/number formatting identical to analysis/analyze_topovwm.py
  function fmt(v) {
    if (v === undefined || v === null) return "";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number") { if (!isFinite(v)) return ""; return Number.isInteger(v) ? String(v) : v.toFixed(6); }
    return String(v);
  }
  const show = (v, d = 3) => (typeof v === "number" ? (isFinite(v) ? (Number.isInteger(v) ? String(v) : v.toFixed(d)) : "–") : v === undefined || v === null ? "–" : esc(v));
  function csv(rows, cols) {
    if (!cols) { cols = []; rows.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); })); }
    const q = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return [cols.join(","), ...rows.map((r) => cols.map((c) => q(fmt(r[c]))).join(","))].join("\r\n") + "\r\n";
  }
  function table(rows, cols, labels, digits) {
    return `<table class="t"><thead><tr>${cols.map((c, i) => `<th>${esc(labels ? labels[i] : c)}</th>`).join("")}</tr></thead><tbody>${
      rows.map((r) => `<tr class="${r.included === false ? "excl" : ""}">${cols.map((c) => `<td>${show(r[c], digits)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }

  /* ---------------- loading ---------------- */
  async function addFiles(list) {
    const msgs = [];
    for (const file of list) {
      if (!file.name.endsWith(".json")) { msgs.push(`${file.name}: not a .json file`); continue; }
      try {
        const f = JSON.parse(await file.text());
        if (f.schema !== "topovwm/1") { msgs.push(`${file.name}: not a topology-VWM data file`); continue; }
        f._file = file.name;
        if (!FILES.some((g) => g._file === f._file)) FILES.push(f);
      } catch (e) { msgs.push(`${file.name}: could not be read (${e.message})`); }
    }
    const nt = FILES.filter((f) => f.test).length, np = FILES.filter((f) => f.session_type === "pilot").length;
    $("loaded").innerHTML = `${FILES.length} file(s) loaded` + (nt ? ` · ${nt} test` : "") + (np ? ` · ${np} pilot` : "") +
      (msgs.length ? `<div class="warn">${msgs.map(esc).join("<br>")}</div>` : "");
    $("run").disabled = FILES.length === 0;
  }

  /* ---------------- figures (SVG) ---------------- */
  function niceTicks(lo, hi, n = 4) {
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
    for (let v = a; v <= b + step / 2; v += step) out.push(+v.toFixed(10));
    return { ticks: out, lo: a, hi: b, dec: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (step / mag === 2.5 ? 1 : 0) };
  }
  const C = { seg: "#2f6db5", int: "#c8553d", ink: "#222", grid: "#e3e3e3", muted: "#777" };
  function svgWrap(w, h, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial, Helvetica, sans-serif" font-size="12"><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
  }

  function errorHistograms(trials, durs) {
    const W = 840, H = 600, pw = 340, ph = 200, bins = 36;
    const panels = [], data = {};
    let maxP = 0;
    for (const a of ["seg", "int"]) for (const d of durs) {
      const e = trials.filter((t) => t.arrangement === a && t.duration_ms === d).map((t) => t.error_deg);
      const h = new Array(bins).fill(0);
      e.forEach((x) => { h[Math.min(bins - 1, Math.floor((x + 180) / 10))] += 1; });
      const p = h.map((c) => (e.length ? c / e.length : 0));
      maxP = Math.max(maxP, ...p); data[`${a}_${d}`] = { p, n: e.length };
    }
    const nt = niceTicks(0, Math.max(0.05, maxP), 4);
    let i = 0;
    for (const a of ["seg", "int"]) for (const d of [durs[0], durs[durs.length - 1]]) {
      const ox = 70 + (i % 2) * (pw + 60), oy = 44 + Math.floor(i / 2) * (ph + 80), { p, n } = data[`${a}_${d}`];
      const x = (deg) => ox + ((deg + 180) / 360) * pw, y = (v) => oy + ph - (v / nt.hi) * ph;
      let s = `<text x="${ox}" y="${oy - 12}" font-weight="bold" fill="${C[a]}">${a === "seg" ? "Segregated" : "Interleaved"}, ${d} ms</text><text x="${ox + pw}" y="${oy - 12}" text-anchor="end" fill="${C.muted}">${n} trials</text>`;
      for (const g of nt.ticks) s += `<line x1="${ox}" x2="${ox + pw}" y1="${y(g)}" y2="${y(g)}" stroke="${C.grid}"/><text x="${ox - 6}" y="${y(g) + 4}" text-anchor="end" fill="${C.muted}">${g.toFixed(nt.dec)}</text>`;
      for (const m of [-120, -60, 60, 120]) s += `<line x1="${x(m)}" x2="${x(m)}" y1="${oy}" y2="${oy + ph}" stroke="${Math.abs(m) === 60 ? C.ink : C.muted}" stroke-dasharray="${Math.abs(m) === 60 ? "4 3" : "1 3"}"/>`;
      p.forEach((v, b) => { s += `<rect x="${x(-180 + b * 10) + 0.5}" y="${y(v)}" width="${pw / bins - 1}" height="${oy + ph - y(v)}" fill="${C[a]}" opacity="0.85"/>`; });
      for (const t of [-180, -120, -60, 0, 60, 120, 180]) s += `<text x="${x(t)}" y="${oy + ph + 16}" text-anchor="middle" fill="${C.muted}">${t}</text>`;
      panels.push(s); i++;
    }
    const foot = `<text x="${W / 2}" y="${H - 30}" text-anchor="middle">Response error (degrees from the correct colour)</text>
      <text x="${W / 2}" y="${H - 12}" text-anchor="middle" fill="${C.muted}" font-size="11">Dashed lines at ±60°: the same-family colour · dotted lines at ±120°: the other family</text>
      <text x="18" y="${44 + ph + 40}" transform="rotate(-90 18 ${44 + ph + 40})" text-anchor="middle">Proportion of trials</text>`;
    return svgWrap(W, H, panels.join("") + foot);
  }

  function pairedPlot(title, labA, labB, pairs, yLab, colA, colB) {
    const W = 360, H = 320, ox = 70, oy = 40, pw = 250, ph = 220;
    const vals = pairs.flat().filter((v) => isFinite(v));
    if (!vals.length) return svgWrap(W, H, `<text x="20" y="40">${esc(title)}: no data</text>`);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo >= 0 && lo < (hi - lo)) lo = 0;
    if (hi === lo) { hi += 1; lo -= lo > 0 ? Math.min(1, lo) : 0; }
    const nt = niceTicks(lo, hi, 4); lo = nt.lo; hi = nt.hi;
    const y = (v) => oy + ph - ((v - lo) / (hi - lo)) * ph, xA = ox + 60, xB = ox + pw - 60;
    let s = `<text x="${W / 2}" y="22" text-anchor="middle" font-weight="bold">${esc(title)}</text>`;
    for (const v of nt.ticks) s += `<line x1="${ox}" x2="${ox + pw}" y1="${y(v)}" y2="${y(v)}" stroke="${C.grid}"/><text x="${ox - 6}" y="${y(v) + 4}" text-anchor="end" fill="${C.muted}">${v.toFixed(nt.dec)}</text>`;
    pairs.forEach(([a, b]) => { s += `<line x1="${xA}" x2="${xB}" y1="${y(a)}" y2="${y(b)}" stroke="#bbb"/><circle cx="${xA}" cy="${y(a)}" r="3.5" fill="${colA}" opacity="0.7"/><circle cx="${xB}" cy="${y(b)}" r="3.5" fill="${colB}" opacity="0.7"/>`; });
    const S = window.TopoStats;
    [[0, xA, colA], [1, xB, colB]].forEach(([k, x, col]) => {
      const v = pairs.map((p) => p[k]); if (v.length < 1) return;
      const m = S.mean(v), se = v.length > 1 ? S.sd(v) / Math.sqrt(v.length) : 0;
      s += `<line x1="${x + 16}" x2="${x + 16}" y1="${y(m - se)}" y2="${y(m + se)}" stroke="${C.ink}" stroke-width="2"/><rect x="${x + 11}" y="${y(m) - 5}" width="10" height="10" fill="${col}" stroke="${C.ink}"/>`;
    });
    s += `<text x="${xA}" y="${oy + ph + 18}" text-anchor="middle">${esc(labA)}</text><text x="${xB}" y="${oy + ph + 18}" text-anchor="middle">${esc(labB)}</text>`;
    s += `<text x="16" y="${oy + ph / 2}" transform="rotate(-90 16 ${oy + ph / 2})" text-anchor="middle">${esc(yLab)}</text>`;
    s += `<text x="${W / 2}" y="${H - 8}" text-anchor="middle" fill="${C.muted}" font-size="11">Lines: participants · squares: mean ± SE (n = ${pairs.length})</text>`;
    return svgWrap(W, H, s);
  }

  /* ---------------- results ---------------- */
  function verdict(t) {
    if (!isFinite(t.p)) return "not enough participants";
    const sig = t.p < 0.05;
    if (t.test === "H4") return t.bf01 > 3 ? "evidence for no difference (BF01 > 3)" : t.bf10 > 3 ? "evidence for a difference (BF10 > 3)" : "inconclusive (neither BF > 3)";
    if (t.test === "H1prime") return sig ? "predicted direction, p < .05 (one-sided)" : "not significant";
    return sig ? "p < .05" : "not significant";
  }

  async function run() {
    $("run").disabled = true;
    $("status").textContent = "Fitting mixture models…";
    const opts = { includeTest: $("opt-test").checked, includePilot: $("opt-pilot").checked, applyExclusions: $("opt-excl").checked };
    const copies = FILES.slice();
    $("status").textContent = `Fitting mixture models for ${copies.length} file(s)… (a few seconds per file)`;
    await new Promise((r) => setTimeout(r, 50));
    RESULT = P.analyse(copies, opts);
    render(opts);
    $("status").textContent = "";
    $("run").disabled = false;
  }

  function render(opts) {
    const R = RESULT, inc = R.participants.filter((p) => p.included);
    if (!R.participants.length) {
      const nt = FILES.filter((f) => f.test).length, np = FILES.filter((f) => f.session_type === "pilot" && !f.test).length;
      $("results").innerHTML = `<div class="note"><b>No files to analyse with these options.</b>
        ${nt ? `${nt} test-mode file(s) are hidden: tick <i>include test-mode files</i>. ` : ""}${np ? `${np} pilot session(s) are hidden: tick <i>include pilot sessions</i>.` : ""}</div>`;
      $("dl").disabled = true;
      return;
    }
    const durs = [...new Set(R.fits.map((f) => f.duration_ms))].sort((a, b) => a - b);
    const [ds, dl] = [durs[0], durs[durs.length - 1]];
    const nEx = R.participants.length - inc.length;
    let h = `<div class="note"><b>Preliminary.</b> ${inc.length} participant(s) included${nEx ? `, ${nEx} excluded` : ""}.
      With small samples these estimates are unstable; confirmatory tests are run only at the pre-registered n.
      ${opts.includeTest ? "Test-mode files are included. " : ""}${opts.includePilot ? "Pilot sessions are included. " : ""}</div>`;

    h += `<h2>1. Participants and data quality</h2>` + table(R.participants,
      ["participant_id", "session_type", "test", "fast", "n_main_trials", "duration_min", "refresh_hz", "mean_array_ms_short", "mean_array_ms_long", "median_rt_ms", "prop_fast_rt", "pU_seg_long", "ishihara", "fullscreen_exits", "included", "exclusion_reasons"],
      ["code", "session", "test", "fast", "main trials", "minutes", "Hz", `array ms (${ds})`, `array ms (${dl})`, "median RT", "RT<200 ms", `pU seg_${dl}`, "Ishihara", "fs exits", opts.applyExclusions ? "included" : "included (rules off)", opts.applyExclusions ? "exclusion reasons" : "would be excluded for"], 2);

    h += `<h2>2. Hypothesis tests</h2><p class="small">Paired tests on per-participant estimates (role-specific mixture model unless stated). BF = JZS Bayes factor, Cauchy prior scale √2/2.</p>`;
    h += `<table class="t"><thead><tr><th>test</th><th>what is compared</th><th>n</th><th>mean diff</th><th>t (df)</th><th>p</th><th>d<sub>z</sub></th><th>BF10</th><th>BF01</th><th>reading</th></tr></thead><tbody>${
      R.tests.map((t) => `<tr><td><b>${t.test === "H1prime" ? "H1′" : t.test}</b></td><td>${esc(t.description)}</td><td>${t.n}</td><td>${show(t.mean_diff, 4)}</td>
        <td>${isFinite(t.t) ? `${t.t.toFixed(2)} (${t.df})` : "–"}</td><td>${isFinite(t.p) ? (t.p < 0.001 ? "< .001" : t.p.toFixed(3)) : "–"}${t.tail === "greater" ? " <span class='small'>one-sided</span>" : ""}</td>
        <td>${show(t.dz, 2)}</td><td>${show(t.bf10, 2)}</td><td>${show(t.bf01, 2)}</td><td>${verdict(t)}</td></tr>`).join("")}
      <tr><td><b>E1</b></td><td>${esc(R.exploratory.description)}</td><td>${R.exploratory.n}</td><td colspan="2">r = ${show(R.exploratory.r, 3)}</td><td>${show(R.exploratory.p, 3)}</td><td colspan="4">exploratory</td></tr></tbody></table>`;

    h += `<h2>3. Condition means (included participants)</h2>` + table(R.means.map((m) => {
      const o = { cell: m.cell, n: m.n_participants };
      for (const k of ["mae_deg", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU", "std_pNT"]) o[k] = isFinite(m[`${k}_mean`]) ? `${m[`${k}_mean`].toFixed(k.includes("kappa") || k === "mae_deg" ? 2 : 3)} ± ${isFinite(m[`${k}_se`]) ? m[`${k}_se`].toFixed(k.includes("kappa") || k === "mae_deg" ? 2 : 3) : "–"}` : "–";
      return o;
    }), ["cell", "n", "mae_deg", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU", "std_pNT"],
    ["cell", "n", "mean |error| (°)", "κ", "p target", "p adjacent swap", "p diagonal swap", "p guess", "p swap (standard model)"]);

    const incSet = new Set(inc.map((p) => p.participant_id));
    const trials = R.trialRows.filter((t) => t.included);
    const pp = R.perP;
    FIGS = {
      "fig_error_histograms.svg": errorHistograms(trials, durs),
      "fig_H1prime_diagonal_swaps.svg": pairedPlot("Diagonal swaps (H1′)", "Segregated", "Interleaved", pp.map((p) => [p.pD_seg, p.pD_int]), "p diagonal swap", C.seg, C.int),
      "fig_H2_precision_by_duration.svg": pairedPlot("Precision by encoding time (H2)", `${ds} ms`, `${dl} ms`, pp.map((p) => [p.k_short, p.k_long]), "κ", "#6a6a6a", "#222"),
      "fig_H4_precision_by_arrangement.svg": pairedPlot("Precision by arrangement (H4)", "Segregated", "Interleaved", pp.map((p) => [p.k_seg, p.k_int]), "κ", C.seg, C.int),
      "fig_grouping_ratings.svg": pairedPlot("Grouping ratings", "Segregated", "Interleaved",
        R.participants.filter((p) => incSet.has(p.participant_id) && isFinite(p.rating_seg)).map((p) => [p.rating_seg, p.rating_int]), "rating (1–7)", C.seg, C.int),
    };
    h += `<h2>4. Figures</h2><div class="figs">${Object.values(FIGS).map((s) => `<div class="fig">${s}</div>`).join("")}</div>`;

    h += `<h2>5. Fits per participant and cell</h2>` + table(R.fits, P.FIT_COLS.filter((c) => !c.endsWith("nll")), null, 3);
    if (R.feedback.length) {
      h += `<h2>6. Pilot feedback</h2>` + R.feedback.map((f) => `<div class="fb"><b>${esc(f.participant_id)}</b><ul>${
        Object.entries(f).filter(([k]) => k !== "participant_id").map(([k, v]) => `<li><i>${esc(k.replace("fb_", ""))}:</i> ${esc(v || "—")}</li>`).join("")}</ul></div>`).join("");
    }
    $("results").innerHTML = h;
    $("dl").disabled = false;
  }

  function downloadZip() {
    const R = RESULT; if (!R) return;
    const files = [
      { name: "participants.csv", text: csv(R.participants, P.PART_COLS) },
      { name: "fits.csv", text: csv(R.fits, P.FIT_COLS) },
      { name: "condition_means.csv", text: csv(R.means) },
      { name: "tests.csv", text: csv(R.tests.concat([R.exploratory]), P.TEST_COLS.concat(["r"])) },
      { name: "trials.csv", text: csv(R.trialRows) },
    ];
    if (R.feedback.length) files.push({ name: "pilot_feedback.csv", text: csv(R.feedback) });
    Object.entries(FIGS).forEach(([n, s]) => files.push({ name: n, text: s }));
    const blob = TopoZip.make(files);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    a.download = `topovwm_analysis_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  window.addEventListener("DOMContentLoaded", () => {
    const drop = $("drop");
    $("pick").addEventListener("change", (e) => addFiles([...e.target.files]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); });
    $("clear").addEventListener("click", () => { FILES = []; RESULT = null; $("loaded").textContent = "No files loaded"; $("results").innerHTML = ""; $("run").disabled = true; $("dl").disabled = true; });
    $("run").addEventListener("click", run);
    $("dl").addEventListener("click", downloadZip);
  });
  window.__topoAnalysis = { get result() { return RESULT; }, csv, fmt };
})();
