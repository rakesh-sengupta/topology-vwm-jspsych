# Binding topology × encoding duration: colour-report task (jsPsych)

The minimal viable pilot from *MVP Pilot Design v1.1* (24 Nov 2026), built with jsPsych 8 for in-lab sessions.
Computational Cognition Laboratory, Krea University. PI Rakesh Sengupta; co-supervisor Varun Viswanathan;
student contributor Parijat Dey.

Four coloured discs are shown briefly, masked, and held for 900 ms; the participant then reports the colour of one
disc on a colour wheel. The design crosses **arrangement** (segregated: same-family colours adjacent; interleaved:
same-family colours diagonal) with **encoding duration** (100 vs 400 ms). The colours on screen are generated the same
way in both arrangements; only their positions differ.

The folder also holds the analysis: `analyze.html` fits the mixture models and runs the pre-registered tests in the
browser, and `analysis/analyze_topovwm.py` produces the same tables from the command line.

---

## Running a session

Everything the task needs is in this folder (jsPsych is bundled in `lib/`), so it runs offline.

1. Copy the folder to the lab computer. Open `index.html` in **Chrome or Edge**.
2. **Researcher setup screen:** enter the participant code twice, choose *Real* or *Pilot*, check the screen width and
   viewing distance, record the Ishihara result, and tick *Consent form signed*. Press **Start**.
3. The task goes full screen and measures the refresh rate. If the colour wheel would not fit, or the refresh rate is
   unusual, a researcher-only warning appears before the instructions.
4. Hand over the mouse. The participant reads four instruction pages, does 24 practice trials (with feedback), then
   384 main trials in 8 parts with a rest after each, then rates 8 displays for grouping.
5. At the end a JSON file downloads automatically. The last screen shows its name and has a **Download again** button.
   Move the file to the lab's data folder.

Pilot sessions (*Pilot* on the setup screen) end with five short feedback questions (instructions, visibility at
100 ms, strategies, comfort, length). Real participants never see them.

**If the browser closes mid-session**, the trials completed so far are kept on that computer. The next time
`index.html` is opened, the setup screen offers *Download it* (saved with `_PARTIAL` in the name) or *Discard it*.

### URL options

| Option | Effect |
|---|---|
| `index.html?pid=P014` | pre-fills the participant code |
| `index.html?test=1` | marks the file as test data (red banner on the setup screen) |
| `…?test=1&tpc=8` | 8 trials per cell instead of 96 (quick run-through) |
| `…?test=1&ppc=0` | skip practice |
| `…?test=1&fast=1` | every timed phase lasts one frame: for checking the flow and the analysis only, **never for data** |

### Lab set-up (once per computer)

- Measure the **visible width of the screen image** in cm and the **chinrest-to-screen distance**, and put both in
  `config.js` (`screen_width_cm`, `viewing_distance_cm`). Sizes are computed from these, so 1.2° stays 1.2°.
- Use the monitor's sRGB mode at a fixed brightness; turn off night light / True Tone / adaptive brightness.
  If a colorimeter is available, measure the background and a few wheel colours and keep the readings with the data.
- Use one monitor for every participant. 60 Hz or 120 Hz is ideal; at other rates 100 ms is rounded to whole frames,
  which the data record (see *Timing*).
- Keep Chrome's hardware acceleration on.

### Colours

Colours come from a circle of fixed lightness in CIELAB space. The default (`colour_space: "in_gamut"`, L = 54,
centre a = 28, b = 4, radius 52) is the largest such circle that fits inside the sRGB gamut, so every one of the 360
hues is displayed exactly. Zhang & Luck's (2008) circle (L = 70, a = 20, b = 38, radius 60) is available as
`"zhang_luck_2008"`, but on an sRGB monitor 201 of its 360 hues fall outside the gamut and are clipped, so
neighbouring hues are no longer equally spaced. The setup screen and every data file record how many hues were clipped.
The background is the grey of the same lightness (CIELAB L, 0, 0).

On each trial a family centre *c* is drawn at random. Family A = {*c* − 30°, *c* + 30°}; family B = {*c* + 150°,
*c* + 210°}. Within-family colours are 60° apart; the nearest colours from different families are 120° apart.

---

## What happens on a trial

| Phase | Duration | Screen |
|---|---|---|
| Fixation | 500 ms | white + (0.3°) |
| Memory array | 100 or 400 ms | four discs (1.2°) at the corners of a square, 5° from fixation; whole layout rotated by U(−10°, +10°) |
| Mask | 100 ms | a 4 × 4 patch of random wheel colours (1.5°) at each disc position |
| Delay | 900 ms | white + |
| Response | until click | colour wheel (radius 8°, randomly rotated each trial) with a white ring at the tested position; the disc inside shows the colour under the cursor; cursor visible only here |
| Feedback (practice only) | 1200 ms | the participant's colour next to the correct colour |
| Inter-trial interval | 800 ms | blank |

### Timing

All phases run on one canvas and change on animation frames (`requestAnimationFrame`); each phase onset is
time-stamped and the measured fixation, array, mask and delay durations are saved with every trial. In a test run at
60 Hz the measured array durations were 99.9–100.1 ms (100 ms) and 399.9–400.0 ms (400 ms). The analysis page shows the
mean measured array duration for each participant. A photodiode check on the lab monitor is still needed before
data collection: these time-stamps record when frames were drawn, not when light left the screen.

### Randomisation and balance

Each cell has 96 trials, balanced over target position (4) × pair orientation (2), 12 of each combination.
In segregated displays the same-family pair is horizontal on half the trials and vertical on the other half;
in interleaved displays each diagonal holds family A equally often. Every block of 48 contains 12 trials of each
cell, in random order. The random seed is saved in the file.

---

## The data file

One JSON file per session: `topovwm_<code>_<real|pilot>[_TEST][_PARTIAL]_<YYYYMMDD-HHMM>.json`.

Top level: participant code, session type, test/fast flags, start and finish times, seed, display calibration
(`px_per_deg`, `refresh_hz`, screen size, colour space, clipped hues), setup answers (Ishihara, consent, chinrest),
number of full-screen exits, the full `config`, and:

- `trials`: one row per colour-report trial (practice rows have `practice: true`). Key columns:
  `arrangement`, `duration_ms`, `cell`, `block`, `target_pos`, `colours` (hues at positions 0–3), `family`
  (e.g. `AABB`), `target_hue`, `adj1_hue`, `adj2_hue`, `diag_hue`, `same_family_role` (`adj` or `diag`),
  `wheel_rotation_deg`, `response_hue`, `error_deg` (−179…180), `adj1_err`, `adj2_err`, `diag_err`, `rt` (ms from
  wheel onset), `measured_array_ms`, `measured_mask_ms`, `measured_delay_ms`.
- `ratings`: the 8 grouping ratings (1–7) with each display's arrangement and colours.
- `pilot_feedback`: the five pilot answers, or `null`.

---

## Analysing the data

### In the browser: `analyze.html`

Open `analyze.html` (also linked from the setup screen), drop in the data files, and press **Analyse**. Nothing is
uploaded; 10 participants take a few seconds. Options: include test-mode files, include pilot sessions, and apply the
pre-registered exclusions (on by default; when off, the page shows which rule each participant would break).

The page shows:

1. **Participants and data quality:** trials, minutes, refresh rate, measured array durations, median RT, share of
   responses under 200 ms, guess rate in segregated / 400 ms, Ishihara, full-screen exits, and exclusion reasons.
2. **Hypothesis tests** (labelled preliminary, with n):
   - **H1′** diagonal-swap rate pD, interleaved minus segregated (one-sided);
   - **H2** κ, 400 ms minus 100 ms (positive control);
   - **H4** κ, interleaved minus segregated, with BF01 (> 3 supports no difference);
   - **S1** total swap rate (standard model), **S2** arrangement × duration interaction on mean absolute error;
   - **E1** correlation of the grouping-rating difference with the H1′ effect (exploratory).
   Each row gives n, mean difference, t (df), p, d<sub>z</sub>, BF10 and BF01 (JZS Bayes factor, Cauchy prior √2/2).
3. **Condition means** ± SE for mean absolute error and every mixture parameter.
4. **Figures:** error distributions per cell (with the same-family and other-family colours marked), and paired
   plots for diagonal swaps, κ by duration, κ by arrangement, and grouping ratings.
5. **Fits** for every participant × cell, and (for pilot sessions) the feedback answers.

**Download tables + figures (.zip)** gives `participants.csv`, `fits.csv`, `condition_means.csv`, `tests.csv`,
`trials.csv`, `pilot_feedback.csv` (if any) and the five figures as SVG.

### With Python

```bash
python3 analysis/analyze_topovwm.py path/to/data_folder -o path/to/output_folder [--include-test] [--include-pilot] [--no-exclusions]
```

Standard library only. It writes the same CSV files as the browser page; `tests/check_analysis.py` loads the same
files into `analyze.html` and compares every value (largest difference in our checks: 1 in the 6th decimal).

### The models

For each participant and cell, two mixture models are fitted by maximum likelihood (Nelder–Mead from three starting
points, best fit kept):

- **Standard** (Bays, Catalao & Husain, 2009): target von Mises (κ), swaps spread equally over the three
  non-targets (pNT), uniform guesses (pU).
- **Role-specific** (the design's primary model): target (pT), swaps to the two adjacent items (pA, split equally),
  swaps to the diagonal item (pD), guesses (pU), one κ.

H1′, H2 and H4 use the role-specific model, averaging each participant's estimates over the other factor.

### Exclusions (pre-registered, applied automatically)

Failed Ishihara screen; incomplete session; guess rate pU > .50 in segregated / 400 ms (standard model); more than
10% of responses under 200 ms. A second file with the same participant code is flagged and the earlier one kept.
Thresholds are in `config.js` under `exclusion`.

---

## How it was checked

- **End-to-end runs** in headless Chromium with simulated participants (`tests/bot.py`), which answer each trial by
  sampling from a known mixture and click the wheel at the right place. Nine full sessions (408 trials each) produced
  complete files; every intended colour was recorded exactly; design balance and the colour rules held on every trial.
- **A simulated pilot study:** nine bot participants with realistic response times (≈ 300 ms) and a built-in diagonal-swap
  effect (+0.03 to +0.06 in interleaved displays), κ = 4–8 at 100 ms and 9–14 at 400 ms, and κ unaffected by
  arrangement; plus one deliberate guesser and one interrupted session. The analysis excluded exactly those two
  (guess rate 0.77 in segregated / 400 ms; incomplete session) and, with n = 8, recovered the built-in pattern:
  H1′ t(7) = 7.08, p < .001; H2 t(7) = 7.32, p < .001; H4 t(7) = −0.58, p = .58 (BF01 = 2.6, inconclusive at n = 8).
- **Parameter recovery** across eight simulated participants (32 cells of 96 trials): estimated κ / true κ = 1.00 on
  average (SD 0.20); pD bias +0.003 (SD 0.03); pU bias +0.006. A simulated guesser (pU = .60) was caught by the
  exclusion rule.
- **Browser vs Python:** all CSVs agree to the 6th decimal (largest relative difference 1.3e-6) on both test sets.
- **Statistics:** t-test p-values match `scipy.stats` to 1e-12; the Bayes factors match `pingouin` to within 0.02%
  (pingouin rounds the prior scale to 0.707).
- **Timing** at real durations: see *Timing* above.

To repeat: `python3 tests/bot.py OUT --pid T01 --fast --rt-ms 300`, then
`python3 analysis/analyze_topovwm.py OUT -o PYOUT --include-test` and
`python3 tests/check_analysis.py OUT PYOUT out.zip --include-test`. The tests need `pip install playwright` and
`playwright install chromium`; the task and the analysis do not.

---

## Other scripts

- `analysis/topology_check.py`: Betti numbers (β0, β1) of the item-level constraint complex for segregated and
  interleaved displays under three candidate edge rules, with unit tests. Only the "adjacent and different family"
  rule gives segregated β1 = 0 and interleaved β1 = 1. Fix and pre-register the rule (or replace it with the NSPFB
  feature-token rule) before data collection.
- `analysis/power/`: the simulations behind the design's power table (`mixsim.py`: null artefact of the standard
  model; `roles.py`: false-positive rate and power of the diagonal-swap contrast; `enum6.py`: β1 against grouping for
  2 × 3 grids). These need numpy and scipy.

## Known limitations

- Eye position is not tracked; at 400 ms one saccade is possible.
- Equiluminance is nominal unless the monitor is calibrated.
- The Ishihara screen is given on paper; the task only records the result.
- `fast=1` files are for testing only: their array durations are one frame. The analysis shows a `fast` column, and
  such files (always test files) are left out unless *include test-mode files* is ticked.

## Folder layout

```
index.html            the task
analyze.html          analysis page
config.js             all settings (geometry, colours, timing, trial numbers, exclusions)
css/task.css
js/colour.js          CIELAB wheel -> sRGB
js/design.js          trial lists, balance, rating displays
js/plugin-topo-recall.js   the trial plugin (canvas, frame-locked timing)
js/experiment.js      the timeline, setup screen, saving
js/stats.js           mixture models, Nelder–Mead, t, JZS Bayes factor
js/pipeline.js        files -> tables (mirrors the Python script)
js/analyze.js, js/zip.js   analysis page UI, figures, zip writer
analysis/analyze_topovwm.py   same analysis, standard library only
analysis/topology_check.py
analysis/power/
tests/bot.py, tests/check_analysis.py
lib/                  jsPsych 8.4.0 and plugins (MIT)
```

## References

- Bays, P. M., Catalao, R. F. G., & Husain, M. (2009). The precision of visual working memory is set by allocation of
  a shared resource. *Journal of Vision, 9*(10), 7.
- de Leeuw, J. R., Gilbert, R. A., & Luchterhandt, B. (2023). jsPsych: Enabling an open-source collaborative ecosystem
  of behavioral experiments. *Journal of Open Source Software, 8*(85), 5351.
- Rouder, J. N., Speckman, P. L., Sun, D., Morey, R. D., & Iverson, G. (2009). Bayesian t tests for accepting and
  rejecting the null hypothesis. *Psychonomic Bulletin & Review, 16*(2), 225–237.
- Zhang, W., & Luck, S. J. (2008). Discrete fixed-resolution representations in visual working memory. *Nature, 453*,
  233–235.

## Licence

MIT (see `LICENSE`). jsPsych is © its authors, MIT licence.
