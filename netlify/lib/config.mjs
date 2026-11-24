// Shared settings. Values here must match the options in appointment.html and contact.html.
export const DEPARTMENTS = ['orthopedics', 'trauma', 'rehab'];
export const DOCTORS = ['any', 'dr-habtamu', 'dr-matiyas', 'dr-yonatan'];
export const TIMES = ['morning', 'afternoon'];
export const INQUIRY = ['general', 'billing', 'referral'];
export const STATUSES = ['new', 'contacted', 'confirmed', 'cancelled', 'completed'];

export const LIMITS = {
  bodyBytes: 20000,
  submissionsPerHour: 5,      // per visitor (hashed IP) and per form
  loginFailures: 5,           // per 15 minutes per visitor
  minFillMs: 3000,            // a person cannot complete the form faster than this
  maxDaysAhead: 90,
};

export const TZ_OFFSET_MIN = 180; // Africa/Addis_Ababa is UTC+3 all year

export const env = (name, fallback = '') => {
  const v = globalThis.process?.env?.[name];
  return v === undefined || v === '' ? fallback : v;
};
