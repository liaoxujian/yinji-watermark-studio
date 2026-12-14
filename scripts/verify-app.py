import io
import json
import os
import socketserver
import tempfile
import threading
import time
import zipfile
import http.server
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST), **kwargs)

    def log_message(self, format, *args):
        pass


def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def create_test_assets(tmp_dir: Path):
    # 1. Landscape photo (1600x1200 JPG)
    p1 = tmp_dir / "ipoh_street_landscape.jpg"
    im1 = Image.new("RGB", (1600, 1200), (214, 198, 174))
    d1 = ImageDraw.Draw(im1)
    d1.rectangle([120, 180, 1480, 1020], fill=(118, 136, 122))
    d1.rectangle([400, 400, 1200, 900], fill=(176, 124, 92))
    im1.save(p1, format="JPEG", quality=94)

    # 2. Portrait photo (1200x1800 PNG)
    p2 = tmp_dir / "kopitiam_portrait.png"
    im2 = Image.new("RGB", (1200, 1800), (88, 104, 96))
    d2 = ImageDraw.Draw(im2)
    d2.ellipse([260, 420, 940, 1100], fill=(224, 206, 176))
    im2.save(p2, format="PNG")

    # 3. High-res landscape photo (2400x1600 JPG)
    p3 = tmp_dir / "karst_cave_2400.jpg"
    im3 = Image.new("RGB", (2400, 1600), (62, 82, 74))
    d3 = ImageDraw.Draw(im3)
    d3.polygon([(0, 1600), (800, 500), (1600, 900), (2400, 400), (2400, 1600)], fill=(42, 58, 52))
    im3.save(p3, format="JPEG", quality=94)

    # 4. Transparent PNG watermark (400x120)
    wm_png = tmp_dir / "半盏白咖·一城烟火.png"
    wim = Image.new("RGBA", (400, 120), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wim)
    wd.rounded_rectangle([8, 8, 392, 112], radius=16, fill=(255, 255, 255, 225), outline=(27, 59, 50, 255), width=6)
    wd.ellipse([320, 26, 368, 74], fill=(184, 74, 57, 255))
    wim.save(wm_png, format="PNG")

    # 5. SVG watermark WITHOUT explicit width/height attributes (ONLY viewBox!)
    wm_svg = tmp_dir / "寻味怡保·2026.svg"
    wm_svg.write_text(
        '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90">
  <rect x="4" y="4" width="312" height="82" rx="14" fill="rgba(255,255,255,0.9)" stroke="#1B3B32" stroke-width="5"/>
  <circle cx="48" cy="45" r="20" fill="#B84A39"/>
  <rect x="84" y="26" width="196" height="14" rx="7" fill="#1B3B32"/>
  <rect x="84" y="50" width="132" height="10" rx="5" fill="#1B3B32" opacity="0.7"/>
</svg>''',
        encoding="utf-8",
    )

    return {
        "photos": [p1, p2, p3],
        "expected_dims": {
            "ipoh_street_landscape_印记": (1600, 1200),
            "kopitiam_portrait_印记": (1200, 1800),
            "karst_cave_2400_印记": (2400, 1600),
        },
        "wm_png": wm_png,
        "wm_svg": wm_svg,
    }


def main():
    httpd, port = start_server()
    base_url = f"http://127.0.0.1:{port}/"
    console_errors = []
    report = {"url": base_url, "checks": {}, "consoleErrors": console_errors}

    with tempfile.TemporaryDirectory() as tmp:
        assets = create_test_assets(Path(tmp))
        try:
            with sync_playwright() as p:
                executable = os.environ.get("YINJI_TEST_CHROMIUM")
                browser = p.chromium.launch(
                    executable_path=executable,
                    channel="msedge" if os.name == "nt" and not executable else None,
                    headless=True,
                )
                context = browser.new_context(
                    viewport={"width": 390, "height": 844},
                    device_scale_factor=2,
                    has_touch=True,
                    is_mobile=True,
                    accept_downloads=True,
                )
                page = context.new_page()
                # The export regression suite runs without network access to hosted fonts.
                page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(content_type="text/css", body=""))
                page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: console_errors.append(str(e)))
                # Swap the native picker for OPFS and exercise real browser file handles.
                page.add_init_script("""(() => {
                  window.showDirectoryPicker = async () => {
                    if (!navigator.userActivation.isActive) throw new Error('Picker lost its click');
                    return navigator.storage.getDirectory();
                  };
                })()""")

                # 1. Fresh first launch: 0 preset watermarks, 0 overflow
                page.goto(base_url, wait_until="networkidle")
                page.wait_for_timeout(400)
                preset_count = page.locator(".wm-item-card").count()
                overflow_empty = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
                assert preset_count == 0, f"Expected 0 preset watermarks, got {preset_count}"
                assert not overflow_empty, "Horizontal overflow on empty mobile view"
                page.screenshot(path=str(SHOTS / "mobile_empty.png"))
                report["checks"]["zeroPresets"] = True

                # 2. Upload PNG + SVG (no width/height attr) watermarks, test delete & re-upload
                wm_input = page.locator('input[type="file"][accept*=".png"]')
                wm_input.set_input_files([str(assets["wm_png"]), str(assets["wm_svg"])])
                page.wait_for_timeout(500)
                assert page.locator(".wm-item-card").count() == 2, "Expected 2 uploaded watermarks"

                # Test delete first watermark, verify IndexedDB cleanup, then re-upload it so 2 stay
                page.locator(".wm-delete-btn").first.click()
                page.wait_for_timeout(300)
                assert page.locator(".wm-item-card").count() == 1, "Delete watermark failed"
                wm_input.set_input_files([str(assets["wm_png"])])
                page.wait_for_timeout(400)
                assert page.locator(".wm-item-card").count() == 2, "Re-upload watermark failed"
                # Select the SVG watermark (no explicit width/height) to verify high-res SVG render + persistence
                page.locator(".wm-select-btn").first.click()
                page.wait_for_timeout(200)
                active_wm_name_before = page.locator(".wm-item-card.active .wm-name").text_content()
                report["checks"]["watermarkUploadDelete"] = {"count": 2, "activeName": active_wm_name_before}

                # 3. Batch import 3 mixed-aspect photos + thumbnail switch + single remove test
                photo_input = page.locator('input[type="file"][accept="image/*"]')
                photo_input.set_input_files([str(x) for x in assets["photos"]])
                page.wait_for_timeout(700)
                assert page.locator(".thumb-item").count() == 3
                assert page.locator(".thumb-badge").text_content() == "1/3"
                page.locator(".thumb-select-btn").nth(1).click()
                page.wait_for_timeout(400)
                assert page.locator(".thumb-badge").text_content() == "2/3"

                # Set position=右下角, size=24%, opacity=95%, format=无损 PNG
                page.get_by_role("radio", name="右下角").click()
                page.locator("#size-slider").fill("24")
                page.locator("#opacity-slider").fill("95")
                page.get_by_role("radio", name="无损 PNG").click()
                page.wait_for_timeout(400)
                overflow_loaded = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
                assert not overflow_loaded, "Horizontal overflow on loaded mobile view"
                page.screenshot(path=str(SHOTS / "mobile_loaded.png"))

                # 4. Reload persistence check (all 5 settings + IndexedDB watermarks)
                page.reload(wait_until="networkidle")
                page.wait_for_timeout(500)
                assert page.locator(".wm-item-card").count() == 2, "Watermarks did not persist in IndexedDB!"
                active_wm_name_after = page.locator(".wm-item-card.active .wm-name").text_content()
                assert active_wm_name_after == active_wm_name_before, "activeWatermarkId lost after reload"
                assert page.get_by_role("radio", name="右下角").get_attribute("aria-checked") == "true"
                assert page.locator("#size-slider").input_value() == "24"
                assert page.locator("#opacity-slider").input_value() == "95"
                assert page.get_by_role("radio", name="无损 PNG").get_attribute("aria-checked") == "true"
                report["checks"]["reloadPersistence"] = True

                # 5. Import batch, test Clear Photos, re-import 2nd batch -> verify 5 settings UNTOUCHED!
                photo_input = page.locator('input[type="file"][accept="image/*"]')
                photo_input.set_input_files([str(x) for x in assets["photos"]])
                page.wait_for_timeout(500)
                page.get_by_role("button", name="清空照片").click()
                page.wait_for_timeout(300)
                assert page.locator(".thumb-item").count() == 0
                photo_input.set_input_files([str(x) for x in assets["photos"]])
                page.wait_for_timeout(600)
                assert page.locator(".wm-item-card.active .wm-name").text_content() == active_wm_name_before
                assert page.get_by_role("radio", name="右下角").get_attribute("aria-checked") == "true"
                assert page.locator("#size-slider").input_value() == "24"
                assert page.locator("#opacity-slider").input_value() == "95"
                report["checks"]["clearAndReimportMemory"] = True

                # 6. Batch rendering offers real image files before any ZIP is created.
                batch_downloads = []

                def record_batch_download(download):
                    batch_downloads.append(download)

                page.on("download", record_batch_download)
                page.locator(".export-btn").click()
                expect(page.get_by_role("dialog", name="导出完成")).to_be_visible()
                assert not batch_downloads, "Batch rendering downloaded a ZIP automatically"
                page.evaluate("""async () => {
                  const dir = await navigator.storage.getDirectory();
                  const handle = await dir.getFileHandle('ipoh_street_landscape_印记.png', {create: true});
                  const writable = await handle.createWritable();
                  await writable.write('existing photo');
                  await writable.close();
                }""")
                page.get_by_role("button", name="批量保存到照片文件夹").click()
                expect(page.get_by_role("status")).to_have_text("已写入全部 3 张。可在相册或所选文件夹中查看。")
                folder_result = page.evaluate("""async () => {
                  const dir = await navigator.storage.getDirectory();
                  const result = {};
                  for (const name of [
                    'ipoh_street_landscape_印记_2.png', 'kopitiam_portrait_印记.png', 'karst_cave_2400_印记.png'
                  ]) {
                    const file = await (await dir.getFileHandle(name)).getFile();
                    const bitmap = await createImageBitmap(file);
                    result[name] = [bitmap.width, bitmap.height];
                    bitmap.close();
                  }
                  const oldFile = await (await dir.getFileHandle('ipoh_street_landscape_印记.png')).getFile();
                  result.preservedExisting = (await oldFile.text()) === 'existing photo';
                  return result;
                }""")
                assert folder_result == {
                    "ipoh_street_landscape_印记_2.png": [1600, 1200],
                    "kopitiam_portrait_印记.png": [1200, 1800],
                    "karst_cave_2400_印记.png": [2400, 1600],
                    "preservedExisting": True,
                }
                assert not batch_downloads, "Folder saving used the download manager"
                page.remove_listener("download", record_batch_download)
                report["checks"]["batchFolderOriginalPixels"] = folder_result

                # ZIP remains available as an explicitly requested backup.
                with page.expect_download(timeout=30000) as dl_png_info:
                    page.get_by_role("button", name="下载 ZIP 备份").click()
                dl_png = dl_png_info.value
                png_zip_path = Path(tmp) / dl_png.suggested_filename
                dl_png.save_as(str(png_zip_path))
                page.wait_for_timeout(400)
                page.screenshot(path=str(SHOTS / "mobile_export_modal.png"))

                png_verified = {}
                with zipfile.ZipFile(png_zip_path, "r") as zf:
                    names = zf.namelist()
                    assert len(names) == 3, f"Expected 3 PNGs in ZIP, got {names}"
                    for n in names:
                        raw = zf.read(n)
                        im = Image.open(io.BytesIO(raw))
                        stem = Path(n).stem
                        exp = assets["expected_dims"][stem]
                        assert im.size == exp, f"PNG size mismatch for {n}: got {im.size}, expected {exp}"
                        assert im.format == "PNG"
                        png_verified[n] = im.size
                report["checks"]["batchPngExportExactDims"] = png_verified

                # Close modal, switch to 原画 JPG, export Batch ZIP as JPG -> verify exact dimensions!
                page.get_by_role("button", name="关闭弹窗").click()
                page.wait_for_timeout(200)
                page.get_by_role("radio", name="原画 JPG").click()
                page.wait_for_timeout(200)
                page.locator(".export-btn").click()
                expect(page.get_by_role("dialog", name="导出完成")).to_be_visible()
                with page.expect_download(timeout=30000) as dl_jpg_info:
                    page.get_by_role("button", name="下载 ZIP 备份").click()
                dl_jpg = dl_jpg_info.value
                jpg_zip_path = Path(tmp) / dl_jpg.suggested_filename
                dl_jpg.save_as(str(jpg_zip_path))
                page.wait_for_timeout(300)

                jpg_verified = {}
                with zipfile.ZipFile(jpg_zip_path, "r") as zf:
                    names = zf.namelist()
                    assert len(names) == 3
                    for n in names:
                        raw = zf.read(n)
                        im = Image.open(io.BytesIO(raw))
                        stem = Path(n).stem
                        exp = assets["expected_dims"][stem]
                        assert im.size == exp, f"JPG size mismatch for {n}: got {im.size}, expected {exp}"
                        assert im.format == "JPEG"
                        jpg_verified[n] = im.size
                report["checks"]["batchJpgExportExactDims"] = jpg_verified

                # 7. Test single-photo export triggers direct file download (NOT ZIP)
                page.get_by_role("button", name="关闭弹窗").click()
                page.locator(".thumb-remove-btn").first.click()
                page.locator(".thumb-remove-btn").first.click()
                page.wait_for_timeout(300)
                assert page.locator(".thumb-item").count() == 1
                with page.expect_download(timeout=20000) as dl_single_info:
                    page.locator(".export-btn").click()
                single_fn = dl_single_info.value.suggested_filename
                assert single_fn.lower().endswith(".jpg"), f"Expected direct .jpg download, got {single_fn}"
                report["checks"]["singleDirectExport"] = single_fn

                # 8. Desktop centered 460px shell screenshot
                d_page = browser.new_page(viewport={"width": 1280, "height": 800})
                d_page.goto(base_url, wait_until="networkidle")
                d_page.wait_for_timeout(400)
                shell_w = d_page.locator(".studio-shell").bounding_box()["width"]
                assert shell_w <= 461, f"Expected <=460px shell on desktop, got {shell_w}"
                d_page.screenshot(path=str(SHOTS / "desktop_centered.png"))
                report["checks"]["desktopShellWidth"] = shell_w

                browser.close()
        finally:
            httpd.shutdown()

    assert len(console_errors) == 0, f"Console errors observed: {console_errors}"
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
