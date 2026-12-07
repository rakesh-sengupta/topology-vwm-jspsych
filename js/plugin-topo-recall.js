/*
 * jsPsych 8 plugin: one continuous colour-report trial on a single canvas.
 *   fixation -> memory array -> pattern mask -> delay -> colour wheel (until click)
 *   -> [practice feedback] -> inter-trial interval
 * Phase changes are locked to animation frames (requestAnimationFrame); the onset of every phase is
 * time-stamped, so the measured array, mask and delay durations are saved with each trial.
 * Also exposes window.TopoDraw (geometry + drawing helpers), used for the rating displays.
 */
(function () {
  "use strict";

  /* ---------------- geometry + drawing ---------------- */
  function makeGeom(cfg, display) {
    // display: {px_per_cm, viewing_distance_cm}
    const d = display.viewing_distance_cm, ppcm = display.px_per_cm;
    const size = (deg) => 2 * d * Math.tan((deg * Math.PI) / 360) * ppcm; // extent centred on the line of sight
    const ecc = (deg) => d * Math.tan((deg * Math.PI) / 180) * ppcm;       // distance from fixation
    return {
      disc_r: size(cfg.disc_diameter_deg) / 2,
      ring_r: ecc(cfg.ring_radius_deg),
      fix: size(cfg.fixation_size_deg),
      mask_side: size(cfg.mask_patch_deg),
      wheel_r: ecc(cfg.wheel_radius_deg),
      wheel_w: ecc(cfg.wheel_radius_deg + cfg.wheel_width_deg / 2) - ecc(cfg.wheel_radius_deg - cfg.wheel_width_deg / 2),
      min_cursor_r: ecc(cfg.min_cursor_radius_deg),
      px_per_deg: size(1),
    };
  }

  function positions(cfg, geom, cx, cy, jitterDeg) {
    return cfg.base_angles_deg.map((a) => {
      const t = ((a + jitterDeg) * Math.PI) / 180;
      return { x: cx + geom.ring_r * Math.cos(t), y: cy - geom.ring_r * Math.sin(t) };
    });
  }

  function setupCanvas(canvas, w, h) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function clear(ctx, w, h, bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }

  function drawFixation(ctx, cx, cy, size) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2, size / 6);
    ctx.beginPath();
    ctx.moveTo(cx - size / 2, cy); ctx.lineTo(cx + size / 2, cy);
    ctx.moveTo(cx, cy - size / 2); ctx.lineTo(cx, cy + size / 2);
    ctx.stroke();
  }

  function drawDisc(ctx, x, y, r, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
  }

  function drawArray(ctx, pos, colours, wheelCss, r) {
    pos.forEach((p, i) => drawDisc(ctx, p.x, p.y, r, wheelCss[colours[i]]));
  }

  function drawMask(ctx, pos, side, cells, cellHues, wheelCss) {
    const c = side / cells;
    pos.forEach((p, k) => {
      for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
        ctx.fillStyle = wheelCss[cellHues[k][i * cells + j]];
        ctx.fillRect(p.x - side / 2 + i * c, p.y - side / 2 + j * c, Math.ceil(c), Math.ceil(c));
      }
    });
  }

  /** Pre-render the response wheel (hue h drawn at screen angle h + rotation, counter-clockwise). */
  function renderWheel(w, h, cx, cy, geom, rotationDeg, wheelCss) {
    const off = document.createElement("canvas");
    const ctx = setupCanvas(off, w, h);
    ctx.lineWidth = geom.wheel_w;
    for (let hue = 0; hue < 360; hue++) {
      const a0 = -((hue - 0.5 + rotationDeg) * Math.PI) / 180;
      const a1 = -((hue + 0.6 + rotationDeg) * Math.PI) / 180;
      ctx.strokeStyle = wheelCss[hue];
      ctx.beginPath(); ctx.arc(cx, cy, geom.wheel_r, a1, a0); ctx.stroke();
    }
    return off;
  }

  window.TopoDraw = { makeGeom, positions, setupCanvas, clear, drawFixation, drawDisc, drawArray, drawMask, renderWheel };

  /* ---------------- plugin ---------------- */
  const info = {
    name: "topo-recall",
    version: "1.0.0",
    parameters: {
      spec: { type: jsPsychModule.ParameterType.OBJECT, default: undefined },      // one entry from TopoDesign
      cfg: { type: jsPsychModule.ParameterType.OBJECT, default: undefined },       // TOPO_CONFIG
      display: { type: jsPsychModule.ParameterType.OBJECT, default: undefined },   // {px_per_cm, viewing_distance_cm, frame_ms}
      wheel: { type: jsPsychModule.ParameterType.OBJECT, default: undefined },     // TopoColour.buildWheel(...)
      background: { type: jsPsychModule.ParameterType.STRING, default: "rgb(128,128,128)" },
      feedback: { type: jsPsychModule.ParameterType.BOOL, default: false },
      fast: { type: jsPsychModule.ParameterType.BOOL, default: false },             // test only: one frame per timed phase
      expose: { type: jsPsychModule.ParameterType.BOOL, default: false },           // test only: window.__topoCurrent
    },
    data: {
      response_hue: { type: jsPsychModule.ParameterType.INT },
      error_deg: { type: jsPsychModule.ParameterType.INT },
      rt: { type: jsPsychModule.ParameterType.FLOAT },
      measured_array_ms: { type: jsPsychModule.ParameterType.FLOAT },
    },
  };

  const wrap180 = (x) => { const y = ((x % 360) + 540) % 360 - 180; return y === -180 ? 180 : y; };

  class TopoRecallPlugin {
    static info = info;
    constructor(jsPsych) { this.jsPsych = jsPsych; }

    trial(display_element, trial) {
      const cfg = trial.cfg, spec = trial.spec, wheelCss = trial.wheel.css;
      const W = window.innerWidth, H = window.innerHeight, cx = W / 2, cy = H / 2;
      display_element.innerHTML =
        `<canvas id="topo-canvas" style="position:fixed;left:0;top:0;cursor:none;display:block"></canvas>`;
      document.body.style.background = trial.background;
      const canvas = display_element.querySelector("#topo-canvas");
      const ctx = setupCanvas(canvas, W, H);
      const geom = makeGeom(cfg, trial.display);
      const pos = positions(cfg, geom, cx, cy, spec.rotation_jitter_deg);
      const maskHues = pos.map(() =>
        Array.from({ length: cfg.mask_cells * cfg.mask_cells }, () => Math.floor(Math.random() * 360)));
      const wheelImg = renderWheel(W, H, cx, cy, geom, spec.wheel_rotation_deg, wheelCss);
      const tp = pos[spec.target_pos];
      const fast = trial.fast;
      const halfFrame = (trial.display.frame_ms || 16.7) / 2;
      const T = (ms) => (fast ? 0 : ms);

      const phases = [
        { name: "fixation", ms: T(cfg.fixation_ms) },
        { name: "array", ms: T(spec.duration_ms) },
        { name: "mask", ms: T(cfg.mask_ms) },
        { name: "delay", ms: T(cfg.delay_ms) },
        { name: "response", ms: null },
      ];
      if (trial.feedback) phases.push({ name: "feedback", ms: fast ? 0 : 1200 });
      phases.push({ name: "iti", ms: T(cfg.iti_ms) });

      const onsets = {};
      let k = -1, phaseStart = 0, raf = null;
      let hue = null, moved = false, respHue = null, respTime = null, respOnsetPerf = null;

      const drawResponse = () => {
        clear(ctx, W, H, trial.background);
        ctx.drawImage(wheelImg, 0, 0, W, H);
        if (hue !== null) drawDisc(ctx, tp.x, tp.y, geom.disc_r, wheelCss[hue]);
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = cfg.probe_ring_width_px;
        ctx.beginPath(); ctx.arc(tp.x, tp.y, geom.disc_r + cfg.probe_ring_width_px, 0, 2 * Math.PI); ctx.stroke();
      };
      const drawFeedback = () => {
        clear(ctx, W, H, trial.background);
        const r = geom.disc_r * 1.4, dx = geom.px_per_deg * 2;
        drawDisc(ctx, cx - dx, cy, r, wheelCss[respHue]);
        drawDisc(ctx, cx + dx, cy, r, wheelCss[spec.target_hue]);
        ctx.fillStyle = "#ffffff"; ctx.font = "18px Arial, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("Your colour", cx - dx, cy + r + 26);
        ctx.fillText("Correct colour", cx + dx, cy + r + 26);
      };
      const draw = (name) => {
        if (name === "fixation" || name === "delay") { clear(ctx, W, H, trial.background); drawFixation(ctx, cx, cy, geom.fix); }
        else if (name === "array") { clear(ctx, W, H, trial.background); drawArray(ctx, pos, spec.colours, wheelCss, geom.disc_r); }
        else if (name === "mask") { clear(ctx, W, H, trial.background); drawMask(ctx, pos, geom.mask_side, cfg.mask_cells, maskHues, wheelCss); }
        else if (name === "response") drawResponse();
        else if (name === "feedback") drawFeedback();
        else clear(ctx, W, H, trial.background);
      };

      const onMove = (e) => {
        const dx = e.clientX - cx, dy = cy - e.clientY;
        if (Math.hypot(dx, dy) < geom.min_cursor_r) return;
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        hue = ((Math.round(ang - spec.wheel_rotation_deg) % 360) + 360) % 360;
        moved = true;
        drawResponse();
      };
      const onDown = (e) => {
        onMove(e);
        if (hue === null) return;
        respHue = hue;
        respTime = performance.now() - respOnsetPerf;
        canvas.removeEventListener("mousemove", onMove);
        canvas.removeEventListener("mousedown", onDown);
        canvas.style.cursor = "none";
        next(performance.now());
      };

      const next = (ts) => {
        k += 1;
        if (k >= phases.length) return finish();
        const ph = phases[k];
        phaseStart = ts;
        onsets[ph.name] = ts;
        draw(ph.name);
        if (ph.name === "response") {
          respOnsetPerf = ts;
          canvas.style.cursor = "crosshair";
          canvas.addEventListener("mousemove", onMove);
          canvas.addEventListener("mousedown", onDown);
          if (trial.expose) {
            window.__topoCurrent = { cx, cy, wheel_r: geom.wheel_r, wheel_rotation_deg: spec.wheel_rotation_deg,
              target_hue: spec.target_hue, adj1_hue: spec.adj1_hue, adj2_hue: spec.adj2_hue, diag_hue: spec.diag_hue,
              same_family_role: spec.same_family_role, arrangement: spec.arrangement, duration_ms: spec.duration_ms,
              trial_uid: Math.random() };
          }
        }
      };

      const tick = (ts) => {
        const ph = phases[k];
        if (ph && ph.ms !== null && ts - phaseStart >= ph.ms - halfFrame) next(ts);
        if (k < phases.length) raf = requestAnimationFrame(tick);
      };

      const finish = () => {
        cancelAnimationFrame(raf);
        if (trial.expose) window.__topoCurrent = null;
        const err = wrap180(respHue - spec.target_hue);
        const data = Object.assign({}, spec, {
          colours: spec.colours.join(";"),
          family: spec.family.join(""),
          response_hue: respHue,
          error_deg: err,
          adj1_err: wrap180(respHue - spec.adj1_hue),
          adj2_err: wrap180(respHue - spec.adj2_hue),
          diag_err: wrap180(respHue - spec.diag_hue),
          rt: +respTime.toFixed(1),
          mouse_moved: moved,
          measured_fixation_ms: +(onsets.array - onsets.fixation).toFixed(2),
          measured_array_ms: +(onsets.mask - onsets.array).toFixed(2),
          measured_mask_ms: +(onsets.delay - onsets.mask).toFixed(2),
          measured_delay_ms: +(onsets.response - onsets.delay).toFixed(2),
          px_per_deg: +geom.px_per_deg.toFixed(3),
        });
        display_element.innerHTML = "";
        this.jsPsych.finishTrial(data);
      };

      requestAnimationFrame((ts) => { next(ts); raf = requestAnimationFrame(tick); });
    }
  }

  window.jsPsychTopoRecall = TopoRecallPlugin;
})();
