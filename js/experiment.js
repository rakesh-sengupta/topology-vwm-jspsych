/*
 * Binding topology x encoding duration: continuous colour report (MVP pilot design v1.1).
 * Timeline: researcher setup -> full screen -> refresh check -> instructions -> practice (24)
 *           -> 8 blocks (384 trials) with breaks -> grouping ratings -> [pilot feedback] -> save.
 */
(function () {
  "use strict";
  const CFG = window.TOPO_CONFIG;
  const APP_VERSION = "1.0.0";
  const PARTIAL_KEY = "topovwm_partial";

  /* ---------------- URL options ---------------- */
  const q = new URLSearchParams(window.location.search);
  const TEST = q.get("test") === "1";
  const FAST = TEST && q.get("fast") === "1";
  const TPC = TEST && q.get("tpc") ? Math.max(1, parseInt(q.get("tpc"), 10)) : CFG.trials_per_cell;
  const PRACTICE_PC = TEST && q.get("ppc") !== null ? Math.max(0, parseInt(q.get("ppc"), 10)) : CFG.practice_trials_per_cell;
  const PID_PREFILL = (q.get("pid") || "").replace(/[^A-Za-z0-9_-]/g, "");

  /* ---------------- state ---------------- */
  const seed = (() => {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; }
    catch (e) { return Math.floor(Math.random() * 2 ** 32); }
  })();
  const rnd = TopoDesign.mulberry32(seed);
  const space = CFG.colour_spaces[CFG.colour_space];
  const WHEEL = TopoColour.buildWheel(space);
  const BG = CFG.background === "lab_grey" ? WHEEL.greyCss : CFG.background;
  const state = {
    started_at: new Date().toISOString(),
    participant_id: null, session_type: null, setup: {}, display: null,
    fullscreen_exits: 0, saved_name: null,
  };
  const nBlocks = Math.min(CFG.n_blocks, TPC);
  const BLOCKS = TopoDesign.mainBlocks(CFG, TPC, nBlocks, rnd);
  const PRACTICE = PRACTICE_PC > 0 ? TopoDesign.practice(CFG, PRACTICE_PC, rnd) : [];
  const RATINGS = TopoDesign.ratingDisplays(CFG, CFG.rating_displays_per_arrangement, rnd);
  const nMain = BLOCKS.reduce((s, b) => s + b.length, 0);

  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && state.display) state.fullscreen_exits += 1;
  });

  const jsPsych = initJsPsych({
    display_element: "jspsych-target",
    on_data_update: (data) => { if (data.trial_type === "topo-recall" && !data.practice) savePartial(); },
  });

  /* ---------------- helpers ---------------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const page = (html) => `<div class="topo-page">${html}</div>`;
  const banner = () => (TEST ? `<div class="topo-banner">TEST MODE${FAST ? " · FAST (not for data)" : ""} · ${TPC} trials per cell</div>` : "");
  const stamp = () => {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  };

  function recallRows() {
    return jsPsych.data.get().filter({ trial_type: "topo-recall" }).values().map((r) => {
      const o = Object.assign({}, r);
      delete o.trial_type; delete o.internal_node_id; delete o.time_elapsed; delete o.trial_index_jspsych;
      return o;
    });
  }

  function buildFile(complete) {
    const fin = new Date();
    const ratings = jsPsych.data.get().filter({ task: "rating" }).values().map((r) => ({
      display_id: r.display_id, arrangement: r.arrangement, start_pos: r.start_pos,
      pair_orientation: r.pair_orientation, colours: r.colours, rating: r.rating, rt: r.rt,
    }));
    const fb = jsPsych.data.get().filter({ task: "pilot_feedback" }).values()[0];
    return {
      schema: "topovwm/1",
      study: CFG.study_name, design_version: CFG.design_version, app_version: APP_VERSION,
      participant_id: state.participant_id, session_type: state.session_type,
      test: TEST, fast: FAST, complete,
      started_at: state.started_at, finished_at: fin.toISOString(),
      duration_min: +((fin - new Date(state.started_at)) / 60000).toFixed(2),
      seed, trials_per_cell: TPC, n_blocks: nBlocks,
      display: state.display, setup: state.setup, fullscreen_exits: state.fullscreen_exits,
      trials: recallRows(), ratings, pilot_feedback: fb ? fb.response : null,
      config: CFG, user_agent: navigator.userAgent,
    };
  }

  function fileName(f) {
    return `topovwm_${f.participant_id}_${f.session_type}${f.test ? "_TEST" : ""}${f.complete ? "" : "_PARTIAL"}_${stamp()}.json`;
  }

  function download(obj, name) {
    const blob = new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  function savePartial() {
    try { localStorage.setItem(PARTIAL_KEY, JSON.stringify(buildFile(false))); } catch (e) { /* storage full or blocked */ }
  }
  function readPartial() {
    try { const s = localStorage.getItem(PARTIAL_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }

  /** Static display for the grouping ratings, drawn to an image at the correct visual angle. */
  function ratingImage(d) {
    const geom = TopoDraw.makeGeom(CFG, state.display);
    const half = Math.ceil(geom.ring_r + geom.disc_r * 2 + 10);
    const cv = document.createElement("canvas");
    const ctx = TopoDraw.setupCanvas(cv, 2 * half, 2 * half);
    TopoDraw.clear(ctx, 2 * half, 2 * half, BG);
    const pos = TopoDraw.positions(CFG, geom, half, half, d.rotation_jitter_deg);
    TopoDraw.drawArray(ctx, pos, d.colours, WHEEL.css, geom.disc_r);
    return `<img src="${cv.toDataURL("image/png")}" style="width:${2 * half}px;height:${2 * half}px;display:block;margin:0 auto 18px">`;
  }

  /* ---------------- 1. researcher setup ---------------- */
  const setupTrial = {
    type: jsPsychSurveyHtmlForm,
    preamble: () => {
      const p = readPartial();
      const rec = p && p.trials && p.trials.length
        ? `<div class="topo-warn">An unfinished session is stored on this computer (${esc(p.participant_id)}, ${p.trials.filter((t) => !t.practice).length} main trials, started ${esc(p.started_at)}).
           <button type="button" class="jspsych-btn" id="dl-partial">Download it</button>
           <button type="button" class="jspsych-btn" id="rm-partial">Discard it</button></div>` : "";
      return banner() + `<h2>Researcher setup</h2>${rec}
        <p>Colour space: <b>${esc(CFG.colour_space)}</b> (${WHEEL.nClipped} of 360 hues outside the sRGB gamut).
        Screen: ${window.screen.width} × ${window.screen.height} px, device pixel ratio ${window.devicePixelRatio || 1}.</p>`;
    },
    html: `
      <table class="topo-form">
        <tr><td>Participant code</td><td><input name="pid1" required autocomplete="off" pattern="[A-Za-z0-9_\-]+" value="${esc(PID_PREFILL)}"></td></tr>
        <tr><td>Participant code again</td><td><input name="pid2" required autocomplete="off" pattern="[A-Za-z0-9_\-]+" value="${esc(PID_PREFILL)}"></td></tr>
        <tr><td>Session type</td><td><label><input type="radio" name="session_type" value="real" required> Real</label>
            <label><input type="radio" name="session_type" value="pilot"> Pilot</label></td></tr>
        <tr><td>Screen image width (cm)</td><td><input name="screen_width_cm" type="number" step="0.1" min="10" max="200" required value="${CFG.screen_width_cm}"></td></tr>
        <tr><td>Viewing distance (cm)</td><td><input name="viewing_distance_cm" type="number" step="0.5" min="20" max="200" required value="${CFG.viewing_distance_cm}"></td></tr>
        <tr><td>Ishihara screen</td><td><label><input type="radio" name="ishihara" value="pass" required> Pass</label>
            <label><input type="radio" name="ishihara" value="fail"> Fail</label>
            <label><input type="radio" name="ishihara" value="not_done"> Not done</label></td></tr>
        <tr><td>Consent form signed</td><td><input type="checkbox" name="consent" value="yes" required></td></tr>
        <tr><td>Chinrest set</td><td><input type="checkbox" name="chinrest" value="yes"></td></tr>
      </table>
      <p class="topo-small">After <b>Start</b> the browser goes full screen. Then hand the mouse to the participant.</p>
      <p class="topo-small"><a href="analyze.html" target="_blank" rel="noopener">Open the analysis page</a></p>`,
    button_label: "Start",
    data: { task: "setup" },
    on_load: () => {
      const dl = document.getElementById("dl-partial"), rm = document.getElementById("rm-partial");
      if (dl) dl.onclick = () => { const p = readPartial(); if (p) download(p, fileName(p)); };
      if (rm) rm.onclick = () => { try { localStorage.removeItem(PARTIAL_KEY); } catch (e) {} rm.parentElement.remove(); };
    },
    on_finish: (data) => {
      const r = data.response;
      data.ok = r.pid1 === r.pid2 && /^[A-Za-z0-9_-]+$/.test(r.pid1);
      if (!data.ok) return;
      state.participant_id = r.pid1;
      state.session_type = r.session_type;
      state.setup = { ishihara: r.ishihara, consent: r.consent === "yes", chinrest: r.chinrest === "yes" };
      state.screen_width_cm = parseFloat(r.screen_width_cm);
      state.viewing_distance_cm = parseFloat(r.viewing_distance_cm);
      jsPsych.data.addProperties({ participant_id: r.pid1 });
    },
  };
  const mismatch = {
    timeline: [{
      type: jsPsychHtmlButtonResponse,
      stimulus: page("<p>The two participant codes do not match, or contain characters other than letters, digits, - and _. Please enter them again.</p>"),
      choices: ["Back"],
    }],
    conditional_function: () => !jsPsych.data.get().last(1).values()[0].ok,
  };
  const setupLoop = {
    timeline: [setupTrial, mismatch],
    loop_function: () => !jsPsych.data.get().filter({ task: "setup" }).last(1).values()[0].ok,
  };

  /* ---------------- 2. full screen + display check ---------------- */
  const fullscreen = {
    type: jsPsychFullscreen, fullscreen_mode: true,
    message: page("<p>The task runs in full screen.</p>"), button_label: "Go full screen",
  };

  const measureDisplay = {
    type: jsPsychCallFunction, async: true,
    func: (done) => {
      jsPsych.getDisplayElement().innerHTML = page("<p style='text-align:center'>One moment…</p>");
      const stamps = [];
      const step = (ts) => { stamps.push(ts); if (stamps.length < 121) requestAnimationFrame(step); else fin(); };
      const fin = () => {
        const diffs = stamps.slice(1).map((t, i) => t - stamps[i]).sort((a, b) => a - b);
        const frame_ms = diffs[Math.floor(diffs.length / 2)];
        const px_per_cm = window.screen.width / state.screen_width_cm;
        state.display = {
          screen_px: [window.screen.width, window.screen.height],
          window_px: [window.innerWidth, window.innerHeight],
          device_pixel_ratio: window.devicePixelRatio || 1,
          screen_width_cm: state.screen_width_cm, viewing_distance_cm: state.viewing_distance_cm,
          px_per_cm: +px_per_cm.toFixed(4), frame_ms: +frame_ms.toFixed(3), refresh_hz: +(1000 / frame_ms).toFixed(1),
          colour_space: CFG.colour_space, colour_space_spec: space, clipped_hues: WHEEL.nClipped,
          background: BG, fullscreen: !!document.fullscreenElement,
        };
        const geom = TopoDraw.makeGeom(CFG, state.display);
        state.display.px_per_deg = +geom.px_per_deg.toFixed(3);
        state.display.wheel_fits = geom.wheel_r + geom.wheel_w / 2 < Math.min(window.innerWidth, window.innerHeight) / 2;
        done(state.display);
      };
      requestAnimationFrame(step);
    },
    data: { task: "display_check" },
  };

  const displayWarning = {
    timeline: [{
      type: jsPsychHtmlButtonResponse,
      stimulus: () => page(`<h3>Check the display (researcher)</h3>
        <p>Refresh rate ≈ ${state.display.refresh_hz} Hz; 1° = ${state.display.px_per_deg} px.</p>
        ${state.display.wheel_fits ? "" : "<p class='topo-warn'>The colour wheel does not fit on this screen at this viewing distance.</p>"}
        ${Math.abs(state.display.refresh_hz - 60) > 3 && Math.abs(state.display.refresh_hz - 120) > 3 && Math.abs(state.display.refresh_hz - 144) > 4 ? "<p class='topo-warn'>Unusual refresh rate: 100 ms will be rounded to whole frames (see the measured durations in the data).</p>" : ""}
        <p>Continue only if this is acceptable.</p>`),
      choices: ["Continue"],
    }],
    conditional_function: () => !state.display.wheel_fits || (Math.abs(state.display.refresh_hz - 60) > 3 && Math.abs(state.display.refresh_hz - 120) > 3 && Math.abs(state.display.refresh_hz - 144) > 4),
  };

  /* ---------------- 3. instructions ---------------- */
  const instructions = {
    type: jsPsychInstructions, show_clickable_nav: true, button_label_next: "Next", button_label_previous: "Back",
    pages: [
      page(`<h2>Remembering colours</h2>
        <p>On each trial you will see four coloured circles for a very short time.</p>
        <p>Try to remember the colour of each circle and where it was.</p>`),
      page(`<h3>What happens on a trial</h3>
        <ol class="topo-list">
          <li>A small white <b>+</b> appears in the middle. Keep your eyes on it the whole time.</li>
          <li>Four coloured circles flash briefly, then a patch of mixed colours covers them.</li>
          <li>The screen goes blank except for the +. Hold the colours in mind.</li>
          <li>A colour ring appears, and a white outline marks where one of the circles was.</li>
        </ol>`),
      page(`<h3>Giving your answer</h3>
        <p>Move the mouse around the colour ring. The circle inside the white outline changes to the colour you are pointing at.</p>
        <p>When it matches the colour that was in that place, <b>click</b>.</p>
        <p>There is no time limit. Be as accurate as you can. If you are not sure, make your best guess.</p>
        <p>The ring is turned to a new position on every trial, so the same colour is not always in the same place.</p>`),
      page(`<h3>Practice</h3>
        <p>First there are ${PRACTICE.length} practice trials. After each one you will see your colour next to the correct colour.</p>
        <p>Rest your chin on the chinrest and keep your eyes on the + whenever it is on the screen.</p>`),
    ].filter((p, i) => PRACTICE.length || i < 3),
    data: { task: "instructions" },
  };

  const recallTrial = (spec, extra, feedback) => ({
    type: jsPsychTopoRecall,
    spec, cfg: CFG, wheel: WHEEL, background: BG, feedback, fast: FAST, expose: TEST,
    display: () => state.display,
    data: Object.assign({ task: "recall" }, extra),
  });

  /* ---------------- 4. practice + main blocks ---------------- */
  const practiceTrials = PRACTICE.map((s, i) => recallTrial(s, { practice: true, block: 0, trial_in_block: i + 1 },
    CFG.practice_feedback));

  const startMain = {
    type: jsPsychHtmlButtonResponse,
    stimulus: page(`<h3>The main task</h3>
      <p>${PRACTICE.length ? "That was the practice. From now on you will not see the correct colour." : "You will not see the correct colour after your answers."}</p>
      <p>There are ${nBlocks} parts with a short rest after each one. The whole task takes about half an hour.</p>`),
    choices: ["Start"], data: { task: "start_main" },
  };

  let mainIndex = 0;
  const mainTimeline = [];
  BLOCKS.forEach((block, b) => {
    block.forEach((s, i) => {
      mainIndex += 1;
      mainTimeline.push(recallTrial(s, { practice: false, block: b + 1, trial_in_block: i + 1, main_trial: mainIndex }, false));
    });
    if (b < BLOCKS.length - 1) {
      mainTimeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: page(`<p>Part ${b + 1} of ${BLOCKS.length} done.</p><p>Take a short rest. Continue when you are ready.</p>`),
        choices: ["Continue"], data: { task: "break", block: b + 1 },
        on_start: () => { document.body.style.background = BG; },
      });
    }
  });

  /* ---------------- 5. grouping ratings ---------------- */
  const ratingIntro = {
    type: jsPsychHtmlButtonResponse,
    stimulus: page(`<h3>One last short part</h3>
      <p>You will now see ${RATINGS.length} pictures of four circles. There is no time limit, and nothing to remember.</p>
      <p>For each picture, say how strongly the circles look like they form <b>groups</b>.</p>`),
    choices: ["Start"], data: { task: "rating_intro" },
    on_start: () => { document.body.style.background = BG; },
  };
  const ratingTrials = RATINGS.map((d) => ({
    type: jsPsychHtmlButtonResponse,
    stimulus: () => ratingImage(d) +
      `<p class="topo-rate-q">How strongly do the circles look like they form groups?</p>
       <p class="topo-small">1 = not at all &nbsp;·&nbsp; 7 = very strongly</p>`,
    choices: ["1", "2", "3", "4", "5", "6", "7"],
    data: { task: "rating", display_id: d.display_id, arrangement: d.arrangement, start_pos: d.start_pos,
            pair_orientation: d.pair_orientation, colours: d.colours.join(";") },
    on_finish: (data) => { data.rating = data.response + 1; },
  }));

  /* ---------------- 6. pilot feedback ---------------- */
  const pilotFeedback = {
    timeline: [{
      type: jsPsychSurveyHtmlForm,
      preamble: "<h3>Pilot questions</h3><p>Your answers help us improve the task. Short answers are fine.</p>",
      html: `<div class="topo-fb">
        <p>1. Were the instructions clear? What was unclear?</p><textarea name="fb_instructions" rows="2"></textarea>
        <p>2. At the shortest displays, could you see the colours at all?</p><textarea name="fb_short_display" rows="2"></textarea>
        <p>3. Did you use any strategy (for example grouping similar colours, or naming them)?</p><textarea name="fb_strategy" rows="2"></textarea>
        <p>4. Was anything uncomfortable or confusing (the chinrest, the screen, the mouse, the colour ring)?</p><textarea name="fb_comfort" rows="2"></textarea>
        <p>5. How long did the task feel? Was it tiring?</p><textarea name="fb_length" rows="2"></textarea>
      </div>`,
      button_label: "Submit", data: { task: "pilot_feedback" },
    }],
    conditional_function: () => state.session_type === "pilot",
  };

  /* ---------------- 7. save + end ---------------- */
  const save = {
    type: jsPsychCallFunction,
    func: () => {
      const f = buildFile(true);
      state.saved_name = fileName(f);
      state.saved_file = f;
      download(f, state.saved_name);
      try { localStorage.removeItem(PARTIAL_KEY); } catch (e) {}
      return state.saved_name;
    },
    data: { task: "save" },
  };
  const exitFs = { type: jsPsychFullscreen, fullscreen_mode: false, delay_after: 0 };
  const end = {
    type: jsPsychHtmlButtonResponse,
    stimulus: () => page(`<h2>Thank you, you are done.</h2>
      <p>Please let the researcher know you have finished.</p>
      <hr><p class="topo-small">Researcher: the data file <b id="topo-fname">${esc(state.saved_name)}</b> has been downloaded
      (${state.saved_file.trials.filter((t) => !t.practice).length} main trials, ${state.saved_file.ratings.length} ratings).
      Move it to the lab's data folder.</p>`),
    choices: ["Download again", "Finish"],
    on_finish: (data) => { if (data.response === 0) download(state.saved_file, state.saved_name); },
    data: { task: "end" },
  };
  const endLoop = { timeline: [end], loop_function: (d) => d.values()[0].response === 0 };

  const timeline = [setupLoop, fullscreen, measureDisplay, displayWarning, instructions];
  if (PRACTICE.length) timeline.push(...practiceTrials);
  timeline.push(startMain, ...mainTimeline, ratingIntro, ...ratingTrials, pilotFeedback, save, exitFs, endLoop);

  window.__topoInfo = { TEST, FAST, TPC, nMain, nBlocks, nPractice: PRACTICE.length, nRatings: RATINGS.length };
  jsPsych.run(timeline);
})();
