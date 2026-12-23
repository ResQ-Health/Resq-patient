"""Accessibility check (axe-core, WCAG 2.1 AA) on the main screens, signed in, phone size."""
import sys, json
from playwright.sync_api import sync_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else '5190'
BASE = f'http://localhost:{PORT}/index.html?frame=1#'
AXE = open('node_modules/axe-core/axe.min.js').read()
ROUTES = ['/', '/search?service=MRI&body=Knee', '/find?type=CT%20Scan&parts=Chest&contrast=unsure', '/centres/prov-ikoyi?type=MRI%20Scan&parts=Knee&contrast=without', '/find?q=chest%20x-ray', '/centres/prov-northgate', '/book/prov-northgate?type=MRI%20Scan&parts=Knee', '/bookings', '/bookings/bk-1001', '/bookings/bk-1001/cancel', '/bookings/bk-1001/problem', '/results', '/results/bk-1003', '/account', '/account/details', '/account/contact?kind=phone', '/account/notifications', '/account/security', '/account/privacy', '/account/preferences', '/account/delete', '/recover', '/account/people', '/account/payments', '/bookings/bk-1003/receipt', '/bookings/bk-1005', '/bookings/bk-1006', '/bookings/bk-1007', '/bookings/bk-1008', '/bookings/bk-1009', '/book/prov-northgate?type=MRI%20Scan&parts=Knee&contrast=with', '/centres/prov-gbagada', '/notifications', '/support', '/support/new', '/consults', '/consult', '/compare?type=X-Ray&parts=Chest&ids=prov-ogba,prov-northgate', '/account/places', '/account/security', '/bookings/bk-1002', '/results/bk-1010', '/results/bk-1009', '/bookings/bk-1010', '/help', '/consult', '/r/demo-booked', '/r/demo-chinedu', '/r/demo-expired', '/book/prov-ikoyi?type=X-Ray&parts=Chest&slot=x']
bad = 0
with sync_playwright() as p:
    b = p.chromium.launch()
    for theme in ['light', 'dark']:
        pg = b.new_page(viewport={'width': 390, 'height': 844})
        pg.goto(BASE + '/'); pg.evaluate(f"localStorage.clear(); localStorage.setItem('resq_theme','{theme}')"); pg.reload()
        pg.goto(BASE + '/sign-in'); pg.get_by_role('button', name='Continue', exact=True).click(); pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click(); pg.wait_for_timeout(1500)
        for r in ROUTES:
            pg.goto(BASE + r); pg.wait_for_timeout(1700)
            pg.add_script_tag(content=AXE)
            res = pg.evaluate("axe.run(document, {runOnly: ['wcag2a','wcag2aa','wcag21aa']}).then(r => r.violations.map(v => ({id: v.id, n: v.nodes.length, t: v.nodes[0].target.join(' ')})))")
            if res: bad += 1; print(theme, r, json.dumps(res)[:400])
        pg.close()
    b.close()
print('axe: clean' if not bad else f'axe: {bad} screens with issues')
sys.exit(1 if bad else 0)
