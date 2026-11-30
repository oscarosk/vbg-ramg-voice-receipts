'use strict';
// Rule-based understanding for Hindi / Hinglish / English speech.
// Works on Devanagari (what Chrome's hi-IN recogniser returns) and on
// Roman-script Hinglish (what en-IN or a typed fallback returns).
// No API key is needed for anything in this file.

const NUM_WORDS = {
  // Devanagari
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7,
  'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15,
  'पन्द्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20, 'पच्चीस': 25,
  'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60,
  // Roman Hinglish
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, chah: 6,
  saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10, dus: 10, gyarah: 11, barah: 12, terah: 13,
  chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20, bis: 20,
  pachchis: 25, tees: 30, chalis: 40, pachas: 50, saath: 60,
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
};

const DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

const YES = ['हाँ', 'हां', 'हा', 'जी', 'जी हाँ', 'जी हां', 'ठीक', 'ठीक है', 'सही', 'सही है', 'बिल्कुल', 'हाँ जी', 'हां जी',
  'haan', 'han', 'ha', 'haa', 'ji', 'theek', 'thik', 'sahi', 'yes', 'yeah', 'yep', 'correct', 'ok', 'okay', 'bilkul'];
const NO = ['नहीं', 'नही', 'ना', 'गलत', 'ग़लत', 'नहीं जी', 'nahi', 'nahin', 'nai', 'na', 'galat', 'no', 'nope', 'wrong'];

const WEEKDAYS = [
  ['रविवार', 'इतवार', 'ravivar', 'itwar', 'sunday'],
  ['सोमवार', 'somvar', 'somwar', 'monday'],
  ['मंगलवार', 'mangalvar', 'mangalwar', 'tuesday'],
  ['बुधवार', 'budhvar', 'budhwar', 'wednesday'],
  ['गुरुवार', 'बृहस्पतिवार', 'guruvar', 'guruwar', 'thursday'],
  ['शुक्रवार', 'shukravar', 'shukrawar', 'friday'],
  ['शनिवार', 'shanivar', 'shaniwar', 'saturday'],
];

const MONTHS = [
  ['जनवरी', 'january', 'jan'], ['फरवरी', 'फ़रवरी', 'february', 'feb'], ['मार्च', 'march'], ['अप्रैल', 'april', 'apr'],
  ['मई', 'may'], ['जून', 'june', 'jun'], ['जुलाई', 'july', 'jul'], ['अगस्त', 'august', 'aug'],
  ['सितंबर', 'सितम्बर', 'september', 'sep'], ['अक्टूबर', 'october', 'oct'], ['नवंबर', 'नवम्बर', 'november', 'nov'],
  ['दिसंबर', 'दिसम्बर', 'december', 'dec'],
];

function normalise(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/[०-९]/g, (d) => DEV_DIGITS[d]);
  t = t.replace(/[।,.!?;:"'“”‘’()]/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function tokens(text) {
  return normalise(text).split(' ').filter(Boolean);
}

function hasAny(text, words) {
  const t = ' ' + normalise(text) + ' ';
  return words.some((w) => t.includes(' ' + w + ' '));
}

function isYes(text) {
  if (isNo(text)) return false;
  return hasAny(text, YES);
}

function isNo(text) {
  return hasAny(text, NO);
}

// Returns the first number spoken, as digits or words ("das", "दस", "15").
function parseNumber(text) {
  const toks = tokens(text);
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    if (/^\d+$/.test(tok)) return parseInt(tok, 10);
    if (NUM_WORDS[tok] !== undefined) return NUM_WORDS[tok];
  }
  return null;
}

// Number of people in a group request: "hum das log", "10 logon", "mere saath 4 aur" (=5).
function parseGroupSize(text) {
  const t = normalise(text);
  const m = t.match(/(\S+)\s+(लोग|लोगों|लोगो|आदमी|मजदूर|मज़दूर|जन|log|logon|logo|logg|aadmi|majdoor|mazdoor|people|persons|workers)/);
  if (m) {
    const n = parseNumber(m[1]);
    if (n) return n;
  }
  const s = t.match(/(साथ|saath|sath|with)\s+(\S+)\s+(और|aur|more|others)/);
  if (s) {
    const n = parseNumber(s[2]);
    if (n) return n + 1;
  }
  return null;
}

// Days of work asked for: "15 din", "पंद्रह दिन", "two weeks".
function parseDays(text) {
  const t = normalise(text);
  const m = t.match(/(\S+)\s+(दिन|din|days|day)/);
  if (m) {
    const n = parseNumber(m[1]);
    if (n) return n;
  }
  const w = t.match(/(\S+)\s+(हफ्ते|हफ़्ते|हफ्ता|सप्ताह|hafte|hafta|week|weeks)/);
  if (w) {
    const n = parseNumber(w[1]) || 1;
    return n * 7;
  }
  if (/(एक महीना|ek mahina|one month|a month)/.test(t)) return 30;
  return null;
}

function addDays(date, n) {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + n);
  return d;
}

function startOfDay(d) {
  const x = new Date(d.getTime());
  x.setHours(0, 0, 0, 0);
  return x;
}

// "आज", "kal se", "somvar se", "agle hafte", "5 dec", "2 तारीख" -> Date
function parseStartDate(text, now = new Date()) {
  const t = normalise(text);
  const today = startOfDay(now);
  if (/(परसों|parson|parso|day after tomorrow)/.test(t)) return addDays(today, 2);
  if (/(^| )(कल|kal|tomorrow)( |$)/.test(t)) return addDays(today, 1);
  if (/(^| )(आज|abhi|अभी|aaj|today|now|turant|तुरंत)( |$)/.test(t)) return today;
  if (/(अगले हफ्ते|अगले हफ़्ते|अगले सप्ताह|agle hafte|next week)/.test(t)) return addDays(today, 7);
  for (let i = 0; i < WEEKDAYS.length; i++) {
    if (WEEKDAYS[i].some((w) => t.includes(w))) {
      let diff = (i - today.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return addDays(today, diff);
    }
  }
  const toks = tokens(text);
  for (let i = 0; i < toks.length; i++) {
    const n = /^\d+$/.test(toks[i]) ? parseInt(toks[i], 10) : NUM_WORDS[toks[i]];
    if (!n || n > 31) continue;
    const next = toks[i + 1] || '';
    const monthIdx = MONTHS.findIndex((names) => names.includes(next));
    const isTarikh = ['तारीख', 'tarikh', 'tareekh', 'date'].includes(next);
    if (monthIdx >= 0 || isTarikh) {
      let month = monthIdx >= 0 ? monthIdx : today.getMonth();
      let d = new Date(today.getFullYear(), month, n);
      if (d < today) d = monthIdx >= 0 ? new Date(today.getFullYear() + 1, month, n) : new Date(today.getFullYear(), month + 1, n);
      return d;
    }
  }
  return null;
}

const INTENTS = {
  demand: ['काम चाहिए', 'काम चाहिये', 'काम दो', 'काम दीजिए', 'रोजगार', 'रोज़गार', 'काम की मांग', 'काम मांग',
    'kaam chahiye', 'kam chahiye', 'kaam chahie', 'kaam do', 'rozgar', 'rojgar', 'need work', 'want work', 'work please', 'apply for work'],
  status: ['क्या हुआ', 'रसीद', 'स्थिति', 'अर्जी', 'अर्ज़ी', 'कब मिलेगा', 'नहीं मिला', 'अभी तक', 'status', 'rasid', 'raseed',
    'kya hua', 'arzi', 'arji', 'kab milega', 'nahi mila', 'abhi tak', 'receipt', 'what happened', 'not received'],
  help: ['मदद', 'समझ नहीं', 'फिर से', 'दोबारा', 'help', 'madad', 'phir se', 'dobara', 'repeat', 'samajh nahi'],
};

function detectIntent(text) {
  const t = ' ' + normalise(text) + ' ';
  const score = (list) => list.reduce((s, p) => s + (t.includes(p) ? 1 : 0), 0);
  const scores = Object.fromEntries(Object.entries(INTENTS).map(([k, v]) => [k, score(v)]));
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : null;
}

// Strip filler so "मेरा नाम रमेश है" -> "रमेश".
const NAME_FILLER = ['मेरा', 'नाम', 'है', 'मैं', 'हूं', 'हूँ', 'जी', 'का', 'की', 'के', 'और', 'साहब',
  'mera', 'naam', 'name', 'hai', 'main', 'mai', 'hoon', 'hun', 'ji', 'is', 'my', 'i', 'am', 'its', 'aur', 'and'];

function stripFiller(text) {
  return tokens(text).filter((w) => !NAME_FILLER.includes(w)).join(' ');
}

// Six-digit (or longer) receipt number, spoken as digits or in groups.
function parseReceiptNumber(text) {
  const digits = normalise(text).replace(/[^0-9]/g, '');
  if (digits.length >= 4) return digits.slice(-6);
  return null;
}

module.exports = {
  normalise, tokens, hasAny, isYes, isNo, parseNumber, parseGroupSize, parseDays,
  parseStartDate, detectIntent, stripFiller, parseReceiptNumber, addDays, startOfDay,
};
