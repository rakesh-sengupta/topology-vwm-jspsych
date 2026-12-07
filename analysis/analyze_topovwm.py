#!/usr/bin/env python3
"""Analyse topology-VWM data files (Python standard library only).

Produces the same tables as analyze.html, value for value (same optimiser, starting points and
tolerances; see js/stats.js and js/pipeline.js):

  participants.csv      one row per file: quality checks, exclusions, grouping ratings
  fits.csv              one row per participant x cell: standard (Bays et al., 2009) and role-specific mixture fits
  condition_means.csv   mean and SE of every parameter per cell, included participants
  tests.csv             H1prime, H2, H4, S1, S2 (paired t, dz, JZS Bayes factor) + E1 (correlation)
  trials.csv            every main-task trial, with the participant's inclusion flag
  pilot_feedback.csv    pilot-session answers (if any)

usage: python3 analysis/analyze_topovwm.py DATA_FOLDER -o OUT_FOLDER [--include-test] [--include-pilot] [--no-exclusions]
"""
import argparse, csv, json, math, pathlib, sys

TWO_PI = 2 * math.pi
D2R = math.pi / 180


# ---------------- von Mises ----------------
def log_i0(x):
    if x <= 3.75:
        t = (x / 3.75) ** 2
        return math.log(1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813))))))
    t = 3.75 / x
    p = 0.39894228 + t * (0.01328592 + t * (0.00225319 + t * (-0.00157565 + t * (0.00916281 + t * (-0.02057706 + t * (0.02635537 + t * (-0.01647633 + t * 0.00392377)))))))
    return x - 0.5 * math.log(x) + math.log(p)


def vm_pdf(x, k):
    return math.exp(k * math.cos(x) - log_i0(k)) / TWO_PI


# ---------------- Nelder-Mead (identical to js/stats.js) ----------------
def nelder_mead(f, x0, step=0.5, max_iter=3000, fatol=1e-8, xatol=1e-6):
    n = len(x0)
    simplex = [list(x0)]
    for i in range(n):
        x = list(x0); x[i] += step; simplex.append(x)
    fs = [f(x) for x in simplex]
    for _ in range(max_iter):
        idx = sorted(range(n + 1), key=lambda i: fs[i])
        simplex = [simplex[i] for i in idx]; fs = [fs[i] for i in idx]
        fspread = max(abs(fs[i] - fs[0]) for i in range(1, n + 1))
        xspread = max(abs(simplex[i][j] - simplex[0][j]) for i in range(1, n + 1) for j in range(n))
        if fspread <= fatol and xspread <= xatol:
            break
        c = [0.0] * n
        for i in range(n):
            for j in range(n):
                c[j] += simplex[i][j] / n
        w = simplex[n]
        xr = [c[j] + (c[j] - w[j]) for j in range(n)]; fr = f(xr)
        if fr < fs[0]:
            xe = [c[j] + 2 * (xr[j] - c[j]) for j in range(n)]; fe = f(xe)
            if fe < fr:
                simplex[n], fs[n] = xe, fe
            else:
                simplex[n], fs[n] = xr, fr
        elif fr < fs[n - 1]:
            simplex[n], fs[n] = xr, fr
        else:
            if fr < fs[n]:
                xc = [c[j] + 0.5 * (xr[j] - c[j]) for j in range(n)]; fc = f(xc); ok = fc <= fr
            else:
                xc = [c[j] + 0.5 * (w[j] - c[j]) for j in range(n)]; fc = f(xc); ok = fc < fs[n]
            if ok:
                simplex[n], fs[n] = xc, fc
            else:
                for i in range(1, n + 1):
                    simplex[i] = [simplex[0][j] + 0.5 * (simplex[i][j] - simplex[0][j]) for j in range(n)]
                    fs[i] = f(simplex[i])
    b = 0
    for i in range(1, n + 1):
        if fs[i] < fs[b]:
            b = i
    return simplex[b], fs[b]


def softmax_tail(z):
    v = list(z) + [0.0]; m = max(v)
    e = [math.exp(x - m) for x in v]; s = sum(e)
    return [x / s for x in e]


def k_of(lk):
    return math.exp(min(6.5, max(-5.0, lk)))


def fit_standard(trials):
    E = [(t[0] * D2R, t[1] * D2R, t[2] * D2R, t[3] * D2R) for t in trials]

    def nll(p):
        k = k_of(p[0]); w = softmax_tail([p[1], p[2]]); s = 0.0
        for r in E:
            L = w[0] * vm_pdf(r[0], k) + w[1] * (vm_pdf(r[1], k) + vm_pdf(r[2], k) + vm_pdf(r[3], k)) / 3 + w[2] / TWO_PI
            s -= math.log(L + 1e-300)
        return s
    best = None
    for s0 in ([math.log(8), 2.5, 0.5], [math.log(3), 1.5, 1.0], [math.log(20), 3.0, 0.0]):
        x, fun = nelder_mead(nll, s0)
        if best is None or fun < best[1]:
            best = (x, fun)
    w = softmax_tail([best[0][1], best[0][2]])
    return dict(kappa=k_of(best[0][0]), pT=w[0], pNT=w[1], pU=w[2], nll=best[1])


def fit_roles(trials):
    E = [(t[0] * D2R, t[1] * D2R, t[2] * D2R, t[3] * D2R) for t in trials]

    def nll(p):
        k = k_of(p[0]); w = softmax_tail([p[1], p[2], p[3]]); s = 0.0
        for r in E:
            L = w[0] * vm_pdf(r[0], k) + w[1] * (vm_pdf(r[1], k) + vm_pdf(r[2], k)) / 2 + w[2] * vm_pdf(r[3], k) + w[3] / TWO_PI
            s -= math.log(L + 1e-300)
        return s
    best = None
    for s0 in ([math.log(8), 3, 1, 0.5], [math.log(4), 2, 0.5, 1], [math.log(16), 3.5, 1.5, 0]):
        x, fun = nelder_mead(nll, s0)
        if best is None or fun < best[1]:
            best = (x, fun)
    w = softmax_tail([best[0][1], best[0][2], best[0][3]])
    return dict(kappa=k_of(best[0][0]), pT=w[0], pA=w[1], pD=w[2], pU=w[3], nll=best[1])


# ---------------- distributions ----------------
def betacf(a, b, x):
    MAXIT, EPS, FPMIN = 300, 3e-16, 1e-300
    qab, qap, qam = a + b, a + 1, a - 1
    c = 1.0; d = 1 - qab * x / qap
    if abs(d) < FPMIN: d = FPMIN
    d = 1 / d; h = d
    for m in range(1, MAXIT + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        if abs(d) < FPMIN: d = FPMIN
        c = 1 + aa / c
        if abs(c) < FPMIN: c = FPMIN
        d = 1 / d; h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        if abs(d) < FPMIN: d = FPMIN
        c = 1 + aa / c
        if abs(c) < FPMIN: c = FPMIN
        d = 1 / d; de = d * c; h *= de
        if abs(de - 1) < EPS:
            break
    return h


def ibeta(x, a, b):
    if x <= 0: return 0.0
    if x >= 1: return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    return bt * betacf(a, b, x) / a if x < (a + 1) / (a + b + 2) else 1 - bt * betacf(b, a, 1 - x) / b


def t_two_sided_p(t, df):
    return ibeta(df / (df + t * t), df / 2, 0.5)


def t_upper_p(t, df):
    p2 = t_two_sided_p(t, df) / 2
    return p2 if t >= 0 else 1 - p2


def jzs_bf10(t, n, r=math.sqrt(0.5)):
    nu = n - 1
    lnull = -((nu + 1) / 2) * math.log(1 + t * t / nu)

    def f(u):
        g = math.exp(u); a = 1 + n * g * r * r
        l = (-0.5 * math.log(a) - ((nu + 1) / 2) * math.log(1 + t * t / (a * nu))
             - 0.5 * math.log(2 * math.pi) - 1.5 * u - 1 / (2 * g))
        return math.exp(l - lnull + u)
    lo, hi, N = -20.0, 20.0, 4000
    h = (hi - lo) / N
    s = f(lo) + f(hi)
    for i in range(1, N):
        s += (4 if i % 2 else 2) * f(lo + i * h)
    return s * h / 3


def mean(a):
    return sum(a) / len(a)


def sd(a):
    m = mean(a)
    return math.sqrt(sum((x - m) ** 2 for x in a) / (len(a) - 1))


NAN = float("nan")


def one_sample(diffs, tail="two"):
    n = len(diffs)
    if n < 2:
        return dict(n=n, mean=diffs[0] if n else NAN, sd=NAN, t=NAN, df=NAN, p=NAN, dz=NAN, bf10=NAN, bf01=NAN, tail=tail)
    m, s = mean(diffs), sd(diffs)
    t = m / (s / math.sqrt(n)); df = n - 1
    p = t_upper_p(t, df) if tail == "greater" else t_two_sided_p(t, df)
    bf10 = jzs_bf10(t, n)
    return dict(n=n, mean=m, sd=s, t=t, df=df, p=p, dz=m / s, bf10=bf10, bf01=1 / bf10, tail=tail)


def pearson(x, y):
    n = len(x)
    if n < 3:
        return dict(n=n, r=NAN, p=NAN)
    mx, my = mean(x), mean(y)
    sxy = sum((x[i] - mx) * (y[i] - my) for i in range(n))
    sxx = sum((v - mx) ** 2 for v in x); syy = sum((v - my) ** 2 for v in y)
    r = sxy / math.sqrt(sxx * syy); df = n - 2
    t = r * math.sqrt(df / max(1e-300, 1 - r * r))
    return dict(n=n, r=r, p=t_two_sided_p(t, df))


def median(a):
    s = sorted(a); m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def mean_or(a):
    return mean(a) if a else NAN


# ---------------- pipeline (mirrors js/pipeline.js) ----------------
FIT_COLS = ["participant_id", "cell", "arrangement", "duration_ms", "n_trials", "mae_deg",
            "std_kappa", "std_pT", "std_pNT", "std_pU", "std_nll", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU", "role_nll"]
PART_COLS = ["participant_id", "file", "session_type", "test", "fast", "complete", "n_main_trials", "expected_main_trials",
             "duration_min", "refresh_hz", "px_per_deg", "colour_space", "clipped_hues", "ishihara", "fullscreen_exits",
             "median_rt_ms", "prop_fast_rt", "pU_seg_long", "mean_array_ms_short", "mean_array_ms_long",
             "rating_seg", "rating_int", "included", "exclusion_reasons"]
TEST_COLS = ["test", "description", "tail", "n", "mean_diff", "sd_diff", "t", "df", "p", "dz", "bf10", "bf01"]
MEAN_PARAMS = ["mae_deg", "std_kappa", "std_pT", "std_pNT", "std_pU", "role_kappa", "role_pT", "role_pA", "role_pD", "role_pU"]


def analyse(files, include_test=False, include_pilot=False, apply_exclusions=True):
    use = [f for f in files if f.get("schema") == "topovwm/1"]
    use = [f for f in use if include_test or not f.get("test")]
    use = [f for f in use if include_pilot or f.get("session_type") != "pilot"]
    use.sort(key=lambda f: (f["participant_id"], f["started_at"]))

    participants, fits, trial_rows, feedback, perp = [], [], [], [], []
    seen = set()
    for f in use:
        cfg = f["config"]; ex = cfg["exclusion"]
        durs = sorted(cfg["durations_ms"]); short, long_ = durs[0], durs[-1]
        main = [t for t in f["trials"] if not t["practice"]]
        expected = 4 * f["trials_per_cell"]
        rts = [t["rt"] for t in main]
        prop_fast = sum(1 for r in rts if r < ex["fast_rt_ms"]) / len(rts) if rts else NAN
        r_seg = [r["rating"] for r in f["ratings"] if r["arrangement"] == "seg"]
        r_int = [r["rating"] for r in f["ratings"] if r["arrangement"] == "int"]

        cell_fits = {}
        for arr in ("seg", "int"):
            for d in durs:
                cell = f"{arr}_{d}"
                tr = [(t["error_deg"], t["adj1_err"], t["adj2_err"], t["diag_err"]) for t in main
                      if t["arrangement"] == arr and t["duration_ms"] == d]
                row = dict(participant_id=f["participant_id"], cell=cell, arrangement=arr, duration_ms=d, n_trials=len(tr))
                if len(tr) >= 2:
                    s, r = fit_standard(tr), fit_roles(tr)
                    row.update(mae_deg=mean([abs(x[0]) for x in tr]),
                               std_kappa=s["kappa"], std_pT=s["pT"], std_pNT=s["pNT"], std_pU=s["pU"], std_nll=s["nll"],
                               role_kappa=r["kappa"], role_pT=r["pT"], role_pA=r["pA"], role_pD=r["pD"], role_pU=r["pU"], role_nll=r["nll"])
                cell_fits[cell] = row
                fits.append(row)

        reasons = []
        if f["participant_id"] in seen:
            reasons.append("duplicate participant code (earlier file kept)")
        if (f.get("setup") or {}).get("ishihara") == "fail":
            reasons.append("failed Ishihara screen")
        if not f.get("complete") or len(main) < expected:
            reasons.append("incomplete session")
        pu_long = cell_fits[f"seg_{long_}"].get("std_pU", NAN)
        if pu_long > ex["max_pU_easiest_cell"]:
            reasons.append(f"guess rate {pu_long:.2f} in seg_{long_} > {ex['max_pU_easiest_cell']}")
        if prop_fast > ex["max_prop_fast_rt"]:
            reasons.append(f"{100 * prop_fast:.1f}% responses < {ex['fast_rt_ms']} ms")
        seen.add(f["participant_id"])
        included = (not any(r.startswith("duplicate") for r in reasons)) if not apply_exclusions else not reasons

        participants.append(dict(
            participant_id=f["participant_id"], file=f.get("_file", ""), session_type=f["session_type"], test=f["test"], fast=f["fast"],
            complete=f["complete"], n_main_trials=len(main), expected_main_trials=expected, duration_min=f["duration_min"],
            refresh_hz=f["display"]["refresh_hz"], px_per_deg=f["display"]["px_per_deg"], colour_space=f["display"]["colour_space"],
            clipped_hues=f["display"]["clipped_hues"], ishihara=(f.get("setup") or {}).get("ishihara", ""), fullscreen_exits=f["fullscreen_exits"],
            median_rt_ms=median(rts) if rts else NAN, prop_fast_rt=prop_fast, pU_seg_long=pu_long,
            mean_array_ms_short=mean_or([t["measured_array_ms"] for t in main if t["duration_ms"] == short]),
            mean_array_ms_long=mean_or([t["measured_array_ms"] for t in main if t["duration_ms"] == long_]),
            rating_seg=mean_or(r_seg), rating_int=mean_or(r_int), included=included, exclusion_reasons="; ".join(reasons)))
        for t in main:
            trial_rows.append(dict(included=included, **t))
        if f.get("pilot_feedback"):
            feedback.append(dict(participant_id=f["participant_id"], **f["pilot_feedback"]))
        if included:
            g = lambda c, k: cell_fits[c][k]
            perp.append(dict(
                pid=f["participant_id"],
                pD_seg=(g(f"seg_{short}", "role_pD") + g(f"seg_{long_}", "role_pD")) / 2,
                pD_int=(g(f"int_{short}", "role_pD") + g(f"int_{long_}", "role_pD")) / 2,
                k_short=(g(f"seg_{short}", "role_kappa") + g(f"int_{short}", "role_kappa")) / 2,
                k_long=(g(f"seg_{long_}", "role_kappa") + g(f"int_{long_}", "role_kappa")) / 2,
                k_seg=(g(f"seg_{short}", "role_kappa") + g(f"seg_{long_}", "role_kappa")) / 2,
                k_int=(g(f"int_{short}", "role_kappa") + g(f"int_{long_}", "role_kappa")) / 2,
                pNT_seg=(g(f"seg_{short}", "std_pNT") + g(f"seg_{long_}", "std_pNT")) / 2,
                pNT_int=(g(f"int_{short}", "std_pNT") + g(f"int_{long_}", "std_pNT")) / 2,
                mae_inter=(g(f"int_{short}", "mae_deg") - g(f"seg_{short}", "mae_deg")) - (g(f"int_{long_}", "mae_deg") - g(f"seg_{long_}", "mae_deg")),
                rating_diff=mean_or(r_seg) - mean_or(r_int)))

    incl = {p["participant_id"] for p in participants if p["included"]}
    cells = list(dict.fromkeys(r["cell"] for r in fits))
    means = []
    for cell in cells:
        rows = [r for r in fits if r["cell"] == cell and r["participant_id"] in incl and "std_kappa" in r]
        out = dict(cell=cell, n_participants=len(rows))
        for k in MEAN_PARAMS:
            v = [r[k] for r in rows]
            out[f"{k}_mean"] = mean(v) if v else NAN
            out[f"{k}_se"] = sd(v) / math.sqrt(len(v)) if len(v) > 1 else NAN
        means.append(out)

    def T(name, desc, diffs, tail):
        r = one_sample(diffs, tail)
        return dict(test=name, description=desc, tail=tail, n=r["n"], mean_diff=r["mean"], sd_diff=r["sd"], t=r["t"],
                    df=r["df"], p=r["p"], dz=r["dz"], bf10=r["bf10"], bf01=r["bf01"])
    tests = [
        T("H1prime", "Diagonal-swap rate pD: interleaved minus segregated (role model, mean of durations)", [p["pD_int"] - p["pD_seg"] for p in perp], "greater"),
        T("H2", "Precision kappa: long minus short encoding (role model, mean of arrangements)", [p["k_long"] - p["k_short"] for p in perp], "two"),
        T("H4", "Precision kappa: interleaved minus segregated (role model); BF01 > 3 supports no difference", [p["k_int"] - p["k_seg"] for p in perp], "two"),
        T("S1", "Total swap rate pNT: interleaved minus segregated (standard model)", [p["pNT_int"] - p["pNT_seg"] for p in perp], "two"),
        T("S2", "Mean absolute error: arrangement x duration interaction ((int-seg) short minus (int-seg) long)", [p["mae_inter"] for p in perp], "two"),
    ]
    ok = [p for p in perp if math.isfinite(p["rating_diff"])]
    c = pearson([p["rating_diff"] for p in ok], [p["pD_int"] - p["pD_seg"] for p in ok])
    exploratory = dict(test="E1", description="Correlation: grouping-rating difference (seg minus int) with H1prime effect", n=c["n"], r=c["r"], p=c["p"])
    return dict(participants=participants, fits=fits, means=means, tests=tests, exploratory=exploratory,
                trial_rows=trial_rows, feedback=feedback, perp=perp)


# ---------------- output ----------------
def fmt(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        if not math.isfinite(v):
            return ""
        if float(v).is_integer():
            return str(int(v))
        return f"{v:.6f}"
    return str(v)


def write_csv(path, rows, cols=None):
    if cols is None:
        cols = []
        for r in rows:
            for k in r:
                if k not in cols:
                    cols.append(k)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in rows:
            w.writerow([fmt(r.get(c)) for c in cols])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("data"); ap.add_argument("-o", "--out", required=True)
    ap.add_argument("--include-test", action="store_true"); ap.add_argument("--include-pilot", action="store_true")
    ap.add_argument("--no-exclusions", action="store_true")
    a = ap.parse_args()
    files = []
    for p in sorted(pathlib.Path(a.data).glob("*.json")):
        try:
            f = json.loads(p.read_text(encoding="utf-8"))
        except Exception as e:  # noqa
            print(f"skipped {p.name}: {e}", file=sys.stderr); continue
        if f.get("schema") != "topovwm/1":
            print(f"skipped {p.name}: not a topology-VWM file", file=sys.stderr); continue
        f["_file"] = p.name
        files.append(f)
    res = analyse(files, a.include_test, a.include_pilot, not a.no_exclusions)
    if not res["participants"]:
        nt = sum(1 for f in files if f.get("test")); np_ = sum(1 for f in files if f.get("session_type") == "pilot" and not f.get("test"))
        print(f"No files to analyse with these options ({len(files)} found; {nt} test-mode: add --include-test; "
              f"{np_} pilot: add --include-pilot).")
        return
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    write_csv(out / "participants.csv", res["participants"], PART_COLS)
    write_csv(out / "fits.csv", res["fits"], FIT_COLS)
    write_csv(out / "condition_means.csv", res["means"])
    write_csv(out / "tests.csv", res["tests"] + [res["exploratory"]], TEST_COLS + ["r"])
    write_csv(out / "trials.csv", res["trial_rows"])
    if res["feedback"]:
        write_csv(out / "pilot_feedback.csv", res["feedback"])
    n_inc = sum(p["included"] for p in res["participants"])
    print(f"{len(res['participants'])} files analysed, {n_inc} included -> {out}")
    for t in res["tests"]:
        print(f"  {t['test']:8s} n={t['n']:<3d} diff={fmt(t['mean_diff'])} t={fmt(t['t'])} p={fmt(t['p'])} BF10={fmt(t['bf10'])}")


if __name__ == "__main__":
    main()
