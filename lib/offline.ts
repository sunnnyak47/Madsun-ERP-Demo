/**
 * Desktop app (Mac/Windows) mein sab kuch isi computer par chalta hai.
 * desktop/main.js yeh flag lagata hai; website par yeh hamesha false hai.
 */
export const OFFLINE = process.env.MADSUN_OFFLINE === "1";
