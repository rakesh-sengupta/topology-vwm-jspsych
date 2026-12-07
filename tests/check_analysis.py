"""Load data files into analyze.html (headless Chromium), download the zip, and compare every CSV
with the output of analysis/analyze_topovwm.py run on the same files with the same options.

usage: python3 tests/check_analysis.py DATA_DIR PY_OUT_DIR ZIP_OUT [--include-test] [--include-pilot] [--no-exclusions] [--shot PNG]
"""
import argparse, csv, io, math, pathlib, sys, zipfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]


def num(s):
    try:
        return float(s)
    except ValueError:
        return None


def compare(name, a_text, b_text, tol=1e-4):
    A = list(csv.reader(io.StringIO(a_text))); B = list(csv.reader(io.StringIO(b_text)))
    if A[0] != B[0]:
        return [f"{name}: header differs\n  {A[0]}\n  {B[0]}"]
    if len(A) != len(B):
        return [f"{name}: {len(A)} vs {len(B)} rows"]
    bad, worst = [], 0.0
    for i, (ra, rb) in enumerate(zip(A[1:], B[1:]), 1):
        for c, (x, y) in enumerate(zip(ra, rb)):
            if x == y:
                continue
            fx, fy = num(x), num(y)
            if fx is not None and fy is not None:
                d = abs(fx - fy) / max(1.0, abs(fy))
                worst = max(worst, d)
                if d <= tol:
                    continue
            bad.append(f"{name} row {i} col {A[0][c]}: browser={x!r} python={y!r}")
    return bad, worst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data"); ap.add_argument("pyout"); ap.add_argument("zipout")
    ap.add_argument("--include-test", action="store_true"); ap.add_argument("--include-pilot", action="store_true")
    ap.add_argument("--no-exclusions", action="store_true"); ap.add_argument("--shot")
    a = ap.parse_args()
    files = sorted(str(p) for p in pathlib.Path(a.data).glob("*.json"))
    with sync_playwright() as p:
        br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1300, "height": 900}, accept_downloads=True)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto((ROOT / "analyze.html").as_uri())
        pg.set_input_files("#pick", files)
        if a.include_test: pg.check("#opt-test")
        if a.include_pilot: pg.check("#opt-pilot")
        if a.no_exclusions: pg.uncheck("#opt-excl")
        pg.click("#run")
        pg.wait_for_selector("#results h2", timeout=600000)
        if a.shot:
            pg.screenshot(path=a.shot, full_page=True)
        with pg.expect_download() as dl:
            pg.click("#dl")
        dl.value.save_as(a.zipout)
        br.close()
    z = zipfile.ZipFile(a.zipout)
    print("zip:", ", ".join(z.namelist()))
    problems, worst = [], 0.0
    for n in z.namelist():
        if not n.endswith(".csv"):
            continue
        py = pathlib.Path(a.pyout) / n
        if not py.exists():
            problems.append(f"{n}: missing from Python output"); continue
        r = compare(n, z.read(n).decode("utf-8"), py.read_text(encoding="utf-8"))
        if isinstance(r, list):
            problems += r
        else:
            problems += r[0]; worst = max(worst, r[1])
    print("page errors:", errs or "none")
    print(f"largest relative difference between browser and Python: {worst:.2e}")
    print("PROBLEMS:" if problems else "all CSVs match", *problems[:20], sep="\n")
    sys.exit(1 if problems or errs else 0)


if __name__ == "__main__":
    main()
