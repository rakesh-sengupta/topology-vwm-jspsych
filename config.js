/*
 * Settings for the binding-topology colour-report task (MVP pilot design v1.1).
 * Everything a researcher might need to change is here; js/experiment.js reads it.
 * Sizes are in degrees of visual angle, times in milliseconds.
 */
window.TOPO_CONFIG = {
  study_name: "topology-vwm-mvp",
  design_version: "MVP pilot design v1.1 (24 Nov 2026)",

  /* ---- Display geometry (degrees of visual angle) ---- */
  // Defaults for the lab monitor; the researcher can overwrite them on the setup screen.
  screen_width_cm: 53.0,        // visible width of the monitor's image, in cm
  viewing_distance_cm: 57.0,    // chinrest to screen, in cm
  disc_diameter_deg: 1.2,
  ring_radius_deg: 5.0,         // disc centres sit on this (invisible) ring
  base_angles_deg: [45, 135, 225, 315], // four corners of a square (screen angles, counter-clockwise from right)
  rotation_jitter_deg: 10,      // whole configuration rotated by U(-10, +10) deg each trial
  fixation_size_deg: 0.3,
  mask_patch_deg: 1.5,          // side of each square mask patch
  mask_cells: 4,                // mask patch = 4 x 4 small squares
  wheel_radius_deg: 8.0,        // centre line of the response ring
  wheel_width_deg: 0.8,
  probe_ring_width_px: 3,       // white outline around the tested location
  min_cursor_radius_deg: 1.0,   // clicks closer than this to the centre are ignored

  /* ---- Colours ---- */
  // Default: the largest CIELAB circle that stays inside the sRGB gamut (no clipped hues).
  // Zhang & Luck (2008)'s circle (L = 70, a = 20, b = 38, radius = 60) clips 201 of 360 hues on an
  // sRGB monitor, so neighbouring hues are no longer equally spaced. To use it anyway, set
  // colour_space: "zhang_luck_2008"; the file then records how many hues were clipped.
  colour_space: "in_gamut",
  colour_spaces: {
    in_gamut:        { L: 54, a: 28, b: 4,  radius: 52 },
    zhang_luck_2008: { L: 70, a: 20, b: 38, radius: 60 },
  },
  background: "lab_grey",      // "lab_grey" = CIELAB (L of the circle, 0, 0); or any CSS colour
  within_family_deg: 60,       // family members at centre +/- 30
  family_offset_deg: 180,      // family B centred opposite family A

  /* ---- Timing (ms) ---- */
  fixation_ms: 500,
  durations_ms: [100, 400],     // encoding durations (the second factor)
  mask_ms: 100,
  delay_ms: 900,
  iti_ms: 800,

  /* ---- Trial numbers ---- */
  trials_per_cell: 96,          // 4 cells x 96 = 384 trials
  n_blocks: 8,                  // cells interleaved within every block
  practice_trials_per_cell: 6,  // 24 practice trials
  practice_feedback: true,      // practice only: show the correct colour after each response

  /* ---- Grouping ratings ---- */
  rating_displays_per_arrangement: 4,

  /* ---- Exclusion rules (applied by the analysis, pre-registered) ---- */
  exclusion: {
    max_pU_easiest_cell: 0.5,     // guess rate in segregated / 400 ms
    fast_rt_ms: 200,
    max_prop_fast_rt: 0.10,
  },

  /* ---- Test mode (index.html?test=1) ---- */
  // In test mode the file is marked test=true. Add &fast=1 to shorten every timed phase to one frame
  // (only for checking the flow and the analysis, never for data), and &tpc=8 to run 8 trials per cell.
};
