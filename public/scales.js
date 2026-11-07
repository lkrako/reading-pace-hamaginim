// Shared by the browser (public/app.js) and the server (server/app.js) – one source of truth.

/** School staff – may record a timed pace check, fluency and comprehension. */
export const STAFF_LISTENERS = {
  homeroom: 'מחנכת',
  principal: 'מנהלת',
  vice_principal: 'סגנית',
  language_coord: 'רכזת שפה',
  pedagogy_coord: 'רכזת פדגוגית',
  aide: 'סייעת',
  nora_teacher: 'המורה נורה',
  staff_other: 'אחר מצוות בית הספר',
};

/** Family – records minutes and "how was it" only. These are the only options on the parent link. */
export const FAMILY_LISTENERS = {
  parent: { label: 'הורה', icon: '👩‍👧' },
  grandparent: { label: 'סבא / סבתא', icon: '👵' },
  uncle: { label: 'דוד / דודה', icon: '🧑' },
};

/** Older entries recorded before the categories were split – shown, but no longer selectable. */
export const LEGACY_LISTENERS = {
  teacher: 'מורה', sibling: 'אח/אחות', friend: 'חבר/ה', self: 'לעצמו/ה', other: 'אחר',
};

export const isStaffListener = (t) => Object.hasOwn(STAFF_LISTENERS, t);
export const isFamilyListener = (t) => Object.hasOwn(FAMILY_LISTENERS, t);

export function listenerLabel(t) {
  return STAFF_LISTENERS[t] || FAMILY_LISTENERS[t]?.label || LEGACY_LISTENERS[t] || t;
}

/** Fluency & expression (school staff only). Index = stored value; index 0 unused. */
export const FLUENCY = [null,
  { short: 'אות-אות', text: 'קריאה מפורקת, אות אחר אות' },
  { short: 'בהברות', text: 'קריאה בהברות, בהיסוס' },
  { short: 'מילה-מילה', text: 'קריאה של מילים בודדות' },
  { short: 'בצירופים', text: 'קריאה בצירופים קצרים' },
  { short: 'שוטפת', text: 'קריאה שוטפת ברובה' },
  { short: 'שוטפת ומוטעמת', text: 'קריאה שוטפת עם הבעה והטעמה' },
];

/** Reading comprehension (school staff only). */
export const COMPREHENSION = [null,
  { short: 'לא הובן', text: 'לא הבין/ה את הטקסט' },
  { short: 'מעטה', text: 'הבנה מעטה, פרטים בודדים' },
  { short: 'חלקית', text: 'הבנה חלקית של הרעיון' },
  { short: 'בסיסית', text: 'הבנת הרעיון המרכזי' },
  { short: 'טובה', text: 'הבנה טובה, כולל פרטים' },
  { short: 'מעמיקה', text: 'הבנה מלאה, מסיק/ה מסקנות' },
];

/** "How was it?" – everyone. */
export const ENJOYMENT = [null,
  { icon: '😣', short: 'היה קשה' },
  { icon: '😕', short: 'קצת קשה' },
  { icon: '😐', short: 'בסדר' },
  { icon: '🙂', short: 'היה טוב' },
  { icon: '🤩', short: 'היה מעולה!' },
];
