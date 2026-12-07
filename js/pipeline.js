/*
 * From saved participant files to analysis tables. Exposes window.TopoPipeline.
 * Mirrors analysis/analyze_topovwm.py step for step.
 */
(function () {
  "use strict";
  const S = window.TopoStats;

  const FIT_COLS = ["participant_id", "cell", "arrangement", "duration_ms", "n_trials", "mae_deg",
    "std_kappa", "std_pT", "std_pNT", "std_pU", "std_nll", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU", "role_nll"];
  const PART_COLS = ["participant_id", "file", "session_type", "test", "fast", "complete", "n_main_trials", "expected_main_trials",
    "duration_min", "refresh_hz", "px_per_deg", "colour_space", "clipped_hues", "ishihara", "fullscreen_exits",
    "median_rt_ms", "prop_fast_rt", "pU_seg_long", "mean_array_ms_short", "mean_array_ms_long",
    "rating_seg", "rating_int", "included", "exclusion_reasons"];
  const TEST_COLS = ["test", "description", "tail", "n", "mean_diff", "sd_diff", "t", "df", "p", "dz", "bf10", "bf01"];
  const MEAN_PARAMS = ["mae_deg", "std_kappa", "std_pT", "std_pNT", "std_pU", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU"];

  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const meanOr = (a) => (a.length ? S.mean(a) : NaN);

  function analyse(files, opts) {
    opts = Object.assign({ includeTest: false, includePilot: false, applyExclusions: true, progress: null }, opts || {});
    const use = files
      .filter((f) => f && f.schema === "topovwm/1")
      .filter((f) => opts.includeTest || !f.test)
      .filter((f) => opts.includePilot || f.session_type !== "pilot")
      .sort((a, b) => (a.participant_id < b.participant_id ? -1 : a.participant_id > b.participant_id ? 1 :
        a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : 0));

    const participants = [], fits = [], trialRows = [], feedback = [], perP = [];
    const seen = new Set();
    use.forEach((f, fi) => {
      if (opts.progress) opts.progress(fi, use.length, f.participant_id);
      const cfg = f.config, ex = cfg.exclusion;
      const durs = cfg.durations_ms.slice().sort((a, b) => a - b);
      const short = durs[0], long = durs[durs.length - 1];
      const main = f.trials.filter((t) => !t.practice);
      const expected = 4 * f.trials_per_cell;
      const rts = main.map((t) => t.rt);
      const propFast = rts.length ? rts.filter((r) => r < ex.fast_rt_ms).length / rts.length : NaN;
      const rSeg = f.ratings.filter((r) => r.arrangement === "seg").map((r) => r.rating);
      const rInt = f.ratings.filter((r) => r.arrangement === "int").map((r) => r.rating);

      const cellFits = {};
      for (const arr of ["seg", "int"]) for (const d of durs) {
        const cell = `${arr}_${d}`;
        const tr = main.filter((t) => t.arrangement === arr && t.duration_ms === d)
          .map((t) => ({ e: t.error_deg, a1: t.adj1_err, a2: t.adj2_err, d: t.diag_err }));
        const row = { participant_id: f.participant_id, cell, arrangement: arr, duration_ms: d, n_trials: tr.length };
        if (tr.length >= 2) {
          const s = S.fitStandard(tr), r = S.fitRoles(tr);
          Object.assign(row, { mae_deg: S.mean(tr.map((x) => Math.abs(x.e))),
            std_kappa: s.kappa, std_pT: s.pT, std_pNT: s.pNT, std_pU: s.pU, std_nll: s.nll,
            role_kappa: r.kappa, role_pT: r.pT, role_pA: r.pA, role_pD: r.pD, role_pU: r.pU, role_nll: r.nll });
        }
        cellFits[cell] = row;
        fits.push(row);
      }

      const reasons = [];
      if (seen.has(f.participant_id)) reasons.push("duplicate participant code (earlier file kept)");
      if (f.setup && f.setup.ishihara === "fail") reasons.push("failed Ishihara screen");
      if (!f.complete || main.length < expected) reasons.push("incomplete session");
      const pUlong = cellFits[`seg_${long}`].std_pU;
      if (pUlong > ex.max_pU_easiest_cell) reasons.push(`guess rate ${pUlong.toFixed(2)} in seg_${long} > ${ex.max_pU_easiest_cell}`);
      if (propFast > ex.max_prop_fast_rt) reasons.push(`${(100 * propFast).toFixed(1)}% responses < ${ex.fast_rt_ms} ms`);
      seen.add(f.participant_id);
      const included = !opts.applyExclusions ? !reasons.some((r) => r.startsWith("duplicate")) : reasons.length === 0;

      participants.push({
        participant_id: f.participant_id, file: f._file || "", session_type: f.session_type, test: f.test, fast: f.fast,
        complete: f.complete, n_main_trials: main.length, expected_main_trials: expected, duration_min: f.duration_min,
        refresh_hz: f.display.refresh_hz, px_per_deg: f.display.px_per_deg, colour_space: f.display.colour_space,
        clipped_hues: f.display.clipped_hues, ishihara: f.setup ? f.setup.ishihara : "", fullscreen_exits: f.fullscreen_exits,
        median_rt_ms: rts.length ? median(rts) : NaN, prop_fast_rt: propFast, pU_seg_long: pUlong,
        mean_array_ms_short: meanOr(main.filter((t) => t.duration_ms === short).map((t) => t.measured_array_ms)),
        mean_array_ms_long: meanOr(main.filter((t) => t.duration_ms === long).map((t) => t.measured_array_ms)),
        rating_seg: meanOr(rSeg), rating_int: meanOr(rInt),
        included, exclusion_reasons: reasons.join("; "),
      });
      main.forEach((t) => trialRows.push(Object.assign({ included }, t)));
      if (f.pilot_feedback) feedback.push(Object.assign({ participant_id: f.participant_id }, f.pilot_feedback));
      if (included) {
        const g = (c, k) => cellFits[c][k];
        perP.push({
          pid: f.participant_id,
          pD_seg: (g(`seg_${short}`, "role_pD") + g(`seg_${long}`, "role_pD")) / 2,
          pD_int: (g(`int_${short}`, "role_pD") + g(`int_${long}`, "role_pD")) / 2,
          k_short: (g(`seg_${short}`, "role_kappa") + g(`int_${short}`, "role_kappa")) / 2,
          k_long: (g(`seg_${long}`, "role_kappa") + g(`int_${long}`, "role_kappa")) / 2,
          k_seg: (g(`seg_${short}`, "role_kappa") + g(`seg_${long}`, "role_kappa")) / 2,
          k_int: (g(`int_${short}`, "role_kappa") + g(`int_${long}`, "role_kappa")) / 2,
          pNT_seg: (g(`seg_${short}`, "std_pNT") + g(`seg_${long}`, "std_pNT")) / 2,
          pNT_int: (g(`int_${short}`, "std_pNT") + g(`int_${long}`, "std_pNT")) / 2,
          mae_inter: (g(`int_${short}`, "mae_deg") - g(`seg_${short}`, "mae_deg")) - (g(`int_${long}`, "mae_deg") - g(`seg_${long}`, "mae_deg")),
          rating_diff: meanOr(rSeg) - meanOr(rInt),
        });
      }
    });

    // condition means over included participants
    const incl = new Set(participants.filter((p) => p.included).map((p) => p.participant_id));
    const cells = [...new Set(fits.map((r) => r.cell))];
    const means = cells.map((cell) => {
      const rows = fits.filter((r) => r.cell === cell && incl.has(r.participant_id) && r.std_kappa !== undefined);
      const out = { cell, n_participants: rows.length };
      for (const k of MEAN_PARAMS) {
        const v = rows.map((r) => r[k]);
        out[`${k}_mean`] = v.length ? S.mean(v) : NaN;
        out[`${k}_se`] = v.length > 1 ? S.sd(v) / Math.sqrt(v.length) : NaN;
      }
      return out;
    });

    const T = (name, desc, diffs, tail) => Object.assign({ test: name, description: desc }, S.oneSample(diffs, tail));
    const tests = [
      T("H1prime", "Diagonal-swap rate pD: interleaved minus segregated (role model, mean of durations)", perP.map((p) => p.pD_int - p.pD_seg), "greater"),
      T("H2", "Precision kappa: long minus short encoding (role model, mean of arrangements)", perP.map((p) => p.k_long - p.k_short), "two"),
      T("H4", "Precision kappa: interleaved minus segregated (role model); BF01 > 3 supports no difference", perP.map((p) => p.k_int - p.k_seg), "two"),
      T("S1", "Total swap rate pNT: interleaved minus segregated (standard model)", perP.map((p) => p.pNT_int - p.pNT_seg), "two"),
      T("S2", "Mean absolute error: arrangement x duration interaction ((int-seg) short minus (int-seg) long)", perP.map((p) => p.mae_inter), "two"),
    ].map((r) => ({ test: r.test, description: r.description, tail: r.tail, n: r.n, mean_diff: r.mean, sd_diff: r.sd,
      t: r.t, df: r.df, p: r.p, dz: r.dz, bf10: r.bf10, bf01: r.bf01 }));
    const ok = perP.filter((p) => isFinite(p.rating_diff));
    const cor = S.pearson(ok.map((p) => p.rating_diff), ok.map((p) => p.pD_int - p.pD_seg));
    const exploratory = { test: "E1", description: "Correlation: grouping-rating difference (seg minus int) with H1prime effect", n: cor.n, r: cor.r, p: cor.p };

    return { participants, fits, means, tests, exploratory, trialRows, feedback, perP };
  }

  window.TopoPipeline = { analyse, FIT_COLS, PART_COLS, TEST_COLS, MEAN_PARAMS };
})();
