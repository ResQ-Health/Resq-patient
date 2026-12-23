"""End-to-end journeys against the demo build (npm run build:preview, served on PORT).
Run: python3 e2e/journeys.py [port]. Each journey runs on a phone and a desktop size."""
import sys, re
from playwright.sync_api import sync_playwright, expect

PORT = sys.argv[1] if len(sys.argv) > 1 else '5190'
BASE = f'http://localhost:{PORT}/index.html?frame=1#'
SIZES = {'phone': (390, 844), 'desktop': (1280, 860)}
failures = []

def fresh(b, size, cookies=True):
    ctx = b.new_context(viewport={'width': size[0], 'height': size[1]}, geolocation={'latitude': 6.60, 'longitude': 3.35}, permissions=['geolocation'])
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE + '/'); pg.evaluate('localStorage.clear()')
    if cookies: pg.evaluate("localStorage.setItem('resq-cookies', 'essential')")
    pg.goto(BASE + '/'); pg.wait_for_timeout(400)
    return ctx, pg, errs

def sign_in(pg):
    pg.goto(BASE + '/sign-in')
    pg.get_by_role('button', name='Continue', exact=True).click()
    pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click()
    expect(pg.get_by_text(re.compile('Good (morning|afternoon|evening), Zainab'))).to_be_visible(timeout=8000)

def book(pg, consent=False):
    # Two steps (D143): Continue to review, then Book. A guest ticks the terms on Review.
    cont = pg.get_by_role('button', name='Continue to review')
    if cont.is_visible():
        cont.click()
        pg.wait_for_timeout(400)
    if consent:
        c = pg.locator('.consent-check input')
        try: c.wait_for(state='visible', timeout=3000); c.check()
        except Exception: pass
    b = pg.get_by_role('button', name='Book', exact=True)
    try: b.wait_for(state='visible', timeout=3000)
    except Exception: return  # still on step 1: the test checks the errors
    b.click()

def website_sign_up(pg):
    # The website's steps: phone, code, Set up your account (email required for a phone sign-up), then Home.
    pg.goto(BASE + '/sign-in')
    expect(pg.get_by_role('heading', name='Welcome to ResQ.')).to_be_visible()
    pg.locator('#phone').fill('0812 345 6789')
    pg.get_by_role('button', name='Continue', exact=True).click()
    expect(pg.get_by_role('heading', name='Enter your code')).to_be_visible()
    pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click()
    expect(pg.get_by_role('heading', name='Set up your account')).to_be_visible()
    pg.locator('#fn').fill('Kemi'); pg.locator('#ln').fill('Adeyemi')
    pg.get_by_role('button', name='Create account').click()
    expect(pg.get_by_text('Enter your email address for booking confirmations.')).to_be_visible()
    pg.locator('#semail').fill('kemi@gmail.com'); pg.get_by_role('checkbox').check()
    pg.get_by_role('button', name='Create account').click()
    expect(pg.get_by_text(re.compile('(Good (morning|afternoon|evening)|Welcome to ResQ), Kemi'))).to_be_visible(timeout=8000)

def website_handoff_returns_to_page(pg):
    # Signed out on a booking page -> Log in -> the website hands back with ?handoff= -> the same page opens.
    pg.goto(BASE + '/bookings/bk-1001')
    pg.evaluate("localStorage.setItem('resq_return_to', '/bookings/bk-1001')")
    pg.goto(BASE + '/sign-in?handoff=demo')
    expect(pg.get_by_role('heading', name='MRI scan of the head and brain')).to_be_visible(timeout=8000)

def website_search_link(pg):
    pg.goto(BASE + '/search?service=MRI&body=Knee&location=Ikeja')
    expect(pg.get_by_text('MRI scan of the knee').first).to_be_visible(timeout=8000)
    expect(pg.locator('.ccard').first).to_contain_text('Ikeja')

def marketplace_choices_and_contrast(pg):
    # Signed out: search sits in the header. The finder works like the website's: dropdowns, then Search.
    pg.goto(BASE + '/')
    pg.locator('.find-link:visible').first.click()
    expect(pg.get_by_role('heading', name='Book a scan or test')).to_be_visible()
    pg.locator('.finder .select-btn').first.click()
    pg.get_by_role('dialog').get_by_role('option', name=re.compile('^CT Scan')).click()
    pg.get_by_role('dialog').locator('.pick-check', has_text='Chest').click()
    pg.get_by_role('dialog').get_by_role('button', name=re.compile('^Done')).click()
    pg.get_by_role('dialog').get_by_role('option', name=re.compile('^With contrast')).click()
    pg.locator('.finder').get_by_role('button', name='Search').click()
    expect(pg.get_by_role('heading', name='Centres for you')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('CT scan of the chest, with contrast').first).to_be_visible(timeout=8000)
    expect(pg.locator('.ccard').first.get_by_role('link', name='Book')).to_be_visible()
    expect(pg.locator('.ccard').first.get_by_role('link', name='View details')).to_have_count(0)

def search_by_code(pg):
    pg.goto(BASE + '/find?q=70552')
    expect(pg.get_by_text('MRI scan of the head and brain, with contrast').first).to_be_visible(timeout=8000)
    expect(pg.get_by_text('code 70552')).to_be_visible()

def filters(pg):
    pg.goto(BASE + '/find?type=X-Ray&parts=Chest')
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)
    before = pg.locator('.ccard').count()
    # D160: Filters opens a sheet of chips; Sort opens the finder's picker.
    pg.get_by_role('button', name=re.compile('^Filters')).click()
    pg.get_by_role('dialog').get_by_role('button', name='4.5 and above').click()
    pg.get_by_role('dialog').get_by_role('button', name=re.compile('^Show')).click()
    expect(pg.get_by_role('button', name=re.compile('^Filters'))).to_contain_text('1')
    pg.wait_for_timeout(1200)
    after = pg.locator('.ccard').count()
    assert 0 < after < before, (before, after)
    pg.get_by_role('button', name=re.compile('^Sort')).click()
    pg.get_by_role('option', name=re.compile('Lowest price')).click()
    expect(pg.get_by_role('button', name=re.compile('^Sort'))).to_contain_text('Lowest price')

def centre_page(pg):
    pg.goto(BASE + '/centres/prov-ikoyi?type=MRI%20Scan&parts=Knee&contrast=without')
    expect(pg.get_by_role('heading', name='Ikoyi Scan and Wellness')).to_be_visible(timeout=8000)
    expect(pg.locator('.gallery img').first).to_be_visible()
    expect(pg.get_by_role('heading', name='About')).to_be_visible()
    expect(pg.get_by_role('heading', name='Ratings and reviews')).to_be_visible()
    pg.get_by_role('tab', name=re.compile('^MRI')).click()
    expect(pg.get_by_text('Used for:')).to_have_count(0)  # service descriptions are in the backlog (D145)
    soon = pg.locator('.book-box .time').first
    t = soon.inner_text()
    soon.click()
    expect(pg.locator('.time.on')).to_have_text(t, timeout=8000)

def pick_time(pg):
    pg.locator('.time').first.click()

def guest_books_instant(pg, letter=False):
    # A guest books with no code: the number is shown back to catch typos, then pay (D111).
    pg.goto(BASE + '/find?type=X-Ray&parts=Chest')
    expect(pg.get_by_text('X-ray of the chest').first).to_be_visible(timeout=8000)
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)
    pg.locator('.ccard', has_text='Instant booking').first.get_by_role('link', name='Book').click()
    pick_time(pg)
    pg.get_by_label('First name').fill('Tola'); pg.get_by_label('Last name').fill('Bello')
    pg.locator('.dob-part input').nth(0).fill('4'); pg.locator('.dob-part input').nth(1).fill('5'); pg.locator('.dob-part input').nth(2).fill('1992')
    pg.get_by_role('button', name='Female').click()
    pg.get_by_label('Phone number').first.fill('08031112222')
    pg.get_by_label('Email').fill('tola@gmail.com')
    if letter:
        pg.locator('.file-pick input').set_input_files({'name': 'request.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 demo'})
        expect(pg.get_by_text('request.pdf')).to_be_visible()
    book(pg)
    expect(pg.get_by_text('Tick this to book.')).to_be_visible()
    book(pg, consent=True)
    expect(pg.get_by_role('dialog').get_by_text('+234 803 111 2222')).to_be_visible()
    expect(pg.locator('.code-input')).to_have_count(0)
    pg.get_by_role('dialog').get_by_role('button', name='Yes, book').click()
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name=re.compile('^Pay ')).click()
    pg.get_by_role('dialog').get_by_role('button', name=re.compile('^Pay ₦')).click()
    expect(pg.get_by_role('heading', name="You're booked")).to_be_visible(timeout=8000)
    # After paying: the nudge to create an account with that number.
    expect(pg.locator('.acct-card.strong')).to_contain_text('+234 803 *** 2222')

def guest_cannot_change_until_account(pg):
    guest_books_instant(pg, letter=True)
    pg.get_by_role('link', name='See how to get ready').click()
    expect(pg.get_by_text('request.pdf')).to_be_visible(timeout=8000)
    expect(pg.locator('.acct-needed', has_text='Change the time or cancel')).to_be_visible()
    expect(pg.get_by_role('link', name='Change the time')).to_have_count(0)

def guest_creates_account_and_keeps_booking(pg):
    guest_books_instant(pg)
    # D163: creating an account is a card of its own.
    card = pg.locator('.acct-card')
    expect(card.get_by_role('heading', name='Keep this booking in your account')).to_be_visible(timeout=8000)
    card.get_by_role('button', name='Create my account').click()
    # The website's sign-up, with the booking's number fixed and the name and email filled in.
    expect(pg.get_by_role('heading', name='Create your account')).to_be_visible(timeout=8000)
    expect(pg.locator('#lp0')).to_have_value('+234 803 111 2222')
    pg.get_by_role('button', name='Text me a code').click()
    pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click()
    expect(pg.locator('#fn')).to_have_value('Tola')
    expect(pg.locator('#semail')).to_have_value('tola@gmail.com')
    expect(pg).to_have_url(re.compile(r'sign-in\?ref=su-'))  # D125: a reference, never the details, in the link
    pg.get_by_role('checkbox').check()
    pg.get_by_role('button', name='Create account').click()
    # D149: a booking made with this number is yours; Home leads with it.
    expect(pg.get_by_role('heading', name='Is this booking yours?')).to_have_count(0)
    expect(pg.locator('.now-card, .now')).to_contain_text('X-ray of the chest', timeout=8000)
    pg.get_by_role('link', name='Bookings').first.click()
    expect(pg.get_by_role('heading', name='Bookings')).to_be_visible()
    pg.locator('.bk-row', has_text='X-ray of the chest').first.click(timeout=8000)
    expect(pg.get_by_role('link', name='Change the time')).to_be_visible(timeout=8000)

def guest_removes_from_phone(pg):
    guest_books_instant(pg)
    pg.get_by_role('link', name='See how to get ready').click()
    pg.get_by_role('button', name='Remove from this phone').click()
    expect(pg.get_by_role('heading', name='Book a scan or test')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/bookings')
    expect(pg.get_by_text('Your bookings live here')).to_be_visible()

def call_back(pg):
    pg.goto(BASE + '/find')
    pg.get_by_role('link', name='Request a call').first.click()
    expect(pg.get_by_role('heading', name='Talk to a ResQ doctor')).to_be_visible()
    pg.get_by_label('First name').fill('Tola'); pg.get_by_label('Last name').fill('Bello')
    pg.get_by_label('Phone number').fill('08031112222')
    pg.get_by_label("What's going on?").fill('Knee pain for three weeks after a fall')
    pg.get_by_role('checkbox').check()
    pg.get_by_role('button', name='Ask for a call').click()
    expect(pg.get_by_role('heading', name='A doctor will call you')).to_be_visible(timeout=8000)

def next_of_kin_asked_once(pg):
    sign_in(pg)
    pg.goto(BASE + '/book/prov-ikoyi?type=X-Ray&parts=Chest')
    pick_time(pg)
    pg.get_by_role('button', name=re.compile('Emergency contact and next of kin')).click()
    f = pg.locator('fieldset', has_text='Emergency contact')
    f.get_by_label('First name').fill('Musa'); f.get_by_label('Last name').fill('Yusuf')
    f.get_by_label('Phone number').fill('08032223333')
    f.get_by_label('Relationship').select_option('Spouse')
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/book/prov-ikoyi?type=X-Ray&parts=Chest')
    pick_time(pg)
    expect(pg.get_by_role('button', name=re.compile('Emergency contact and next of kin'))).to_have_count(0)
    pg.goto(BASE + '/account/details')
    expect(pg.locator('fieldset', has_text='Emergency contact').get_by_label('Last name')).to_have_value('Yusuf', timeout=8000)

def request_centre_never_charges_first(pg):
    sign_in(pg)
    pg.goto(BASE + '/book/prov-gbagada?type=X-Ray&parts=Chest')
    pick_time(pg)
    book(pg)
    expect(pg.get_by_text('has your request')).to_be_visible(timeout=8000)
    pg.locator('.toast').get_by_role('button', name='Dismiss').click()
    pg.goto(BASE + '/pay/' + pg.url.split('/bookings/')[1])
    expect(pg.get_by_text('The centre is still deciding')).to_be_visible()
    # The centre accepts (demo button), then Pay opens.
    pg.go_back(); pg.get_by_text('Demo: what the centre does').click(); pg.get_by_role('button', name='Centre answers now').click()
    expect(pg.get_by_role('link', name=re.compile('^Pay ₦'))).to_be_visible(timeout=12000)

def referral_link_new_person(pg):
    # A locked preview, then one code to the referral's phone (D118); details prefilled and editable, phone locked,
    # the doctor's note hidden. A correction is noted (D114).
    pg.goto(BASE + '/r/demo-chinedu')
    expect(pg.get_by_role('heading', name="Chinedu, you've been referred for a CT scan")).to_be_visible(timeout=8000)
    expect(pg.get_by_label('First name')).to_have_count(0)
    expect(pg.get_by_text('abdomen', exact=False)).to_have_count(0)
    pg.get_by_role('button', name='Text me a code').click()
    pg.locator('.code-input').fill('123456')
    expect(pg.get_by_role('heading', name='CT scan of the abdomen and pelvis, with contrast')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Blood in urine')).to_have_count(0)
    expect(pg.get_by_label('First name')).to_have_value('Chinedu')
    pg.locator('.consent-check input').check()
    expect(pg.locator('.locked')).to_contain_text('0021')
    pg.locator('.dob-part input').nth(0).fill('4')
    pg.get_by_role('button', name='Choose a centre').click()
    expect(pg.get_by_role('heading', name='Choose a centre')).to_be_visible(timeout=8000)
    # D166: the referral look carries on: logo only, no menu.
    expect(pg.locator('.ref-flow')).to_be_visible()
    expect(pg.locator('.topbar')).to_have_count(0)
    pg.locator('.ccard').first.get_by_role('link', name='Book').click()
    expect(pg.locator('.ref-flow')).to_be_visible(timeout=8000)
    pick_time(pg)
    book(pg)
    expect(pg.get_by_text(re.compile("Pay to secure|has your request"))).to_be_visible(timeout=8000)
    pg.goto(BASE + '/bookings')
    pg.get_by_text('CT scan of the abdomen').first.click()
    expect(pg.get_by_text(re.compile('You corrected your date of birth'))).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Blood in urine')).to_have_count(0)

def referral_doctor_chose_centre(pg):
    sign_in(pg)
    pg.goto(BASE + '/r/demo-booked')
    expect(pg.get_by_text('chosen by your doctor')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Continue').click()
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)

def referral_forwarded_to_someone_else(pg):
    sign_in(pg)
    pg.goto(BASE + '/r/demo-chinedu')
    expect(pg.get_by_text(re.compile('This referral is for'))).to_be_visible(timeout=8000)
    expect(pg.get_by_role('button', name='Switch account')).to_be_visible()

def cancel_late_and_centre_cancel(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001/cancel')
    # Within 24 hours: a free change is offered first, and 10% is kept on cancel (D92).
    expect(pg.get_by_text('Change the time for free instead')).to_be_visible(timeout=8000)
    expect(pg.get_by_text(re.compile('Kept for cancelling'))).to_be_visible()
    pg.goto(BASE + '/bookings/bk-1001')
    pg.get_by_text('Demo: what the centre does').click(); pg.get_by_role('button', name='Centre cancels').click()
    expect(pg.get_by_role('heading', name='Refund started')).to_be_visible(timeout=8000)
    expect(pg.get_by_text(re.compile('ResQ credit'))).to_have_count(0)
    expect(pg.get_by_role('heading', name='Centres that can see you soon')).to_be_visible()
    expect(pg.locator('.alt')).to_have_count(3)

def use_my_location(pg):
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Use my location').click()
    expect(pg.get_by_text(', near you')).to_be_visible(timeout=8000)
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)

def location_off_uses_connection(pg):
    # D152: with location off, the connection's city stands in, marked as approximate.
    pg.context.clear_permissions()
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Use my location').click()
    expect(pg.get_by_text(', around Ikeja, Lagos')).to_be_visible(timeout=15000)

def referral_link_forwarded_shows_preview_only(pg):
    pg.goto(BASE + '/r/demo-zainab')
    expect(pg.get_by_text('Dr Adaeze Nwosu made this referral for you on ResQ.')).to_be_visible(timeout=8000)
    expect(pg.get_by_role('heading', name='Your scan, three easy steps.')).to_be_visible()
    expect(pg.get_by_text(re.compile(r'\*\*\*')).first).to_be_visible()
    expect(pg.get_by_label('Date of birth')).to_have_count(0)
    expect(pg.get_by_label('First name')).to_have_count(0)

import base64
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH0p1wSAAAAAElFTkSuQmCC')

def account_photo_contacts_and_history(pg):
    sign_in(pg)
    pg.goto(BASE + '/account')
    pg.get_by_role('button', name='Add a profile photo').click()
    pg.locator('.photo-sheet input[type=file]').set_input_files({'name': 'me.png', 'mimeType': 'image/png', 'buffer': PNG})
    expect(pg.get_by_text('Photo updated')).to_be_visible(timeout=8000)
    # D156: you in a card on the left, with Edit details; the rest in three lists.
    card = pg.locator('.acc-card')
    expect(card.get_by_text('Date of birth')).to_be_visible()
    expect(pg.get_by_role('heading', name='Your care')).to_be_visible()
    card.get_by_role('link', name='Edit details').click()
    pg.locator('.contact-row', has_text='Phone number').get_by_role('button', name='Change').click()
    pg.get_by_label('New phone number').fill('08035556666')
    pg.get_by_role('button', name='Text me a code').click()
    pg.locator('.code-input').fill('123456')
    expect(pg.get_by_text('+234 803 555 6666')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/account/security')
    expect(pg.get_by_text('Phone number changed')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Profile photo changed')).to_be_visible()
    pg.get_by_role('button', name='Change password').click()
    pg.get_by_label('Current password').fill('Passw0rd!'); pg.get_by_label('New password').fill('NewPass123')
    pg.get_by_role('dialog').get_by_role('button', name='Save').click()
    expect(pg.get_by_text('Password changed').first).to_be_visible(timeout=8000)

def notifications_and_offers_consent(pg):
    sign_in(pg)
    pg.goto(BASE + '/account/notifications')
    expect(pg.get_by_text('Off unless you say yes')).to_be_visible(timeout=8000)
    pg.get_by_role('switch', name=re.compile('News and offers')).check()
    expect(pg.get_by_text(re.compile('You said yes on'))).to_be_visible(timeout=8000)

def recover_lost_phone(pg):
    pg.goto(BASE + '/sign-in')
    pg.get_by_role('link', name='Lost the phone you signed up with?').click()
    pg.get_by_label('The email on your account').fill('zainab.yusuf@example.com')
    pg.get_by_role('button', name='Email me a code').click()
    pg.locator('.code-input').fill('123456')
    pg.get_by_label('New phone number').fill('08037778888')
    pg.get_by_role('button', name='Text me a code').click()
    pg.locator('.code-input').fill('123456')
    expect(pg.get_by_role('heading', name='Login and security')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Account recovered with a new phone')).to_be_visible()

def referral_code_opens_preview(pg):
    pg.goto(BASE + '/find')
    pg.get_by_role('button', name='Have a referral code instead?').click()
    pg.get_by_label('Referral code').fill('ref-2412-0021')
    pg.get_by_role('button', name='Open my referral').click()
    expect(pg.get_by_role('heading', name="Chinedu, you've been referred for a CT scan")).to_be_visible(timeout=8000)

def under_18_books_through_a_parent(pg):
    pg.goto(BASE + '/book/prov-ogba?type=X-Ray&parts=Chest')
    pick_time(pg)
    pg.get_by_label('First name').fill('Dayo'); pg.get_by_label('Last name').fill('Ade')
    pg.locator('.dob-part input').nth(0).fill('4'); pg.locator('.dob-part input').nth(1).fill('5'); pg.locator('.dob-part input').nth(2).fill('2011')
    pg.get_by_role('button', name='Male', exact=True).click()
    pg.get_by_label('Phone number').first.fill('08031112233')
    book(pg, consent=True)
    expect(pg.get_by_text(re.compile('Ask a parent or guardian to book for you'))).to_be_visible()

def guest_books_for_someone_else(pg):
    pg.goto(BASE + '/book/prov-northgate?type=X-Ray&parts=Chest')
    pick_time(pg)
    pg.get_by_role('radio', name='A loved one').click() if pg.get_by_role('radio', name='A loved one').count() else pg.get_by_role('button', name='A loved one').click()
    pg.get_by_label('First name').first.fill('Mama'); pg.get_by_label('Last name').first.fill('Bello')
    pg.locator('.dob-part input').nth(0).fill('4'); pg.locator('.dob-part input').nth(1).fill('5'); pg.locator('.dob-part input').nth(2).fill('1950')
    pg.get_by_role('button', name='Female').click()
    pg.locator('.you-box').get_by_label('First name').fill('Tola'); pg.locator('.you-box').get_by_label('Last name').fill('Bello')
    pg.locator('.you-box').get_by_label('Phone number').fill('08031112222')
    book(pg, consent=True)
    expect(pg.get_by_role('dialog').get_by_text('+234 803 111 2222')).to_be_visible()
    pg.get_by_role('dialog').get_by_role('button', name='Yes, book').click()
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Mama Bello')).to_be_visible()

def delete_blocked_while_visit_paid(pg):
    sign_in(pg)
    pg.goto(BASE + '/account/delete')
    pg.get_by_role('button', name='Text me a code to confirm').click()
    pg.locator('.code-input').fill('123456')
    expect(pg.get_by_text(re.compile('You have a paid visit coming up'))).to_be_visible(timeout=8000)

def pay_now(pg):
    pg.get_by_role('button', name=re.compile('^Pay ')).click()
    pg.get_by_role('dialog').get_by_role('button', name=re.compile('^Pay ₦')).click()

def safety_and_note_go_to_the_centre(pg):
    # D128: optional safety answers and a note travel with the booking; nothing else changes.
    sign_in(pg)
    pg.goto(BASE + '/book/prov-northgate?type=MRI%20Scan&parts=Knee&contrast=without')
    pick_time(pg)
    # D153: booking for yourself shows your details, with Change.
    expect(pg.locator('.view-card')).to_contain_text('Zainab Yusuf')
    expect(pg.get_by_label('First name')).to_have_count(0)
    q = pg.get_by_role('group', name='Do you have a pacemaker, defibrillator or other implant?')
    q.get_by_role('button', name='Yes').click()
    pg.get_by_role('button', name=re.compile('More for the centre')).click()
    pg.get_by_label(re.compile('Note for the centre')).fill('I use a wheelchair')
    pg.get_by_role('button', name='Continue to review').click()
    expect(pg.get_by_role('heading', name='Review')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Leave jewellery, watches and cards with a magnetic strip at home.').first).to_be_visible()
    # D153: Review shows each part read-only, with its own Change.
    rv = pg.locator('.review-facts')
    expect(rv.locator('.rv-block', has_text='Safety check').locator('dd')).to_have_text('Yes')
    expect(rv.locator('.rv-block', has_text='For the centre').get_by_text('I use a wheelchair')).to_be_visible()
    rv.get_by_role('button', name='Change: For the centre').click()
    expect(pg.get_by_label(re.compile('Note for the centre'))).to_have_value('I use a wheelchair', timeout=8000)
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    expect(pg.get_by_text(re.compile('Pay by .* to keep this time'))).to_be_visible()
    pg.get_by_role('link', name='Your booking').click()
    fc = pg.locator('section[aria-labelledby=fc-h]')
    expect(fc.locator('dd').get_by_text('I use a wheelchair')).to_be_visible(timeout=8000)
    expect(fc.get_by_text('Do you have a pacemaker, defibrillator or other implant?')).to_be_visible()
    fc.get_by_role('button', name='Add').last.click()
    pg.get_by_label('Patient ID').fill('ECH-5521')
    pg.get_by_role('dialog').get_by_role('button', name='Save').click()
    expect(fc.locator('dd').get_by_text('ECH-5521')).to_be_visible(timeout=8000)

def saved_people_at_booking(pg):
    sign_in(pg)
    pg.goto(BASE + '/book/prov-northgate?type=X-Ray&parts=Chest')
    pick_time(pg)
    pg.get_by_role('radio', name='A loved one').click() if pg.get_by_role('radio', name='A loved one').count() else pg.get_by_role('button', name='A loved one').click()
    pg.get_by_role('button', name=re.compile('Halima Yusuf')).click()
    expect(pg.get_by_label('First name')).to_have_value('Halima')
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Halima Yusuf')).to_be_visible()
    # Someone new is saved for next time.
    pg.goto(BASE + '/book/prov-northgate?type=X-Ray&parts=Knee')
    pick_time(pg)
    pg.get_by_role('radio', name='A loved one').click() if pg.get_by_role('radio', name='A loved one').count() else pg.get_by_role('button', name='A loved one').click()
    pg.get_by_role('button', name='+ Someone new').click()
    pg.get_by_label('First name').fill('Musa'); pg.get_by_label('Last name').fill('Yusuf')
    pg.locator('.dob-part input').nth(0).fill('9'); pg.locator('.dob-part input').nth(1).fill('9'); pg.locator('.dob-part input').nth(2).fill('2015')
    pg.get_by_role('button', name='Male', exact=True).click()
    pg.get_by_label("How they're related to you").fill('Son')
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/account/people')
    expect(pg.get_by_text('Musa Yusuf')).to_be_visible(timeout=8000)

def centre_asks_and_you_answer(pg):
    sign_in(pg)
    # A new price needs no approval: it's what you pay at checkout.
    pg.goto(BASE + '/bookings/bk-1005')
    expect(pg.get_by_role('heading', name='Approve the new price?')).to_have_count(0)
    # Another time offered: take it.
    pg.goto(BASE + '/bookings/bk-1006')
    pg.get_by_role('button', name=re.compile('^Take ')).click()
    expect(pg.get_by_role('link', name=re.compile('^Pay ₦'))).to_be_visible(timeout=8000)
    # Part unavailable: go ahead without it; the thyroid test leaves the price.
    pg.goto(BASE + '/bookings/bk-1008')
    expect(pg.get_by_text(re.compile("can't do thyroid function test"))).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Go ahead without it').click()
    expect(pg.get_by_role('link', name=re.compile('^Pay ₦'))).to_be_visible(timeout=8000)
    expect(pg.locator('.price').get_by_text('Thyroid function test')).to_have_count(0)
    # A letter: add it and the centre looks again.
    pg.goto(BASE + '/bookings/bk-1007')
    pg.locator('#ask .file-pick input').set_input_files({'name': 'letter.jpg', 'mimeType': 'image/jpeg', 'buffer': b'\xff\xd8\xff demo'})
    pg.get_by_role('button', name=re.compile('^Send to ')).click()
    expect(pg.get_by_text('Letter sent')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Waiting for the centre').first).to_be_visible()

def discount_codes_with_reasons(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1006')
    pg.get_by_role('button', name=re.compile('^Take ')).click()
    expect(pg.get_by_role('link', name=re.compile('^Pay ₦'))).to_be_visible(timeout=8000)
    pg.get_by_role('link', name=re.compile('^Pay ₦')).click()
    pg.get_by_role('button', name='Have a discount code?').click()
    for code, reason in [('OLD2025', 'ended on'), ('LAB50', 'lab tests only'), ('RESQ2000', 'or more'), ('NOPE', "isn't right")]:
        pg.get_by_label('Discount code').fill(code); pg.get_by_role('button', name='Apply').click()
        expect(pg.get_by_text(re.compile(reason))).to_be_visible(timeout=8000)
    pg.get_by_label('Discount code').fill('welcome10'); pg.get_by_role('button', name='Apply').click()
    expect(pg.get_by_text(re.compile('WELCOME10'))).to_be_visible(timeout=8000)
    expect(pg.locator('.price-off')).to_be_visible()
    pay_now(pg)
    expect(pg.get_by_role('heading', name="You're booked")).to_be_visible(timeout=8000)

def pay_by_releases_the_time(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1006')
    pg.get_by_role('button', name=re.compile('^Take ')).click()
    expect(pg.get_by_text(re.compile('Pay by .* to keep this time'))).to_be_visible(timeout=8000)
    pg.get_by_text('Demo: what the centre does').click(); pg.get_by_role('button', name='Pay-by time passes').click()
    expect(pg.get_by_text('Time released').first).to_be_visible(timeout=8000)
    expect(pg.get_by_role('heading', name='Centres that can see you soon')).to_be_visible()

def receipts_and_payments(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1003')
    pg.get_by_role('link', name='Receipt').click()
    expect(pg.get_by_role('heading', name='Receipt')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Bank account (GTBank)').first).to_be_visible()
    pg.get_by_role('button', name='Email it to me').click()
    expect(pg.get_by_text(re.compile('Sent to'))).to_be_visible(timeout=8000)
    pg.goto(BASE + '/account')
    pg.get_by_role('link', name=re.compile('Payments & Refunds')).click()
    expect(pg.get_by_role('heading', name='Payments & Refunds')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Bank reviewing')).to_be_visible()
    pg.goto(BASE + '/bookings/bk-1009')
    expect(pg.get_by_text(re.compile('Your bank asked about this payment'))).to_be_visible(timeout=8000)

def dispute_pauses_changes(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001')
    expect(pg.get_by_role('link', name='Change the time')).to_be_visible(timeout=8000)
    pg.get_by_text('Demo: what the centre does').click(); pg.get_by_role('button', name='Bank disputes the payment').click()
    expect(pg.get_by_text(re.compile('Changing or cancelling is paused'))).to_be_visible(timeout=8000)
    expect(pg.get_by_role('link', name='Change the time')).to_have_count(0)

def closures_and_charges_shown(pg):
    pg.goto(BASE + '/centres/prov-gbagada')
    expect(pg.get_by_text(re.compile('Closed for maintenance')).first).to_be_visible(timeout=8000)
    pg.goto(BASE + '/book/prov-gbagada?type=X-Ray&parts=Chest')
    expect(pg.locator('.day', has_text='Closed').first).to_be_visible(timeout=8000)
    pg.goto(BASE + '/book/prov-marina?type=X-Ray&parts=Chest')
    pick_time(pg)
    expect(pg.get_by_text('Paid at the centre, not here')).to_be_visible(timeout=8000)

def demo_do(pg, label):
    d = pg.locator('details.demo')
    if not d.get_attribute('open') and d.get_attribute('open') != '':
        pg.get_by_text('Demo: what the centre does').click()
    pg.get_by_role('button', name=label).click()

def pass_checkin_and_review(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001')
    expect(pg.get_by_role('heading', name='Your check-in pass')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Show QR code').click()
    expect(pg.get_by_role('img', name=re.compile('QR code for booking RQ-1001'))).to_be_visible()
    expect(pg.locator('.qr svg')).to_be_visible(timeout=8000)
    demo_do(pg, 'You check in')
    expect(pg.get_by_role('heading', name="You're checked in")).to_be_visible(timeout=8000)
    demo_do(pg, 'Mark the visit done')
    expect(pg.get_by_role('heading', name=re.compile('How was Echolab'))).to_be_visible(timeout=8000)
    pg.get_by_role('radio', name='4 stars').click()
    pg.get_by_label('Your review').fill('Friendly and on time.')
    pg.get_by_role('button', name='Post review').click()
    expect(pg.get_by_role('heading', name='Your review')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/centres/prov-northgate')
    expect(pg.get_by_text('Friendly and on time.')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('· your review')).to_be_visible()

def visit_not_done_opens_a_case(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001')
    demo_do(pg, "Visit couldn't be done")
    expect(pg.get_by_role('heading', name="Your visit didn't happen")).to_be_visible(timeout=8000)
    expect(pg.get_by_text(re.compile('Our support team opened a case'))).to_be_visible()
    expect(pg.get_by_text("The centre didn't do all of it")).to_be_visible()

def missed_visit_i_was_there(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001')
    demo_do(pg, 'Centre marks you missed')
    expect(pg.get_by_text('Marked as missed').first).to_be_visible(timeout=8000)
    pg.get_by_role('link', name='I was there').click()
    expect(pg.get_by_role('radio', name=re.compile('I was there, but marked as missed'))).to_have_attribute('aria-checked', 'true', timeout=8000)
    pg.get_by_role('button', name=re.compile('^Send')).click()
    expect(pg.get_by_role('heading', name="We're on it")).to_be_visible(timeout=8000)

def results_by_person_several_reports(pg):
    sign_in(pg)
    pg.goto(BASE + '/results')
    expect(pg.get_by_role('button', name='Halima')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Halima').click()
    # Results arriving in parts is in the backlog (D145): what has arrived shows, nothing promises more.
    expect(pg.get_by_text(re.compile('1 more to come'))).to_have_count(0)
    pg.get_by_role('link', name=re.compile('Full blood count')).first.click()
    expect(pg.get_by_role('button', name='Download report')).to_be_visible(timeout=8000)
    # The next result arrives: two reports to switch between.
    pg.goto(BASE + '/bookings/bk-1010')
    demo_do(pg, 'Next result arrives')
    pg.goto(BASE + '/results/bk-1010')
    expect(pg.get_by_role('tab', name=re.compile('Lipid profile'))).to_be_visible(timeout=8000)
    pg.get_by_role('tab', name=re.compile('Lipid profile')).click()
    expect(pg.locator('.report h2')).to_have_text('Lipid profile', timeout=8000)

def amended_report_keeps_versions_images_collect(pg):
    sign_in(pg)
    pg.goto(BASE + '/results/bk-1009')
    expect(pg.get_by_text('Amended').first).to_be_visible(timeout=8000)
    pg.get_by_role('button', name=re.compile('^Version 1')).click()
    expect(pg.get_by_text(re.compile('Earlier version 1'))).to_be_visible(timeout=8000)
    pg.goto(BASE + '/results/bk-1003')
    expect(pg.get_by_role('heading', name='Images')).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Chest X-ray (DICOM).dcm')).to_be_visible()
    expect(pg.get_by_role('heading', name='To collect in person')).to_be_visible()
    expect(pg.get_by_role('button', name=re.compile('Share'))).to_have_count(0)

def report_a_review(pg):
    sign_in(pg)
    pg.goto(BASE + '/centres/prov-gbagada')
    pg.locator('.rv-list li').first.get_by_role('button', name='Report').click()
    pg.get_by_role('dialog').get_by_text("It's rude or hateful").click()
    pg.get_by_role('button', name='Send report').click()
    expect(pg.get_by_text('Thanks for telling us')).to_be_visible(timeout=8000)

def notices_bell_and_read(pg):
    sign_in(pg)
    bell = pg.locator('.topbar-bell')
    expect(bell).to_have_attribute('aria-label', re.compile(r'Updates, \d+ new'), timeout=8000)
    bell.click()
    expect(pg.get_by_role('heading', name='Updates')).to_be_visible(timeout=8000)
    expect(pg.locator('.notice').first).to_be_visible()
    pg.get_by_role('button', name='Mark all as read').click()
    expect(pg.locator('.notice.unread')).to_have_count(0, timeout=8000)
    expect(bell).to_have_attribute('aria-label', 'Updates', timeout=8000)
    pg.locator('.notice', has_text='Your results are ready').first.click()
    expect(pg).to_have_url(re.compile('/results/'), timeout=8000)

def support_conversation(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001/problem')
    pg.get_by_role('radio', name=re.compile('The centre turned me away')).click()
    pg.get_by_label('Tell us more').fill('They said the MRI was full.')
    pg.get_by_role('button', name=re.compile('^Send')).click()
    pg.get_by_role('link', name='See your request').click()
    expect(pg.get_by_role('heading', name=re.compile('Turned away at the centre'))).to_be_visible(timeout=8000)
    expect(pg.get_by_text('They said the MRI was full.')).to_be_visible()
    expect(pg.get_by_text(re.compile('SR-'))).to_be_visible()
    pg.get_by_label('Reply').fill('I am still at reception.')
    pg.get_by_role('button', name='Send', exact=True).click()
    expect(pg.get_by_text('I am still at reception.')).to_be_visible(timeout=8000)
    pg.get_by_text('Demo: what support does').click(); pg.get_by_role('button', name='Support resolves it').click()
    expect(pg.get_by_role('heading', name='How did we do?')).to_be_visible(timeout=8000)
    pg.get_by_role('radio', name='5 stars').click(); pg.get_by_role('button', name='Send rating').click()
    expect(pg.get_by_text('You rated this 5 out of 5')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Still not sorted? Reopen this request').click()
    pg.get_by_label("What's still wrong?").fill('No refund yet.')
    pg.get_by_role('button', name='Reopen').click()
    expect(pg.get_by_label('Reply')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/support/new')
    pg.get_by_label('Your question').fill('How do I add my HMO card?')
    pg.get_by_role('button', name='Send', exact=True).click()
    expect(pg.get_by_role('heading', name='A question')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/support')
    expect(pg.get_by_text('A question').first).to_be_visible(timeout=8000)

def call_back_to_booking_with_letter(pg):
    sign_in(pg)
    pg.goto(BASE + '/consult')
    pg.get_by_label("What's going on?").fill('Knee pain for three weeks after a fall')
    pg.get_by_role('checkbox').check()
    pg.get_by_role('button', name='Ask for a call').click()
    pg.get_by_role('link', name='See your call').click()
    expect(pg.get_by_role('heading', name='A doctor will call you')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Evening').click()
    expect(pg.get_by_role('button', name='Evening')).to_have_attribute('aria-pressed', 'true', timeout=8000)
    pg.get_by_text('Demo: what the doctor does').click(); pg.get_by_role('button', name='Doctor calls and writes a letter').click()
    expect(pg.get_by_role('heading', name='Your request letter is ready')).to_be_visible(timeout=8000)
    pg.get_by_role('link', name='Book with this letter').click()
    expect(pg.get_by_text('MRI scan of the knee').first).to_be_visible(timeout=8000)
    pg.locator('.ccard', has_text='Instant booking').first.get_by_role('link', name='Book').click()
    pick_time(pg)
    expect(pg.get_by_text('Your request letter goes with this booking.')).to_be_visible(timeout=8000)
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    pg.get_by_role('link', name='Your booking').click()
    expect(pg.get_by_text('ResQ request letter.pdf')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/consults')
    expect(pg.get_by_text('Letter ready')).to_be_visible(timeout=8000)

def guest_call_back_by_link(pg):
    pg.goto(BASE + '/consult')
    pg.get_by_label('First name').fill('Tola'); pg.get_by_label('Last name').fill('Bello')
    pg.get_by_label('Phone number').fill('08031112222')
    pg.get_by_label("What's going on?").fill('Bad cough for a month')
    pg.get_by_role('checkbox').check()
    pg.get_by_role('button', name='Ask for a call').click()
    pg.get_by_role('link', name='See your call').click()
    expect(pg.get_by_role('heading', name='A doctor will call you')).to_be_visible(timeout=8000)
    pg.get_by_text('Demo: what the doctor does').click(); pg.get_by_role('button', name='Call missed').click()
    expect(pg.get_by_role('heading', name='We missed you')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Ask for a call again').click()
    expect(pg.get_by_role('heading', name='A doctor will call you')).to_be_visible(timeout=8000)

def result_questions_call(pg):
    sign_in(pg)
    pg.goto(BASE + '/results/bk-1003')
    pg.get_by_role('link', name='Talk to a ResQ doctor about this').click()
    expect(pg.get_by_label("What's going on?")).to_have_value(re.compile('About my x-ray of the chest results'), timeout=8000)

def running_late_and_messages(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001')
    expect(pg.get_by_role('heading', name='Your check-in pass')).to_be_visible(timeout=8000)
    if pg.get_by_role('button', name="I'm running late").count():
        pg.get_by_role('button', name="I'm running late").click()
        pg.get_by_role('button', name='About 30 minutes').click()
        expect(pg.get_by_text(re.compile("knows you're running about 30 minutes late"))).to_be_visible(timeout=8000)
    pg.get_by_text('Messages we sent').click()
    expect(pg.locator('.sent-list li').first).to_be_visible(timeout=8000)
    expect(pg.get_by_text(re.compile('ResQ: Payment received')).first).to_be_visible()

def book_again_and_continue_later(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1003')
    pg.get_by_role('link', name=re.compile('Book again at Insight Plus')).click()
    expect(pg.get_by_role('heading', name='Insight Plus Diagnostics')).to_be_visible(timeout=8000)
    pick_time(pg)
    pg.goto(BASE + '/')
    expect(pg.get_by_text(re.compile('Finish booking your x-ray of the chest'))).to_be_visible(timeout=8000)
    pg.get_by_role('link', name='Continue').click()
    pg.get_by_role('button', name='Continue to review').click()
    expect(pg.get_by_role('heading', name='Review')).to_be_visible(timeout=8000)
    book(pg)
    expect(pg.get_by_role('heading', name='Pay to secure your time')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/')
    expect(pg.get_by_text(re.compile('Finish booking'))).to_have_count(0, timeout=8000)

def earlier_time_alert(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1002')
    pg.get_by_text(re.compile('Tell me if an earlier time opens')).click()
    expect(pg.locator('.earlier-toggle input')).to_be_checked(timeout=8000)
    demo_do(pg, 'An earlier time opens')
    expect(pg.get_by_role('heading', name='An earlier time opened')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name=re.compile('^Move to ')).click()
    expect(pg.get_by_text('Moved to the earlier time')).to_be_visible(timeout=8000)

def save_centre_and_your_centres(pg):
    sign_in(pg)
    pg.goto(BASE + '/centres/prov-marina')
    pg.get_by_role('button', name=re.compile('Save Marina Scan Centre')).click()
    expect(pg.get_by_role('button', name=re.compile('Saved: Marina'))).to_be_visible(timeout=8000)
    pg.goto(BASE + '/find')
    expect(pg.get_by_role('heading', name='Your centres')).to_be_visible(timeout=8000)
    expect(pg.locator('.pop-chip', has_text='Marina Scan Centre')).to_be_visible()
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    expect(pg.locator('.ccard', has_text='Marina Scan Centre').get_by_text('Saved')).to_be_visible(timeout=8000)

def saved_place_and_usual_search(pg):
    sign_in(pg)
    pg.goto(BASE + '/account/places')
    pg.get_by_role('button', name='Add a place').click()
    pg.get_by_label('Name').fill('Mum')
    pg.get_by_role('dialog').get_by_label('Search a city, area or address').fill('Surul')
    pg.get_by_role('dialog').get_by_role('option', name=re.compile('^Surulere')).click()
    pg.get_by_role('dialog').get_by_role('button', name='Save').click()
    expect(pg.get_by_text('Mum', exact=True)).to_be_visible(timeout=8000)
    # Near takes a saved place, or any place by search (D144).
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    pg.get_by_role('button', name='Edit search').click()
    pg.locator('.finder').get_by_role('button', name=re.compile('^Near')).click()
    pg.get_by_role('dialog').get_by_role('option', name=re.compile('^Near Mum')).click()
    pg.locator('.finder').get_by_role('button', name='Search').click()
    expect(pg.get_by_text(re.compile('near Mum')).first).to_be_visible(timeout=8000)
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    pg.get_by_role('button', name='Edit search').click()
    pg.locator('.finder').get_by_role('button', name=re.compile('^Near')).click()
    pg.get_by_role('dialog').get_by_label('Search a city, area or address').fill('Abuja')
    pg.get_by_role('dialog').get_by_role('option', name=re.compile('^Abuja')).click()
    pg.locator('.finder').get_by_role('button', name='Search').click()
    expect(pg.get_by_text(re.compile('near Abuja')).first).to_be_visible(timeout=8000)

def history_search(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings')
    pg.get_by_label('Search your bookings').fill('halima lab')
    expect(pg.get_by_text(re.compile(r'^\d+ bookings? found'))).to_be_visible(timeout=8000)
    expect(pg.get_by_text('Full blood count').first).to_be_visible()

def compare_centres(pg):
    pg.goto(BASE + '/search?type=X-Ray&parts=Chest')
    expect(pg.locator('.ccard').first).to_be_visible(timeout=8000)
    expect(pg.get_by_role('checkbox', name=re.compile('^Compare '))).to_have_count(pg.locator('.ccard').count())
    pg.get_by_role('checkbox', name=re.compile('^Compare ')).nth(0).click()
    # D161: Compare sits first in the sort bar; nothing floats over the cards.
    expect(pg.locator('.sort-tools .cmp-chip')).to_contain_text('pick one more', timeout=8000)
    pg.get_by_role('checkbox', name=re.compile('^Compare ')).nth(1).click()
    pg.get_by_role('link', name='Compare 2 centres').click()
    expect(pg.get_by_role('heading', name='Compare centres')).to_be_visible(timeout=8000)
    expect(pg.locator('.compare thead th')).to_have_count(3)
    expect(pg.get_by_role('rowheader', name='Soonest time')).to_be_visible()

def devices_and_two_step(pg):
    sign_in(pg)
    pg.goto(BASE + '/account/security')
    expect(pg.get_by_text('Safari on a Mac')).to_be_visible(timeout=8000)
    pg.get_by_role('button', name='Sign out of all other devices').click()
    expect(pg.get_by_text('Safari on a Mac')).to_have_count(0, timeout=8000)
    pg.get_by_role('button', name='Turn on').click()
    pg.get_by_role('button', name='Send a code').click()
    pg.get_by_label('Code', exact=True).fill('123456')
    pg.get_by_role('dialog').get_by_role('button', name='Turn on').click()
    expect(pg.get_by_text(re.compile('On. After your password'))).to_be_visible(timeout=8000)
    # Next password sign-in asks for a code.
    pg.goto(BASE + '/account'); pg.get_by_role('button', name='Sign out', exact=True).click()
    pg.goto(BASE + '/sign-in')
    pg.get_by_role('button', name='Sign in with a password').click()
    pg.locator('#ident').fill('08030000014'); pg.locator('#pw').fill('Passw0rd!')
    pg.locator('#pw').press('Enter')
    pg.locator('#code').fill('123456'); pg.get_by_role('button', name='Verify').click()
    expect(pg.locator('.topbar .topbar-bell, .topbar-me').first).to_be_visible(timeout=8000)

def someone_else_pays_by_link(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1006')
    pg.get_by_role('button', name=re.compile('^Take ')).click()
    pg.get_by_role('link', name=re.compile('^Pay ₦')).click()
    pg.get_by_role('button', name='Ask someone else to pay').click()
    link = pg.get_by_label('Payment link').input_value(timeout=8000)
    assert '#/p/' in link, link
    pg.goto(link)
    expect(pg.get_by_role('heading', name=re.compile('asked you to pay'))).to_be_visible(timeout=8000)
    pg.get_by_label('First name').fill('Tunde'); pg.get_by_label('Last name').fill('Yusuf')
    pg.get_by_role('button', name=re.compile('^Pay ₦')).click()
    pg.get_by_role('dialog').get_by_role('button', name=re.compile('^Pay ₦')).click()
    expect(pg.get_by_role('heading', name='Paid. Thank you')).to_be_visible(timeout=8000)
    pg.goto(BASE + '/bookings/bk-1006'); pg.reload()
    expect(pg.locator('dd', has_text=re.compile('^Tunde Yusuf$'))).to_be_visible(timeout=8000)

def letter_photo_read(pg):
    pg.goto(BASE + '/find')
    pg.locator('.letter-reader input[type=file]').set_input_files({'name': 'knee-mri-request.jpg', 'mimeType': 'image/jpeg', 'buffer': b'\xff\xd8\xff demo'})
    expect(pg.get_by_text(re.compile('It looks like your letter asks for'))).to_be_visible(timeout=8000)
    expect(pg.locator('.letter-reader b', has_text='MRI scan of the knee')).to_be_visible()
    pg.get_by_role('button', name="Yes, that's right").click()
    expect(pg.get_by_text('MRI scan of the knee').first).to_be_visible(timeout=8000)
    pg.locator('.ccard', has_text='Instant booking').first.get_by_role('link', name='Book').click()
    pick_time(pg)
    expect(pg.get_by_text('Your request letter goes with this booking.')).to_be_visible(timeout=8000)

def report_problem(pg):
    sign_in(pg)
    pg.goto(BASE + '/bookings/bk-1001/problem')
    pg.get_by_role('radio', name=re.compile('charged twice')).click()
    pg.get_by_role('button', name='Send').click()
    expect(pg.get_by_role('heading', name="We're on it")).to_be_visible(timeout=8000)

def results(pg):
    sign_in(pg)
    pg.goto(BASE + '/results')
    pg.get_by_text('X-ray of the chest').click()
    expect(pg.get_by_text('Impression: Normal study.')).to_be_visible(timeout=8000)

JOURNEYS = [earlier_time_alert, save_centre_and_your_centres, saved_place_and_usual_search, history_search, compare_centres, devices_and_two_step, someone_else_pays_by_link, letter_photo_read, notices_bell_and_read, support_conversation, call_back_to_booking_with_letter, guest_call_back_by_link, result_questions_call, running_late_and_messages, book_again_and_continue_later, pass_checkin_and_review, visit_not_done_opens_a_case, missed_visit_i_was_there, results_by_person_several_reports, amended_report_keeps_versions_images_collect, report_a_review, safety_and_note_go_to_the_centre, saved_people_at_booking, centre_asks_and_you_answer, discount_codes_with_reasons, pay_by_releases_the_time, receipts_and_payments, dispute_pauses_changes, closures_and_charges_shown, account_photo_contacts_and_history, notifications_and_offers_consent, recover_lost_phone, referral_code_opens_preview, under_18_books_through_a_parent, guest_books_for_someone_else, delete_blocked_while_visit_paid, use_my_location, location_off_uses_connection, referral_link_forwarded_shows_preview_only, website_sign_up, website_handoff_returns_to_page, website_search_link, marketplace_choices_and_contrast, search_by_code, filters, centre_page, guest_books_instant, guest_cannot_change_until_account, guest_creates_account_and_keeps_booking, guest_removes_from_phone, call_back, next_of_kin_asked_once, request_centre_never_charges_first, referral_link_new_person, referral_doctor_chose_centre, referral_forwarded_to_someone_else, cancel_late_and_centre_cancel, report_problem, results]

with sync_playwright() as p:
    b = p.chromium.launch()
    for size_name, size in SIZES.items():
        for j in JOURNEYS:
            ctx, pg, errs = fresh(b, size)
            try:
                j(pg)
                if errs: raise AssertionError(f'page errors: {errs[:3]}')
                print(f'ok    {size_name:8} {j.__name__}')
            except Exception as e:
                failures.append((size_name, j.__name__))
                pg.screenshot(path=f'/home/claude/shots/fail-{size_name}-{j.__name__}.png', full_page=True)
                print(f'FAIL  {size_name:8} {j.__name__}: {str(e).splitlines()[0][:220]}')
            ctx.close()
    b.close()
sys.exit(1 if failures else 0)
