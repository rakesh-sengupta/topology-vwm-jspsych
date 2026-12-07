"""Simulated participant for end-to-end testing (Playwright, headless Chromium).

Runs index.html in test mode and answers every colour-report trial by sampling from a known
mixture: target (von Mises, kappa by duration), swaps to adjacent / diagonal items, uniform guesses,
plus an optional extra "routing" swap rate to the same-family diagonal item in interleaved displays.
The saved file can then be fed to analyze.html / analysis/analyze_topovwm.py to check recovery.

usage: python3 tests/bot.py OUTDIR --pid B01 [--fast] [--tpc 96] [--session real|pilot] [--rt-ms 300]
       [--k100 6] [--k400 12] [--p-adj 0.06] [--p-diag 0.03] [--route 0.03] [--p-u 0.05] [--seed 1]
"""
import argparse, json, math, pathlib, random, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]


def vm(rng, kappa):
    # Best & Fisher (1979) von Mises sampler, degrees
    if kappa < 1e-6:
        return rng.uniform(-180, 180)
    tau = 1 + math.sqrt(1 + 4 * kappa * kappa)
    rho = (tau - math.sqrt(2 * tau)) / (2 * kappa)
    r = (1 + rho * rho) / (2 * rho)
    while True:
        u1, u2, u3 = rng.random(), rng.random(), rng.random()
        z = math.cos(math.pi * u1)
        f = (1 + r * z) / (r + z)
        c = kappa * (r - f)
        if c * (2 - c) - u2 > 0 or math.log(c / u2) + 1 - c >= 0:
            th = math.copysign(math.acos(f), u3 - 0.5)
            return math.degrees(th)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("outdir"); ap.add_argument("--pid", required=True)
    ap.add_argument("--fast", action="store_true"); ap.add_argument("--tpc", type=int, default=96)
    ap.add_argument("--ppc", type=int, default=None)
    ap.add_argument("--session", default="real")
    ap.add_argument("--k100", type=float, default=6); ap.add_argument("--k400", type=float, default=12)
    ap.add_argument("--p-adj", type=float, default=0.06); ap.add_argument("--p-diag", type=float, default=0.03)
    ap.add_argument("--route", type=float, default=0.0); ap.add_argument("--p-u", type=float, default=0.05)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--rt-ms", type=float, default=0, help="mean response time to simulate (uniform +/- 40%%)")
    a = ap.parse_args()
    rng = random.Random(a.seed)
    out = pathlib.Path(a.outdir); out.mkdir(parents=True, exist_ok=True)

    url = f"{(ROOT / 'index.html').as_uri()}?test=1&tpc={a.tpc}&pid={a.pid}" + ("&fast=1" if a.fast else "")
    if a.ppc is not None:
        url += f"&ppc={a.ppc}"
    log = {"intended": [], "n_resp": 0}
    t0 = time.time()
    with sync_playwright() as p:
        br = p.chromium.launch()
        ctx = br.new_context(accept_downloads=True, viewport={"width": 1920, "height": 1080}, screen={"width": 1920, "height": 1080})
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        last_uid = None
        saved = None
        while True:
            st = page.evaluate("""() => ({
                cur: window.__topoCurrent || null,
                btns: [...document.querySelectorAll('button')].filter(b => b.offsetParent !== null && !b.disabled).map(b => b.textContent.trim()),
                form: !!document.querySelector('#jspsych-survey-html-form'),
                pid1: !!document.querySelector('input[name=pid1]'),
                fb: !!document.querySelector('textarea[name=fb_instructions]'),
                fname: (document.getElementById('topo-fname')||{}).textContent || null,
            })""")
            cur = st["cur"]
            if cur and cur["trial_uid"] != last_uid:
                last_uid = cur["trial_uid"]
                u = rng.random()
                pa, pdg, rt_ = a.p_adj, a.p_diag, (a.route if cur["arrangement"] == "int" else 0.0)
                if u < a.p_u:
                    hue = rng.uniform(0, 360); kind = "guess"
                else:
                    u -= a.p_u
                    k = a.k100 if cur["duration_ms"] == 100 else a.k400
                    if u < pa:
                        centre = cur["adj1_hue"] if rng.random() < 0.5 else cur["adj2_hue"]; kind = "adj"
                    elif u < pa + pdg + rt_:
                        centre = cur["diag_hue"]; kind = "diag"
                    else:
                        centre = cur["target_hue"]; kind = "target"
                    hue = centre + vm(rng, k)
                hue = round(hue) % 360
                ang = math.radians(hue + cur["wheel_rotation_deg"])
                x = cur["cx"] + cur["wheel_r"] * math.cos(ang)
                y = cur["cy"] - cur["wheel_r"] * math.sin(ang)
                page.mouse.move(x, y)
                if a.rt_ms > 0:
                    page.wait_for_timeout(a.rt_ms * rng.uniform(0.6, 1.4))
                page.mouse.down(); page.mouse.up()
                log["intended"].append(hue); log["n_resp"] += 1
                continue
            if st["pid1"]:
                page.check(f"input[name=session_type][value={a.session}]")
                page.check("input[name=ishihara][value=pass]")
                page.check("input[name=consent]")
                page.check("input[name=chinrest]")
                page.click("#jspsych-survey-html-form-next")
            elif st["fb"]:
                for n in ["fb_instructions", "fb_short_display", "fb_strategy", "fb_comfort", "fb_length"]:
                    page.fill(f"textarea[name={n}]", f"bot answer to {n}")
                page.click("#jspsych-survey-html-form-next")
            elif st["fname"] and saved is None:
                saved = st["fname"]
            elif "Finish" in st["btns"]:
                break
            elif st["btns"]:
                b = st["btns"]
                if "7" in b and "1" in b:  # grouping rating
                    page.get_by_role("button", name=str(rng.randint(1, 7)), exact=True).click()
                elif "Go full screen" in b:
                    page.get_by_role("button", name="Go full screen").click()
                else:
                    pick = None
                    for key in ["Next", "Start", "Continue", "Back"]:
                        pick = next((x for x in b if key in x), None)
                        if pick:
                            break
                    page.get_by_role("button", name=pick or b[0], exact=True).first.click()
            page.wait_for_timeout(15)
        # the file was downloaded by the save step; capture it via "Download again"
        with page.expect_download() as dl:
            page.click("button:has-text('Download again')")
        d = dl.value
        dest = out / d.suggested_filename
        d.save_as(dest)
        br.close()
    f = json.loads(dest.read_text())
    main_tr = [t for t in f["trials"] if not t["practice"]]
    mism = sum(1 for t, h in zip([t for t in f["trials"]], log["intended"]) if t["response_hue"] != h)
    print(json.dumps({"file": dest.name, "secs": round(time.time() - t0, 1), "main_trials": len(main_tr),
                      "all_trials": len(f["trials"]), "responses_sent": log["n_resp"],
                      "hue_mismatches": mism, "page_errors": errors[:3], "ratings": len(f["ratings"]),
                      "pilot_feedback": bool(f["pilot_feedback"]), "refresh_hz": f["display"]["refresh_hz"]}))


if __name__ == "__main__":
    main()
