// One place for build-time settings, validated so a typo never silently turns on demo data in production.
const mode = (import.meta.env.VITE_DATA_MODE ?? 'live') as string;

export const env = {
  dataMode: mode === 'mock' ? 'mock' : 'live',
  isPreview: import.meta.env.VITE_PREVIEW === '1',
  apiBase: (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1',
  // The website runs the phone-first sign-in and hands back with ?handoff= (D89).
  websiteUrl: ((import.meta.env.VITE_WEBSITE_URL as string | undefined) || 'https://resq-website-dusky.vercel.app').replace(/\/+$/, ''),
  clinicianUrl: ((import.meta.env.VITE_CLINICIAN_APP_URL as string | undefined) || 'https://ref.resqhealth.africa').replace(/\/+$/, ''),
  // ResQ's public contacts, as on the website's Help Centre.
  supportPhone: (import.meta.env.VITE_SUPPORT_PHONE as string | undefined) || '+2347068393906',
  supportWhatsApp: (import.meta.env.VITE_SUPPORT_WHATSAPP as string | undefined) || '+2347068393906',
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || 'Hello@resqhealthcare.com',
  version: '0.1.0',
} as const;

// A plain build-time constant, so the build drops every demo-only branch from live code.
export const isMock: boolean = import.meta.env.VITE_DATA_MODE === 'mock';
