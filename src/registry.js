'use strict';
// Demo job-card register for two gram panchayats. All names and numbers are
// fictional. In production this would be read from the state's job-card MIS.

const { normalise } = require('./nlu');

// peakSeason: the 60-day window a State notifies under section 6 of the
// VB-G RAM G Act, when no work is started or executed (sowing and harvest).
// These windows are a FICTIONAL demo notification: [month, day] ranges, inclusive.
const DEMO_PEAK_SEASON = [
  { from: [7, 5], to: [8, 18], label_hi: 'धान रोपाई', label_en: 'paddy transplanting' },   // 45 days
  { from: [11, 1], to: [11, 15], label_hi: 'धान कटाई', label_en: 'paddy harvest' },        // 15 days
];

const PANCHAYATS = [
  { code: 'RMP', name_hi: 'रामपुर', name_en: 'Rampur', block: 'Belaganj', district: 'Gaya', state: 'Bihar',
    aliases: ['रामपुर', 'rampur', 'raampur', 'ramapur'], peakSeason: DEMO_PEAK_SEASON },
  { code: 'SMR', name_hi: 'सिमरी', name_en: 'Simri', block: 'Belaganj', district: 'Gaya', state: 'Bihar',
    aliases: ['सिमरी', 'simri', 'simari', 'shimri'], peakSeason: DEMO_PEAK_SEASON },
];

// Returns the notified peak-season window containing `date`, or null.
function peakWindowFor(panchayatCode, date) {
  const p = getPanchayat(panchayatCode);
  if (!p) return null;
  const y = date.getFullYear();
  for (const w of p.peakSeason) {
    const from = new Date(y, w.from[0] - 1, w.from[1]);
    const to = new Date(y, w.to[0] - 1, w.to[1]);
    if (date >= from && date <= to) return { ...w, fromDate: from, toDate: to };
  }
  return null;
}

// [name_hi, name_en, relation, relative_hi, relative_en, panchayat, card suffix, e-KYC done?]
// Existing job cards stay valid only for workers whose e-KYC is complete (PIB FAQ Q12).
const ROWS = [
  ['रमेश', 'Ramesh', 'पिता', 'सुरेश', 'Suresh', 'RMP', '001', true],
  ['रमेश', 'Ramesh', 'पिता', 'भोला', 'Bhola', 'RMP', '014', true],
  ['सुनीता', 'Sunita', 'पति', 'रमेश', 'Ramesh', 'RMP', '001', true],
  ['कमला', 'Kamla', 'पति', 'मोहन', 'Mohan', 'RMP', '002', false],
  ['मोहन', 'Mohan', 'पिता', 'शिवनाथ', 'Shivnath', 'RMP', '002', true],
  ['बबलू', 'Bablu', 'पिता', 'राजेंद्र', 'Rajendra', 'RMP', '003', true],
  ['गीता', 'Geeta', 'पति', 'बबलू', 'Bablu', 'RMP', '003', false],
  ['अनीता', 'Anita', 'पति', 'दिनेश', 'Dinesh', 'RMP', '004', true],
  ['दिनेश', 'Dinesh', 'पिता', 'जगदीश', 'Jagdish', 'RMP', '004', true],
  ['पूजा', 'Pooja', 'पिता', 'जगदीश', 'Jagdish', 'RMP', '004', true],
  ['राजू', 'Raju', 'पिता', 'हरि', 'Hari', 'RMP', '005', true],
  ['सीता', 'Sita', 'पति', 'राजू', 'Raju', 'RMP', '005', true],
  ['मुन्नी', 'Munni', 'पति', 'छोटू', 'Chhotu', 'RMP', '006', true],
  ['छोटू', 'Chhotu', 'पिता', 'बिरजू', 'Birju', 'RMP', '006', true],
  ['लक्ष्मी', 'Laxmi', 'पति', 'विनोद', 'Vinod', 'RMP', '007', true],
  ['विनोद', 'Vinod', 'पिता', 'रामदेव', 'Ramdev', 'RMP', '007', true],
  ['शांति', 'Shanti', 'पति', 'कैलाश', 'Kailash', 'RMP', '008', true],
  ['कैलाश', 'Kailash', 'पिता', 'बद्री', 'Badri', 'RMP', '008', true],
  ['रेखा', 'Rekha', 'पति', 'संजय', 'Sanjay', 'RMP', '009', true],
  ['संजय', 'Sanjay', 'पिता', 'धनराज', 'Dhanraj', 'RMP', '009', true],
  ['फूलमती', 'Phoolmati', 'पति', 'रामू', 'Ramu', 'SMR', '001', false],
  ['रामू', 'Ramu', 'पिता', 'गोपाल', 'Gopal', 'SMR', '001', false],
  ['सरिता', 'Sarita', 'पति', 'अशोक', 'Ashok', 'SMR', '002', true],
  ['अशोक', 'Ashok', 'पिता', 'महेश', 'Mahesh', 'SMR', '002', true],
  ['कमला', 'Kamla', 'पति', 'प्रमोद', 'Pramod', 'SMR', '003', true],
  ['प्रमोद', 'Pramod', 'पिता', 'रघु', 'Raghu', 'SMR', '003', true],
];

const WORKERS = ROWS.map(([hi, en, rel, relHi, relEn, pc, card, ekyc], i) => ({
  id: i + 1,
  name_hi: hi,
  name_en: en,
  relation: rel,
  relative_hi: relHi,
  relative_en: relEn,
  panchayat: pc,
  jobcard: `BR-GY-${pc}-${card}`,
  ekyc: ekyc !== false,
}));

// Loose phonetic key so "Sunita", "Suneeta", "सुनीता" all compare equal.
function key(s) {
  let t = normalise(s).replace(/[़]/g, '').replace(/[ँं]/g, 'n');
  t = t.replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a').replace(/h/g, '').replace(/w/g, 'v');
  t = t.replace(/(.)\1+/g, '$1');
  return t;
}

const DEV_KEYS = new Map();
for (const w of WORKERS) {
  DEV_KEYS.set(key(w.name_hi), w.name_en);
  DEV_KEYS.set(key(w.name_en), w.name_en);
  DEV_KEYS.set(key(w.relative_hi), w.relative_en);
  DEV_KEYS.set(key(w.relative_en), w.relative_en);
}

// Map one spoken token to a canonical English first name, if we know it.
function canonicalName(token) {
  return DEV_KEYS.get(key(token)) || null;
}

function findPanchayat(text) {
  const t = normalise(text);
  for (const p of PANCHAYATS) {
    if (p.aliases.some((a) => t.includes(a))) return p;
  }
  const toks = t.split(' ');
  for (const p of PANCHAYATS) {
    if (toks.some((tok) => p.aliases.some((a) => key(a) === key(tok)))) return p;
  }
  return null;
}

function getPanchayat(code) {
  return PANCHAYATS.find((p) => p.code === code) || null;
}

// Every registered worker whose first name appears in the text, per panchayat.
function namesInText(text, panchayatCode) {
  const found = [];
  const seen = new Set();
  for (const tok of normalise(text).split(' ')) {
    const canon = canonicalName(tok);
    if (!canon || seen.has(canon)) continue;
    const matches = WORKERS.filter((w) => w.name_en === canon && (!panchayatCode || w.panchayat === panchayatCode));
    if (matches.length) {
      seen.add(canon);
      found.push({ spoken: tok, name_en: canon, matches });
    }
  }
  return found;
}

// Tokens that look like names but are not on the register (so we can say so).
function unknownNames(text, stopwords) {
  const out = [];
  for (const tok of normalise(text).split(' ')) {
    if (tok.length < 3 || /\d/.test(tok) || stopwords.includes(tok)) continue;
    if (!canonicalName(tok)) out.push(tok);
  }
  return out;
}

function workersByIds(ids) {
  return ids.map((id) => WORKERS.find((w) => w.id === id)).filter(Boolean);
}

module.exports = { PANCHAYATS, WORKERS, peakWindowFor, findPanchayat, getPanchayat, namesInText, canonicalName, unknownNames, workersByIds, key };
