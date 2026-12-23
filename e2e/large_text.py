"""Large text: each main page at 200% (a 390 px phone zoomed to 195 px CSS) must not run off the side.
Run: python3 e2e/large_text.py [port]"""
import sys
from playwright.sync_api import sync_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else '5190'
BASE = f'http://localhost:{PORT}/index.html?frame=1#'
PAGES = ['/find', '/search?type=X-Ray&parts=Chest', '/centres/prov-northgate', '/book/prov-northgate?type=X-Ray&parts=Chest', '/r/demo-zainab', '/help', '/consult']
bad = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 195, 'height': 422}, device_scale_factor=2)
    pg.goto(BASE + '/find'); pg.evaluate("localStorage.setItem('resq-cookies','essential')")
    for u in PAGES:
        pg.goto(BASE + u); pg.wait_for_timeout(1500)
        w = pg.evaluate('document.documentElement.scrollWidth')
        if w > 196: bad.append(f'{u}: {w}px wide')
    # Signed in: the account pages and the lists
    pg.goto(BASE + '/sign-in'); pg.get_by_role('button', name='Continue', exact=True).click()
    pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click(); pg.wait_for_timeout(2500)
    for u in ['/', '/bookings', '/bookings/bk-1001', '/results', '/account', '/account/details', '/account/contact?kind=email', '/account/notifications', '/account/security', '/account/privacy', '/account/preferences', '/account/delete', '/account/people', '/account/payments', '/bookings/bk-1003/receipt', '/bookings/bk-1005', '/bookings/bk-1006', '/bookings/bk-1008', '/results', '/results/bk-1010', '/results/bk-1003', '/notifications', '/support', '/support/new', '/consults', '/compare?type=X-Ray&parts=Chest&ids=prov-ogba,prov-northgate', '/account/places', '/account/security', '/bookings/bk-1002', '/find']:
        pg.goto(BASE + u); pg.wait_for_timeout(1200)
        w = pg.evaluate('document.documentElement.scrollWidth')
        if w > 196: bad.append(f'{u}: {w}px wide')
    b.close()
print('large text: ' + ('clean' if not bad else '; '.join(bad)))
sys.exit(1 if bad else 0)
