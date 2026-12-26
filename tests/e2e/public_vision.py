"""The public Vision Board: no login, no database calls, board survives a reload."""
import pathlib, shutil, subprocess, sys
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parents[2]
out = root / "web/_public_vision_test"
subprocess.run([sys.executable, str(root / "hosting/public_vision.py"), str(out)], check=True)
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(info)[:300]))
    if not ok: fails.append(name)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        for w in (1360, 390):
            pg = b.new_page(viewport={"width": w, "height": 800}); errs, urls = [], []
            pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("request", lambda r: urls.append(r.url))
            pg.route("**/*wikimedia.org/**", lambda r: r.abort())
            pg.goto("http://localhost:8788/_public_vision_test/"); pg.wait_for_selector("#board", state="visible", timeout=8000)
            check(f"{w}: opens with no login", pg.locator("#gate").is_hidden())
            pg.fill("#name", "Asha"); pg.click("#lib button >> nth=0"); pg.wait_for_timeout(1600)
            check(f"{w}: says it is saved on this device", pg.inner_text("#save") == "Saved on this device", pg.inner_text("#save"))
            pg.reload(); pg.wait_for_selector("#board", state="visible")
            check(f"{w}: board is still there after reload", pg.input_value("#name") == "Asha" and pg.locator("#goals .card").count() == 1)
            check(f"{w}: never calls the database or GoXL OS files", not [u for u in urls if "supabase" in u or "config.js" in u], urls)
            check(f"{w}: share button and no link into GoXL OS", pg.locator("#share").count() == 1 and pg.locator('a[href="../"]').count() == 0)
            with pg.expect_download(timeout=30000) as d: pg.click('[data-s="a4"]')
            check(f"{w}: A4 downloads", d.value.suggested_filename.endswith("A4.png"))
            check(f"{w}: no sideways scroll", pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
            pg.screenshot(path=f"/tmp/public_{w}.png")
            check(f"{w}: no script errors", not errs, errs)
        b.close()
finally:
    shutil.rmtree(out)
print(len(fails), "failed"); sys.exit(1 if fails else 0)
