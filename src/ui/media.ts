// Photos for scans and centres. Centres send their own cover photo (Centre.images.cover); until they do, and for
// the visit itself, a photo of that kind of scan stands in. Files live in public/site and ship with the app.

const base = () => import.meta.env.BASE_URL;

const BY_TYPE: [RegExp, string][] = [
  [/mri/i, 'mri-room.jpg'],
  [/ct/i, 'ct.jpg'],
  [/x-?ray/i, 'xray-room.jpg'],
  [/ultra/i, 'ultrasound-care.jpg'],
  [/mammo/i, 'screening.jpg'],
  [/lab|blood|test/i, 'lab.jpg'],
  [/screen|check/i, 'screening.jpg'],
];

const abs = (u: string) => (/^(https?:|\/)/.test(u) ? u : `${base()}${u}`);

/**
 * A photo for a kind of scan or test ("MRI Scan", "Lab test"): the one set in the admin portal (`catalog.photos`,
 * D165) when the catalogue has it, else one that ships with the app.
 */
export function scanPhoto(scanType: string | undefined | null, photos?: Record<string, string> | null): string {
  const set = scanType && photos?.[scanType];
  if (set) return abs(set);
  const hit = BY_TYPE.find(([re]) => re.test(scanType ?? ''));
  return `${base()}site/${hit ? hit[1] : 'exam-room.jpg'}`;
}

const ROOMS = ['xray-room.jpg', 'ct.jpg', 'exam-room.jpg', 'mri.jpg', 'ward.jpg'];

/** A centre's cover photo, or a stand-in that stays the same for that centre. */
export function centrePhoto(c: { providerId: string; images?: { cover?: string | null } | null; services?: { scanType: string }[] }): string {
  const cover = c.images?.cover;
  if (cover) return /^(https?:|\/)/.test(cover) ? cover : `${base()}${cover}`;
  let h = 0;
  for (const ch of c.providerId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${base()}site/${ROOMS[h % ROOMS.length]}`;
}

/** Photos for people and care moments. */
export const PHOTOS = {
  care: () => `${base()}site/ultrasound-care.jpg`,
  doctor: () => `${base()}site/screening.jpg`,
};
