"""Check the thin-line identity, platform exports and small-size visibility."""
import io
import os
from PIL import Image
from playwright.sync_api import sync_playwright

URL = os.environ.get('UI_URL', 'http://127.0.0.1:3000')
OUT = os.environ.get('UI_OUTPUT', '/tmp/jianlian-brand-check')
BASE = URL.split('/?')[0].rstrip('/')
MARK = '/brand/jianlian-fold-thin.svg'
COMPACT_MARK = '/brand/jianlian-fold-compact.svg'
os.makedirs(OUT, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    for name, width, height, scheme in [('desktop', 1440, 1000, 'light'), ('mobile', 390, 844, 'dark'), ('wide', 1920, 1080, 'dark')]:
        page = browser.new_page(viewport={'width': width, 'height': height}, color_scheme=scheme)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
        page.goto(URL, wait_until='networkidle')
        assert page.locator('canvas').count() == 0
        assert page.locator('.jianlian-shell').evaluate('(e) => getComputedStyle(e).backgroundColor') == 'rgb(247, 249, 252)'
        for visible_image in page.locator('img:visible').all():
            visible_image.evaluate('(img) => img.decode()')
            assert visible_image.evaluate('(img) => img.complete && img.naturalWidth > 0')
        logo = page.locator('.welcome-emblem')
        assert logo.get_attribute('src') == MARK
        pixels = Image.open(io.BytesIO(logo.screenshot(path=f'{OUT}/{name}-logo.png'))).convert('RGB')
        ink = sum(max(rgb) < 130 for rgb in pixels.getdata())
        assert .02 < ink / (pixels.width * pixels.height) < .15, (name, ink)
        assert page.locator('body').evaluate('(e) => e.scrollWidth <= innerWidth')
        page.screenshot(path=f'{OUT}/{name}.png')
        assert not errors, errors
        print(name, 'light theme, visible logo pixels OK', flush=True)
        if width == 1440:
            page.set_content('''<body style="margin:0;font-family:system-ui;background:#f7f9fc;padding:40px">
              <div style="background:white;padding:48px;text-align:center"><img width="280" src="''' + BASE + MARK + '''"><h1 style="font-weight:400;margin:0">建联</h1></div>
              <div style="display:flex;align-items:center;gap:32px;background:white;padding:40px;margin-top:1px">''' + ''.join('<img id="size-' + str(size) + '" width="' + str(size) + '" src="' + BASE + (COMPACT_MARK if size <= 32 else MARK) + '">' for size in [16, 18, 24, 32, 42, 64, 112]) + '</div></body>')
            page.wait_for_function('Array.from(document.images).every(i => i.complete && i.naturalWidth > 0)')
            page.screenshot(path=f'{OUT}/logo-edges-and-sizes.png')
            for size in [16, 18, 24, 32, 42, 64, 112]:
                specimen = Image.open(io.BytesIO(page.locator(f'#size-{size}').screenshot())).convert('RGB')
                ink = sum(max(rgb) < 170 for rgb in specimen.getdata())
                assert ink >= size, (size, ink)
                print('logo at', size, 'px:', ink, 'visible ink pixels', flush=True)
        page.close()
    for path in ['/icon', '/favicon.ico', '/apple-icon.png', '/opengraph-image']:
        response = browser.new_page().request.get(BASE + path)
        assert response.ok, (path, response.status)
        image = Image.open(io.BytesIO(response.body()))
        assert image.width > 0 and image.height > 0
        print(path, image.size, 'OK', flush=True)
        if path == '/favicon.ico':
            assert image.ico.sizes() == {(16, 16), (32, 32), (48, 48)}
            for icon_size in image.ico.sizes():
                small = image.ico.getimage(icon_size).convert('RGB')
                assert sum(max(rgb) < 170 for rgb in small.getdata()) >= icon_size[0]
    browser.close()
