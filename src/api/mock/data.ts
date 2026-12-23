// Demo data for the portal. Fictional centres and people; prices are examples.
import type { Account, Booking, Catalog, Centre, CentreService, Policy, SafetyQuestion } from '../../contract/portal';
import { addDays, lagosYmd } from '../../domain/booking';

export const DEMO_PHONE = '+2348030000014';
export const DEMO_CODE = '123456';
export const DEMO_PASSWORD = 'Passw0rd!';

export const policy: Policy = {
  lateCancelPercent: 10,
  lateWindowHours: 24,
  freeReschedulesInWindow: 1,
  refundDays: 7,
  transactionFee: { percent: 1.5, flat: 100, cap: 2000 },
  centreAnswerHours: 24,
  referralExpiryDays: 30,
  referralReminderDay: 25,
  paymentCheckMinutes: 30,
  supportReplyHours: 2,
  bodyPartLimits: { 'CT Scan': 4, 'MRI Scan': 3, Ultrasound: 3, 'X-Ray': 6, Mammogram: 2, 'Lab test': 6 },
  bookAheadDays: 60,
  sameDayCutoffMinutes: 90,
  payByHours: 12,
  payByBeforeVisitHours: 2,
  // Finance sets the legal details in the admin portal; none are invented here.
  company: { name: 'ResQ Health', rcNumber: null, address: null, taxNote: null, email: 'Hello@resqhealthcare.com' },
};

/** Safety questions per scan (the doctor app's set, D29). Optional; a yes goes to the centre (D128). Need clinical sign-off (O30). */
const SAFETY: SafetyQuestion[] = [
  { id: 'pregnant', text: 'Could you be pregnant?', help: 'The centre may change how they do the scan.', appliesTo: { scanTypes: ['X-Ray', 'CT Scan', 'Mammogram'], sex: 'Female', minAge: 12, maxAge: 55 } },
  { id: 'pacemaker', text: 'Do you have a pacemaker, defibrillator or other implant?', appliesTo: { scanTypes: ['MRI Scan'] } },
  { id: 'metal', text: 'Any metal in your body (plates, pins, clips, shrapnel)?', appliesTo: { scanTypes: ['MRI Scan'] } },
  { id: 'small-spaces', text: 'Are you nervous in small spaces?', help: 'The centre can talk you through it or plan for it.', appliesTo: { scanTypes: ['MRI Scan', 'CT Scan'] } },
  { id: 'kidney', text: 'Any kidney problems?', appliesTo: { scanTypes: ['CT Scan', 'MRI Scan'], contrastOnly: true } },
  { id: 'contrast-allergy', text: 'Ever reacted badly to a contrast dye?', appliesTo: { scanTypes: ['CT Scan', 'MRI Scan'], contrastOnly: true } },
  { id: 'metformin', text: 'Do you take metformin for diabetes?', appliesTo: { scanTypes: ['CT Scan'], contrastOnly: true } },
  { id: 'breastfeeding', text: 'Are you breastfeeding?', appliesTo: { scanTypes: ['CT Scan', 'MRI Scan'], contrastOnly: true, sex: 'Female', minAge: 12, maxAge: 55 } },
];

/** What is in each package and panel. */
const INCLUDES: Record<string, string[]> = {
  'Basic check-up': ['Full blood count', 'Fasting blood sugar', 'Urinalysis', 'Blood pressure and BMI', "A doctor's review"],
  'Executive check-up': ['Full blood count', 'Lipid profile', 'Liver and kidney function', 'HbA1c', 'Chest X-ray', 'ECG', "A doctor's review"],
  "Women's health check": ['Full blood count', 'Pap smear', 'Breast ultrasound', 'Thyroid function', "A doctor's review"],
  "Men's health check": ['Full blood count', 'PSA', 'Lipid profile', 'Fasting blood sugar', "A doctor's review"],
  'Lipid profile': ['Total cholesterol', 'HDL', 'LDL', 'Triglycerides'],
  'Liver function test': ['ALT', 'AST', 'ALP', 'Bilirubin', 'Albumin'],
  'Kidney function test': ['Urea', 'Creatinine', 'Electrolytes'],
  'Full blood count': ['Haemoglobin', 'White cells', 'Platelets'],
};
/** How to get ready, per service. Example wording until a clinician signs it off (O24). */
const PREP: Record<string, string[]> = {
  'MRI Scan': ['Leave jewellery, watches and cards with a magnetic strip at home.'],
  'Fasting blood sugar': ['No food for 8 hours before. Water is fine.'],
  'Lipid profile': ['No food for 10 to 12 hours before. Water is fine.'],
  'Ultrasound|Pelvis': ['Drink 1 litre of water an hour before, and don\'t empty your bladder.'],
  'Ultrasound|Abdomen': ['No food for 6 hours before.'],
  'Mammogram': ['No deodorant or powder on the day.'],
};

// Body part names follow the website's finder (resq-website src/HomeHero.tsx), so a link from the website means the same here.
const PARTS: Record<string, string[]> = {
  'CT Scan': ['Head and brain', 'Neck', 'Chest', 'Abdomen', 'Pelvis', 'Abdomen and Pelvis', 'Spine', 'Sinuses'],
  'MRI Scan': ['Head and brain', 'Neck', 'Spine', 'Shoulder', 'Knee', 'Pelvis', 'Hand and wrist', 'Foot and ankle'],
  Ultrasound: ['Abdomen', 'Pelvis', 'Pregnancy', 'Breast', 'Neck', 'Heart'],
  'X-Ray': ['Chest', 'Spine', 'Shoulder', 'Knee', 'Pelvis', 'Hand and wrist', 'Foot and ankle'],
  Mammogram: ['Both breasts', 'Left breast', 'Right breast'],
  'Lab test': ['Full blood count', 'Malaria parasite', 'Fasting blood sugar', 'Lipid profile', 'Liver function test', 'Kidney function test', 'Thyroid function test', 'Urinalysis', 'HbA1c'],
  'Health screening': ['Basic check-up', 'Executive check-up', "Women's health check", "Men's health check"],
};

export const catalog: Catalog = {
  scanTypes: Object.keys(PARTS),
  bodyParts: [...new Set(Object.values(PARTS).flat())],
  partsByType: PARTS,
  contrastTypes: ['CT Scan', 'MRI Scan'],
  safety: [],
  // In live, ResQ sets these in the admin portal (D165).
  photos: { 'CT Scan': 'site/ct.jpg', 'MRI Scan': 'site/mri-room.jpg', Ultrasound: 'site/ultrasound-care.jpg', 'X-Ray': 'site/xray-room.jpg', Mammogram: 'site/screening.jpg', 'Lab test': 'site/lab.jpg', 'Health screening': 'site/screening.jpg' },
  synonyms: [
    { words: 'pregnancy scan baby scan antenatal', scanType: 'Ultrasound', bodyPart: 'Pregnancy' },
    { words: 'chest x-ray chest xray lungs', scanType: 'X-Ray', bodyPart: 'Chest' },
    { words: 'brain scan head scan brain head', scanType: 'MRI Scan', bodyPart: 'Head and brain' },
    { words: 'knee scan knee mri', scanType: 'MRI Scan', bodyPart: 'Knee' },
    { words: 'back scan spine back pain lower back', scanType: 'MRI Scan', bodyPart: 'Spine' },
    { words: 'echo echocardiogram heart scan', scanType: 'Ultrasound', bodyPart: 'Heart' },
    { words: 'health screening check-up checkup medical check', scanType: 'Health screening', bodyPart: 'Basic check-up' },
    { words: 'tummy scan stomach scan belly abdominal', scanType: 'Ultrasound', bodyPart: 'Abdomen' },
    { words: 'breast scan mammography', scanType: 'Mammogram', bodyPart: 'Both breasts' },
    { words: 'blood test fbc blood count', scanType: 'Lab test', bodyPart: 'Full blood count' },
    { words: 'malaria test mp', scanType: 'Lab test', bodyPart: 'Malaria parasite' },
    { words: 'sugar test diabetes test glucose', scanType: 'Lab test', bodyPart: 'Fasting blood sugar' },
    { words: 'cholesterol test lipid', scanType: 'Lab test', bodyPart: 'Lipid profile' },
    { words: 'urine test', scanType: 'Lab test', bodyPart: 'Urinalysis' },
    { words: 'ct cat scan', scanType: 'CT Scan' },
    { words: 'mri', scanType: 'MRI Scan' },
    { words: 'ultrasound sonography scan', scanType: 'Ultrasound' },
    { words: 'x-ray xray', scanType: 'X-Ray' },
    { words: 'lab test laboratory', scanType: 'Lab test' },
  ],
};

const BASE: Record<string, { price: number; minutes: number; tat: number }> = {
  'CT Scan': { price: 65000, minutes: 30, tat: 24 },
  'MRI Scan': { price: 150000, minutes: 45, tat: 48 },
  Ultrasound: { price: 18000, minutes: 20, tat: 4 },
  'X-Ray': { price: 12000, minutes: 15, tat: 6 },
  Mammogram: { price: 35000, minutes: 20, tat: 24 },
  'Lab test': { price: 6000, minutes: 10, tat: 24 },
  'Health screening': { price: 45000, minutes: 90, tat: 48 },
};
const SCREEN_PRICES: Record<string, number> = { 'Basic check-up': 45000, 'Executive check-up': 120000, "Women's health check": 85000, "Men's health check": 80000 };
const LAB_PRICES: Record<string, number> = { 'Full blood count': 6000, 'Malaria parasite': 3000, 'Fasting blood sugar': 2500, 'Lipid profile': 12000, 'Liver function test': 15000, 'Kidney function test': 14000, 'Thyroid function test': 22000, Urinalysis: 3000, HbA1c: 9000 };

const round = (n: number) => Math.round(n / 500) * 500;

/** What each kind of service is for, shown on the centre page (the patient app's description and uses). */
const ABOUT: Record<string, { description: string; uses: string }> = {
  'CT Scan': { description: 'A fast scan that uses X-rays to make detailed pictures in slices. You lie still on a table that moves through a ring. It takes a few minutes.', uses: 'Injuries, bleeding, chest and belly problems, and checking organs and bones.' },
  'MRI Scan': { description: 'Uses a strong magnet, not X-rays, to make detailed pictures of soft tissue. It is noisy, so you get ear protection. Lie still for 20 to 45 minutes.', uses: 'Brain, spine, joints and soft tissue, such as ligaments and discs.' },
  Ultrasound: { description: 'Sound waves make live pictures. A gel and a small probe go on your skin. Painless and safe in pregnancy.', uses: 'Pregnancy, belly and pelvis, thyroid, breast and the heart (echo).' },
  'X-Ray': { description: 'A quick picture using a small dose of X-rays. Takes a few minutes.', uses: 'Broken bones, the chest and lungs, and joints.' },
  Mammogram: { description: 'A low-dose X-ray of the breast. Each breast is pressed gently for a few seconds.', uses: 'Breast screening and checking a lump or change.' },
  'Lab test': { description: 'A small blood or urine sample, taken at the centre.', uses: 'Checks on blood count, infection, sugar, cholesterol, liver, kidneys and thyroid.' },
  'Health screening': { description: 'A set of tests and a review with a doctor, done in one visit.', uses: 'A general check of your health, even when you feel well.' },
};
/** Procedure codes (CPT), so people and doctors can search by them. Without contrast, then with. */
const CODES: Record<string, [string, string?]> = {
  'CT Scan|Head and brain': ['70450', '70460'], 'CT Scan|Chest': ['71250', '71260'], 'CT Scan|Abdomen': ['74150', '74160'], 'CT Scan|Pelvis': ['72192', '72193'],
  'CT Scan|Abdomen and Pelvis': ['74176', '74177'], 'CT Scan|Neck': ['70490', '70491'], 'CT Scan|Spine': ['72131', '72132'], 'CT Scan|Sinuses': ['70486', '70487'],
  'MRI Scan|Head and brain': ['70551', '70552'], 'MRI Scan|Spine': ['72148', '72149'], 'MRI Scan|Neck': ['70540', '70542'], 'MRI Scan|Knee': ['73721', '73722'],
  'MRI Scan|Shoulder': ['73221', '73222'], 'MRI Scan|Pelvis': ['72195', '72196'], 'MRI Scan|Hand and wrist': ['73221'], 'MRI Scan|Foot and ankle': ['73721'],
  'X-Ray|Chest': ['71046'], 'X-Ray|Knee': ['73560'], 'X-Ray|Spine': ['72100'], 'X-Ray|Shoulder': ['73030'], 'X-Ray|Pelvis': ['72170'], 'X-Ray|Hand and wrist': ['73110'], 'X-Ray|Foot and ankle': ['73610'],
  'Ultrasound|Abdomen': ['76700'], 'Ultrasound|Pelvis': ['76856'], 'Ultrasound|Pregnancy': ['76805'], 'Ultrasound|Breast': ['76641'], 'Ultrasound|Neck': ['76536'], 'Ultrasound|Heart': ['93306'],
  'Mammogram|Both breasts': ['77067'], 'Lab test|Full blood count': ['85025'], 'Lab test|Lipid profile': ['80061'], 'Lab test|HbA1c': ['83036'], 'Lab test|Liver function test': ['80076'],
};
const CONTRAST_TYPES = ['CT Scan', 'MRI Scan'];
const slug = (x: string) => x.toLowerCase().replace(/\W+/g, '-');

function services(id: string, factor: number, offers: string[], only: Record<string, string[]> = {}): CentreService[] {
  const out: CentreService[] = [];
  const add = (scanType: string, part: string | null, price: number, minutes: number, tat: number, contrast: CentreService['contrast'] = null) => {
    const code = part ? CODES[`${scanType}|${part}`]?.[contrast === 'With Contrast' ? 1 : 0] ?? null : null;
    const label = part ? (scanType === 'Lab test' || scanType === 'Health screening' ? part : `${shortType(scanType)}, ${part.toLowerCase()}`) : shortType(scanType);
    out.push({
      serviceId: `${id}-${slug(scanType)}-${part ? slug(part) : 'any'}${contrast ? `-${contrast === 'With Contrast' ? 'c' : 'nc'}` : ''}`,
      name: contrast ? `${label}, ${contrast.toLowerCase()}` : label,
      scanType, bodyPart: part, price: round(price), duration: minutes, turnaroundHours: tat, contrast,
      category: scanType === 'Lab test' || scanType === 'Health screening' ? 'Tests' : 'Scans',
      description: ABOUT[scanType]!.description, uses: ABOUT[scanType]!.uses, code,
      ...(part && INCLUDES[part] ? { includes: INCLUDES[part] } : {}),
      ...((part && (PREP[part] ?? PREP[`${scanType}|${part}`])) || PREP[scanType] ? { preparation: [...(PREP[scanType] ?? []), ...((part && (PREP[part] ?? PREP[`${scanType}|${part}`])) || [])] } : {}),
    });
  };
  for (const scanType of offers) {
    const b = BASE[scanType]!;
    if (scanType === 'Lab test' || scanType === 'Health screening') {
      const lab = scanType === 'Lab test';
      for (const [test, price] of Object.entries(lab ? LAB_PRICES : SCREEN_PRICES)) add(scanType, test, price * factor, lab ? 10 : 90, lab ? 24 : 48);
      continue;
    }
    const parts = only[scanType] ?? (PARTS[scanType] ?? []);
    for (const part of parts) {
      const combined = part.includes(' and ') && !['Head and brain', 'Hand and wrist', 'Foot and ankle'].includes(part);
      const price = b.price * factor * (combined ? 1.6 : 1);
      const minutes = b.minutes + (combined ? 15 : 0);
      if (CONTRAST_TYPES.includes(scanType)) {
        add(scanType, part, price, minutes, b.tat, 'Without Contrast');
        add(scanType, part, price * 1.35, minutes + 15, b.tat, 'With Contrast');
      } else add(scanType, part, price, minutes, b.tat);
    }
  }
  return out;
}

function shortType(t: string): string {
  return ({ 'CT Scan': 'CT scan', 'MRI Scan': 'MRI', 'X-Ray': 'X-ray' } as Record<string, string>)[t] ?? t;
}

const weekdays = (open: string, close: string, sat: [string, string] | null = ['09:00', '14:00']) => [
  ...[1, 2, 3, 4, 5].map((day) => ({ day, open, close })),
  ...(sat ? [{ day: 6, open: sat[0], close: sat[1] }] : []),
];

type Seed = [id: string, name: string, street: string, area: string, rating: [number, number] | null, factor: number, offers: string[], instant: boolean, km: number, extra?: Partial<Centre> & { only?: Record<string, string[]> }];
const ALL = ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray', 'Mammogram', 'Lab test', 'Health screening'];
const SEEDS: Seed[] = [
  ['northgate', 'Echolab', '12 Allen Avenue', 'Ikeja', [4.6, 128], 1.0, ALL, true, 3.2, { preparation: ['Remove jewellery and anything metal before an MRI.', 'Arrive 15 minutes early to fill the safety form.'], bring: ['Any earlier scan reports', "Your doctor's letter, if you have one"], facilities: ['Wheelchair access', 'Parking', 'Waiting area with seating'] }],
  ['harbour', 'Clinix Healthcare', '3 Adeola Odeku Street', 'Victoria Island', [4.8, 342], 1.25, ALL, true, 14.5, { only: { 'CT Scan': ['Head and brain', 'Chest', 'Abdomen', 'Pelvis', 'Abdomen and Pelvis', 'Neck', 'Sinuses'] }, facilities: ['Wheelchair access', 'Lift', 'Parking'] }],
  ['gbagada', 'Gbagada Imaging Centre', '5 Diya Street', 'Gbagada', [4.3, 41], 0.9, ['CT Scan', 'Ultrasound', 'X-Ray', 'Lab test'], false, 6.1, { confirmWithinHours: 24, preparation: ['For an abdominal ultrasound, drink 1 litre of water an hour before and do not empty your bladder.'] }],
  ['marina', 'Marina Scan Centre', '40 Broad Street', 'Lagos Island', [4.4, 96], 0.95, ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray', 'Mammogram'], false, 12.8, { confirmWithinHours: 24 }],
  ['lekki', 'Insight Plus Diagnostics', '7 Admiralty Way', 'Lekki', [4.7, 210], 1.15, ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray', 'Mammogram'], true, 18.0, { facilities: ['Wheelchair access', 'Parking', 'Female staff on request'] }],
  ['surulere', 'Surulere Diagnostic Hub', '22 Adeniran Ogunsanya Street', 'Surulere', [4.2, 58], 0.8, ['CT Scan', 'Ultrasound', 'X-Ray', 'Lab test'], false, 9.4, { only: { 'CT Scan': ['Head and brain', 'Chest', 'Abdomen'] }, confirmWithinHours: 24 }],
  ['yaba', 'Yaba Medical Imaging', '9 Herbert Macaulay Way', 'Yaba', null, 0.85, ['Ultrasound', 'X-Ray', 'Mammogram', 'Lab test'], false, 7.7, { minAge: 16, confirmWithinHours: 24 }],
  ['ikoyi', 'Ikoyi Scan and Wellness', '18 Awolowo Road', 'Ikoyi', [4.9, 77], 1.4, ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray', 'Mammogram', 'Lab test'], true, 15.3],
  ['maryland', 'Foremost Diagnostics', '2 Ikorodu Road', 'Maryland', [4.5, 150], 1.05, ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray', 'Lab test'], true, 4.0],
  ['festac', 'Festac Medical Imaging', '14 2nd Avenue', 'Festac', [4.0, 19], 0.78, ['Ultrasound', 'X-Ray', 'Lab test'], false, 21.6, { confirmWithinHours: 48 }],
  ['ogba', 'Ogba Scan Point', '6 Ogba Road', 'Ogba', null, 0.88, ['CT Scan', 'Ultrasound', 'X-Ray', 'Mammogram', 'Lab test'], false, 2.5, { confirmWithinHours: 24 }],
  ['magodo', 'Magodo Imaging and Heart', '11 CMD Road', 'Magodo', [4.6, 64], 1.1, ['CT Scan', 'MRI Scan', 'Ultrasound', 'X-Ray'], true, 8.9, { minAge: 12 }],
];

/** ResQ's partner centres (named as on the website). Their prices and times here are made up, so no ratings, reviews,
 *  accreditations or street addresses are invented for them. */
const PARTNERS: Record<string, string> = { northgate: 'logo-echo-lab.png', harbour: 'logo-clinix.png', lekki: 'logo-insight-plus.png', maryland: 'logo-foremost.png' };
const ROOMS = ['xray-room.jpg', 'ct.jpg', 'exam-room.jpg', 'mri-room.jpg', 'ward.jpg', 'ultrasound-care.jpg', 'mri.jpg', 'lab.jpg'];
const PHOTO: Record<string, string> = { 'CT Scan': 'ct.jpg', 'MRI Scan': 'mri.jpg', Ultrasound: 'ultrasound.jpg', 'X-Ray': 'xray.jpg', 'Lab test': 'lab.jpg', 'Health screening': 'screening.jpg', Mammogram: 'screening.jpg' };
const NAMES = ['Chioma A.', 'Tunde O.', 'Ngozi E.', 'Ibrahim K.', 'Funmi B.', 'Emeka N.'];
const SAYS: [number, string][] = [
  [5, 'Quick and well organised. My report came the next day.'],
  [4, 'Friendly staff. I waited about 20 minutes past my time.'],
  [5, 'Clean and calm, and they explained everything before the scan.'],
  [3, 'Good scan, but parking was hard to find.'],
  [5, 'They called to remind me what to bring. Very easy.'],
];

export const centres: Centre[] = SEEDS.map(([id, name, street, area, rating, factor, offers, instant, km, extra = {}], i) => {
  const { only, ...rest } = extra;
  const providerId = `prov-${id}`;
  // Each centre gets its own room photo (example photos; real centres send theirs, O25).
  const partner = PARTNERS[id];
  const r = partner ? null : rating;
  const reviews = r ? SAYS.slice(0, 3 + (i % 3)).map(([stars, text], k) => ({ id: `${id}-rv${k}`, author: NAMES[(i + k) % NAMES.length]!, rating: stars, text, at: new Date(Date.now() - (k * 9 + 3) * 864e5).toISOString(), helpful: (i * 3 + k * 5) % 13 })) : [];
  const breakdown = r ? { '5': Math.round(r[1] * 0.66), '4': Math.round(r[1] * 0.2), '3': Math.round(r[1] * 0.08), '2': Math.round(r[1] * 0.04), '1': Math.round(r[1] * 0.02) } : undefined;
  return {
    providerId, name, address: { street: partner ? undefined : street, area, city: area, state: 'Lagos' },
    phone: partner ? undefined : `+23480300010${String(i + 1).padStart(2, '0')}`,
    email: partner ? undefined : `hello@${id}imaging.example`,
    rating: r ? { average: r[0], count: r[1] } : null,
    instantBooking: instant, confirmWithinHours: instant ? null : 24, minAge: null,
    hours: id === 'harbour' ? [...[0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '07:00', close: '20:00' }))] : weekdays('08:00', id === 'festac' ? '16:00' : '18:00'),
    services: services(providerId, factor, offers, only),
    distanceKm: km,
    about: `${name} is a diagnostic centre in ${area}, Lagos, offering ${offers.map(shortType).map((x) => x.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}. Reports go to you, and to your doctor if they referred you, through ResQ.`,
    images: { cover: `site/${ROOMS[i % ROOMS.length]}`, logo: partner ? `site/${partner}` : null, gallery: [...new Set([ROOMS[i % ROOMS.length]!, ...offers.map((o) => PHOTO[o]!)].map((x) => `site/${x}`))].slice(0, 4) },
    social: partner ? {} : { website: `https://${id}imaging.example`, instagram: `https://instagram.com/${id}imaging` },
    accreditations: [],
    bookingPolicy: 'Arrive 15 minutes before your time with a photo ID and your booking reference. Free to change or cancel up to 24 hours before through ResQ. Late arrivals may be moved to the next free time.',
    ratingBreakdown: breakdown,
    reviews,
    ...rest,
  };
});

catalog.areas = [...new Set(centres.map((c) => c.address.area))].sort();
catalog.safety = SAFETY;

/** Public holidays all centres close for, and one centre's own closure, from today on. */
const HOLIDAYS: [string, string][] = [['12-25', 'Christmas Day'], ['12-26', 'Boxing Day'], ['01-01', "New Year's Day"]];
{
  const today = lagosYmd();
  const year = Number(today.slice(0, 4));
  const days = HOLIDAYS.flatMap(([md, reason]) => [`${year}-${md}`, `${year + 1}-${md}`].map((date) => ({ date, reason }))).filter((h) => h.date >= today).slice(0, 3);
  for (const c of centres) c.closures = [...days];
  const gb = centres.find((c) => c.providerId === 'prov-gbagada')!;
  gb.closures = [...days, { date: addDays(today, 2), reason: 'Closed for maintenance' }].sort((a, b) => a.date.localeCompare(b.date));
  // Charges paid at the centre, shown before booking.
  centres.find((c) => c.providerId === 'prov-marina')!.atCentreCharges = [{ name: 'Film and CD of your images', amount: 3000, note: 'Only if you want a copy to take away' }];
  centres.find((c) => c.providerId === 'prov-surulere')!.atCentreCharges = [{ name: 'Consumables (gloves, gel)', amount: 1500 }];
}

export const account: Account = {
  id: 'usr-zainab', firstName: 'Zainab', lastName: 'Yusuf', phone: DEMO_PHONE, email: 'zainab.yusuf@example.com',
  dob: '1990-03-14', sex: 'Female', address: { street: '4 Opebi Road', area: 'Ikeja', city: 'Ikeja', state: 'Lagos', country: 'NG' },
  photoUrl: null, emailVerified: true, hasPassword: true,
  notifications: { reminders: true, whatsapp: false, email: true, push: false, offers: false, offersAt: null },
  people: [{ id: 'ppl-mama', firstName: 'Halima', lastName: 'Yusuf', dob: '1958-07-02', sex: 'Female', relationship: 'Mother', phone: '+2348030000088' }],
  centreNumbers: { 'prov-lekki': 'IPD-20418' },
};

/** Referral codes printed on the doctor's requisition, for a lost link. */
export const REFERRAL_CODES: Record<string, string> = { 'REF-2412-0014': 'demo-zainab', 'REF-2412-0015': 'demo-booked', 'REF-2412-0021': 'demo-chinedu', 'REF-2411-0099': 'demo-expired' };

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const H = 3_600_000;

function base(id: string, c: Centre | null, scan: Booking['scan'], extra: Partial<Booking>): Booking {
  const lines = c ? scan.bodyParts.map((p) => {
    const s = c.services.find((x) => x.scanType === scan.scanType && (x.bodyPart === p || !x.bodyPart))!;
    return { serviceId: s.serviceId, bodyPart: p, name: s.name, price: s.price };
  }) : [];
  const total = lines.reduce((n, l) => n + l.price, 0);
  const fee = Math.min(Math.round(total * 0.015 + 100), 2000);
  return {
    id, reference: `RQ-${id.slice(-4).toUpperCase()}`, state: 'requested', source: 'search', referral: null,
    person: { firstName: 'Zainab', lastName: 'Yusuf', dob: '1990-03-14', sex: 'Female', phone: DEMO_PHONE, email: account.email },
    centre: c ? { providerId: c.providerId, name: c.name, address: c.address, phone: c.phone, instantBooking: c.instantBooking, confirmWithinHours: c.confirmWithinHours } : null,
    scan, services: lines, slot: null, centreLocked: false,
    money: { serviceTotal: total, transactionFee: fee, discount: 0, amountDue: total + fee, payment: 'none' },
    preparation: c?.preparation, bring: c?.bring, freeReschedulesLeft: 1, createdAt: iso(2 * 24 * H), events: [],
    ...extra,
  };
}

const C = (id: string) => centres.find((c) => c.providerId === `prov-${id}`)!;

function soonSlot(maxHours: number): { date: string; time: string } {
  // The latest daytime half hour (8 AM to 5 PM, Lagos) between 3 hours and maxHours from now.
  const fmt = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).toUpperCase().replace(/\s?([AP])M$/, ' $1M');
  let best: Date | null = null;
  for (let t = Math.ceil((Date.now() + 3 * H) / 1_800_000) * 1_800_000; t <= Date.now() + maxHours * H; t += 1_800_000) {
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', hour12: false }).format(new Date(t)));
    if (h >= 8 && h < 17) best = new Date(t);
  }
  const d = best ?? new Date(Date.now() + maxHours * H);
  return { date: lagosYmd(d), time: fmt(d) };
}

/** Zainab's bookings in the demo: one of each state the home card can show. */
export function seedBookings(): Booking[] {
  const today = lagosYmd();
  const paid = base('bk-1001', C('northgate'), { scanType: 'MRI Scan', bodyParts: ['Head and brain'] }, {});
  // About 20 hours away, on the half hour: inside the late window, so a late cancel and the free change show (D92).
  paid.state = 'paid'; paid.slot = soonSlot(23);
  paid.money = { ...paid.money, payment: 'paid', paid: { at: iso(20 * H), reference: 'PSK-88213', amount: paid.money.amountDue, method: 'card', source: 'Card ending 4081' } };
  paid.events = [{ type: 'requested', at: iso(26 * H), by: 'person' }, { type: 'accepted', at: iso(26 * H), by: 'centre', note: 'Instant booking' }, { type: 'paid', at: iso(20 * H), by: 'person' }];

  const waiting = base('bk-1002', C('gbagada'), { scanType: 'Ultrasound', bodyParts: ['Abdomen'] }, {});
  waiting.state = 'requested'; waiting.slot = { date: addDays(today, 3), time: '10:00 AM' }; waiting.acceptBy = new Date(Date.now() + 20 * H).toISOString();
  waiting.events = [{ type: 'requested', at: iso(4 * H), by: 'person' }];
  waiting.createdAt = iso(4 * H);

  const done = base('bk-1003', C('lekki'), { scanType: 'X-Ray', bodyParts: ['Chest'] }, {});
  done.state = 'report_ready'; done.slot = { date: addDays(today, -12), time: '11:00 AM' };
  done.money = { ...done.money, payment: 'paid', paid: { at: iso(13 * 24 * H), reference: 'PSK-77120', amount: done.money.amountDue, method: 'bank_transfer', source: 'Bank account (GTBank)' } };
  done.report = { status: 'ready', readyAt: iso(12 * 24 * H - 5 * H), turnaroundHours: 6, viewedAt: iso(11 * 24 * H) };
  done.reports = [{ id: 'rp-1003a', title: 'X-ray of the chest', status: 'final', readyAt: iso(12 * 24 * H - 5 * H), viewedAt: iso(11 * 24 * H), images: [{ id: 'im-1003a', name: 'Chest X-ray.jpg', type: 'image/jpeg', size: 812_000 }, { id: 'im-1003b', name: 'Chest X-ray (DICOM).dcm', type: 'application/dicom', size: 9_420_000 }] }];
  done.reportsExpected = 1;
  done.collect = { items: ['Your X-ray film'], where: 'The front desk at Insight Plus Diagnostics, Lekki', hours: 'Mon to Fri 8 AM to 6 PM, Sat 9 AM to 2 PM', readyFrom: iso(12 * 24 * H - 5 * H), collectedAt: null };
  done.visit = { checkedInAt: iso(12 * 24 * H + 1 * H), completedAt: iso(12 * 24 * H), outcome: 'completed' };
  done.events = [{ type: 'paid', at: iso(13 * 24 * H), by: 'person' }, { type: 'scanned', at: iso(12 * 24 * H), by: 'centre' }, { type: 'report_ready', at: iso(12 * 24 * H - 5 * H), by: 'centre' }];
  done.createdAt = iso(14 * 24 * H);

  const lab = base('bk-1004', C('maryland'), { scanType: 'Lab test', bodyParts: ['Full blood count'] }, {});
  lab.state = 'scanned'; lab.slot = { date: addDays(today, -1), time: '8:30 AM' };
  lab.money = { ...lab.money, payment: 'paid', paid: { at: iso(30 * H), reference: 'PSK-90321', amount: lab.money.amountDue, method: 'card', source: 'Card ending 4081' } };
  lab.report = { status: 'preparing', turnaroundHours: 24, expectedBy: iso(-6 * H) };
  lab.reportsExpected = 1;
  lab.visit = { checkedInAt: iso(27 * H), completedAt: iso(26 * H), outcome: 'completed' };
  lab.events = [{ type: 'paid', at: iso(30 * H), by: 'person' }, { type: 'scanned', at: iso(26 * H), by: 'centre' }];
  lab.createdAt = iso(2 * 24 * H);

  // Phase 2: one booking for each thing a centre can ask you before it accepts, and a card dispute.
  // A price change needs no approval (Mo, Dec 21): you pay what the price is at checkout.
  const price = base('bk-1005', C('marina'), { scanType: 'CT Scan', bodyParts: ['Abdomen'], contrast: 'With Contrast' }, {});
  price.state = 'requested'; price.slot = { date: addDays(today, 5), time: '11:00 AM' };
  price.atCentreCharges = C('marina').atCentreCharges;
  price.events = [{ type: 'requested', at: iso(6 * H), by: 'person' }];
  price.createdAt = iso(6 * H);

  const time = base('bk-1006', C('surulere'), { scanType: 'X-Ray', bodyParts: ['Knee'] }, {});
  time.state = 'requested'; time.slot = { date: addDays(today, 3), time: '9:00 AM' };
  time.ask = { kind: 'time', slot: { date: addDays(today, 4), time: '2:00 PM' }, note: 'Our X-ray room is booked that morning.' };
  time.events = [{ type: 'requested', at: iso(8 * H), by: 'person' }, { type: 'time_proposed', at: iso(2 * H), by: 'centre' }];
  time.createdAt = iso(8 * H);

  const letterB = base('bk-1007', C('ogba'), { scanType: 'CT Scan', bodyParts: ['Head and brain'], contrast: 'Without Contrast' }, {});
  letterB.state = 'requested'; letterB.slot = { date: addDays(today, 6), time: '10:30 AM' };
  letterB.ask = { kind: 'letter', note: "A CT scan needs a doctor's request letter. Add a photo of yours, or a ResQ doctor can call you, free." };
  letterB.events = [{ type: 'requested', at: iso(10 * H), by: 'person' }, { type: 'letter_needed', at: iso(3 * H), by: 'centre' }];
  letterB.createdAt = iso(10 * H);

  const part = base('bk-1008', C('festac'), { scanType: 'Lab test', bodyParts: ['Full blood count', 'Thyroid function test'] }, {});
  part.state = 'requested'; part.slot = { date: addDays(today, 2), time: '8:00 AM' };
  const thy = part.services.find((l) => l.bodyPart === 'Thyroid function test')!;
  part.ask = { kind: 'partial', unavailable: [{ serviceId: thy.serviceId, name: thy.name, price: thy.price }], note: 'Our thyroid analyser is being repaired this week.' };
  part.person = { firstName: 'Halima', lastName: 'Yusuf', dob: '1958-07-02', sex: 'Female', phone: '+2348030000088' };
  part.bookedBy = { id: 'usr-zainab', name: 'Zainab Yusuf' };
  part.events = [{ type: 'requested', at: iso(9 * H), by: 'person' }, { type: 'partly_available', at: iso(1 * H), by: 'centre' }];
  part.createdAt = iso(9 * H);

  const disputed = base('bk-1009', C('lekki'), { scanType: 'Ultrasound', bodyParts: ['Pelvis'] }, {});
  disputed.state = 'report_ready'; disputed.slot = { date: addDays(today, -30), time: '1:00 PM' };
  disputed.money = { ...disputed.money, payment: 'paid', paid: { at: iso(31 * 24 * H), reference: 'PSK-61004', amount: disputed.money.amountDue, method: 'card', source: 'Card ending 4081' }, dispute: { status: 'open', openedAt: iso(2 * 24 * H), outcome: null, note: 'Your bank asked about this payment.' } };
  disputed.report = { status: 'ready', readyAt: iso(30 * 24 * H - 3 * H), turnaroundHours: 4, viewedAt: iso(29 * 24 * H) };
  disputed.centrePatientNumber = 'IPD-20418';
  disputed.reports = [{ id: 'rp-1009a', title: 'Ultrasound of the pelvis', status: 'amended', readyAt: iso(30 * 24 * H - 3 * H), viewedAt: iso(29 * 24 * H), versions: [{ version: 2, at: iso(28 * 24 * H), reason: 'A measurement was corrected' }, { version: 1, at: iso(30 * 24 * H - 3 * H), reason: null }] }];
  disputed.reportsExpected = 1;
  disputed.visit = { checkedInAt: iso(30 * 24 * H + 1 * H), completedAt: iso(30 * 24 * H), outcome: 'completed' };
  disputed.events = [{ type: 'paid', at: iso(31 * 24 * H), by: 'person' }, { type: 'scanned', at: iso(30 * 24 * H), by: 'centre' }, { type: 'report_ready', at: iso(30 * 24 * H - 3 * H), by: 'centre' }, { type: 'dispute_opened', at: iso(2 * 24 * H), by: 'resq' }];
  disputed.createdAt = iso(32 * 24 * H);

  // Two lab tests for Halima: one result is in, the other is still coming.
  const two = base('bk-1010', C('maryland'), { scanType: 'Lab test', bodyParts: ['Full blood count', 'Lipid profile'] }, {});
  two.state = 'report_ready'; two.slot = { date: addDays(today, -2), time: '8:00 AM' };
  two.person = { firstName: 'Halima', lastName: 'Yusuf', dob: '1958-07-02', sex: 'Female', phone: '+2348030000088' };
  two.bookedBy = { id: 'usr-zainab', name: 'Zainab Yusuf' };
  two.money = { ...two.money, payment: 'paid', paid: { at: iso(3 * 24 * H), reference: 'PSK-55108', amount: two.money.amountDue, method: 'card', source: 'Card ending 4081' } };
  two.reports = [{ id: 'rp-1010a', title: 'Full blood count', status: 'final', readyAt: iso(20 * H), viewedAt: null }];
  two.reportsExpected = 2;
  two.report = { status: 'ready', readyAt: iso(20 * H), turnaroundHours: 24, viewedAt: null, expectedBy: iso(-20 * H) };
  two.visit = { checkedInAt: iso(2 * 24 * H + 1 * H), completedAt: iso(2 * 24 * H), outcome: 'completed' };
  two.events = [{ type: 'paid', at: iso(3 * 24 * H), by: 'person' }, { type: 'scanned', at: iso(2 * 24 * H), by: 'centre' }, { type: 'report_ready', at: iso(20 * H), by: 'centre' }];
  two.createdAt = iso(4 * 24 * H);

  return [paid, waiting, lab, price, time, letterB, part, done, disputed, two];
}

/** Referral links in the demo. The first is Zainab's; the second belongs to someone else (a forwarded link). */
export const referralSeeds = [
  { token: 'demo-zainab', doctorName: 'Adaeze Nwosu', person: { firstName: 'Zainab', lastName: 'Yusuf', dob: '1990-03-14', sex: 'Female' as const, phone: DEMO_PHONE }, scan: { scanType: 'MRI Scan', bodyParts: ['Knee'] }, reason: 'Right knee pain after a fall. Query meniscal tear.', centreId: null as string | null, slot: null as { date: string; time: string } | null, expired: false },
  { token: 'demo-booked', doctorName: 'Adaeze Nwosu', person: { firstName: 'Zainab', lastName: 'Yusuf', dob: '1990-03-14', sex: 'Female' as const, phone: DEMO_PHONE }, scan: { scanType: 'CT Scan', bodyParts: ['Chest'] }, reason: 'Persistent cough for six weeks.', centreId: 'prov-northgate', slot: { date: addDays(lagosYmd(), 4), time: '11:00 AM' }, expired: false },
  { token: 'demo-chinedu', doctorName: 'Adaeze Nwosu', person: { firstName: 'Chinedu', lastName: 'Eze', dob: '1970-02-03', sex: 'Male' as const, phone: '+2348030000021' }, scan: { scanType: 'CT Scan', bodyParts: ['Abdomen', 'Pelvis'], contrast: 'With Contrast' as const }, reason: 'Blood in urine.', centreId: null, slot: null, expired: false },
  { token: 'demo-expired', doctorName: 'Adaeze Nwosu', person: { firstName: 'Zainab', lastName: 'Yusuf', dob: '1990-03-14', sex: 'Female' as const, phone: DEMO_PHONE }, scan: { scanType: 'Ultrasound', bodyParts: ['Pelvis'] }, reason: '', centreId: null, slot: null, expired: true },
];
