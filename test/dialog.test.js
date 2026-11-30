'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaam-'));
process.env.WAGE_RATE_INR = '255';
const nlu = require('../src/nlu');
const dialog = require('../src/dialog');
const store = require('../src/store');
const reg = require('../src/registry');

function call(lines) {
  const s = dialog.newSession();
  let r;
  for (const l of lines) r = dialog.handle(s, l);
  return { s, r };
}

// ---------- understanding speech ----------
test('numbers in Devanagari, Hinglish, English and digits', () => {
  assert.strictEqual(nlu.parseNumber('पंद्रह'), 15);
  assert.strictEqual(nlu.parseNumber('das'), 10);
  assert.strictEqual(nlu.parseNumber('fourteen'), 14);
  assert.strictEqual(nlu.parseNumber('१२'), 12);
});

test('group size and days', () => {
  assert.strictEqual(nlu.parseGroupSize('हम दस लोग रामपुर से'), 10);
  assert.strictEqual(nlu.parseGroupSize('mere saath 4 aur'), 5);
  assert.strictEqual(nlu.parseDays('पंद्रह दिन का काम'), 15);
  assert.strictEqual(nlu.parseDays('do hafte'), 14);
});

test('start dates', () => {
  const now = new Date(2026, 10, 30); // Mon 30 Nov 2026
  assert.strictEqual(nlu.parseStartDate('कल से', now).getDate(), 1);
  assert.strictEqual(nlu.parseStartDate('aaj se', now).getDate(), 30);
  assert.strictEqual(nlu.parseStartDate('5 दिसंबर से', now).getMonth(), 11);
  assert.strictEqual(nlu.parseStartDate('budhvar se', now).getDay(), 3);
});

test('yes / no', () => {
  assert.ok(nlu.isYes('हाँ जी'));
  assert.ok(nlu.isYes('haan sahi hai'));
  assert.ok(nlu.isNo('नहीं, गलत है'));
  assert.ok(!nlu.isYes('nahi'));
});

test('worksite needs are understood', () => {
  assert.deepStrictEqual(dialog.parseNeeds('दो छोटे बच्चे साथ आएँगे'), { childrenUnder5: 2, nearOnly: false, lightWork: false });
  assert.ok(dialog.parseNeeds('door nahi ja sakte').nearOnly);
  assert.ok(dialog.parseNeeds('बुज़ुर्ग हूँ, हल्का काम').lightWork);
  assert.deepStrictEqual(dialog.parseNeeds('कुछ नहीं'), { childrenUnder5: 0, nearOnly: false, lightWork: false });
  assert.strictEqual(dialog.parseNeeds('क्या?'), null);
});

// ---------- the call ----------
test('group request in one sentence, duplicate name resolved by father\'s name', () => {
  store.reset();
  const { s, r } = call(['हम चार लोग रामपुर से, रमेश सुनीता कमला और बबलू, पंद्रह दिन का काम चाहिए कल से', 'सुरेश', 'कुछ नहीं', 'हाँ']);
  assert.ok(r.done);
  assert.strictEqual(r.demand.workers.length, 4);
  assert.strictEqual(r.demand.days, 15);
  assert.strictEqual(s.people.find((p) => p.name_en === 'Ramesh').chosen.relative_en, 'Suresh');
});

test('nothing is saved until the caller confirms', () => {
  store.reset();
  const before = store.list().length;
  const { s } = call(['kaam chahiye', 'rampur', 'mera naam sunita hai', 'das din', 'somvar se', 'kuch nahi']);
  assert.strictEqual(s.stage, 'confirm');
  assert.strictEqual(store.list().length, before);
});

test('caller can correct one field after the read-back', () => {
  store.reset();
  const { r } = call(['kaam chahiye', 'rampur', 'sunita', 'das din', 'kal se', 'kuch nahi', 'nahi, din galat hai', '14 din', 'haan']);
  assert.ok(r.done);
  assert.strictEqual(r.demand.days, 14);
});

test('requests under six days are raised to the legal minimum on consent (Sch. II 2(6))', () => {
  store.reset();
  const { r } = call(['kaam chahiye', 'rampur', 'sunita', 'char din', 'haan', 'kal se', 'kuch nahi', 'haan']);
  assert.strictEqual(r.demand.days, 6);
});

test('a start date in the notified peak season is moved after it, with consent (s. 6)', () => {
  store.reset();
  const { r } = call(['kaam chahiye', 'rampur', 'sunita', 'das din', '15 july se', 'haan', 'kuch nahi', 'haan']);
  const start = new Date(r.demand.startFrom);
  assert.strictEqual(start.getMonth(), 7); // August
  assert.strictEqual(start.getDate(), 19);
  assert.strictEqual(reg.peakWindowFor('RMP', start), null);
});

test('workers with pending e-KYC are warned on the call', () => {
  store.reset();
  const { r } = call(['kaam chahiye', 'rampur', 'kamla', 'das din', 'kal se', 'kuch nahi', 'haan']);
  assert.match(r.subtitle, /e-KYC is pending for Kamla/);
});

test('needs are saved with the request', () => {
  store.reset();
  const { r } = call(['kaam chahiye', 'rampur', 'sunita', 'das din', 'kal se', 'teen chhote bachche saath aayenge', 'haan']);
  assert.strictEqual(r.demand.needs.childrenUnder5, 3);
});

// ---------- the law's arithmetic ----------
test('deadline is 15 days from the later of application date and start date (s. 11(1))', () => {
  const applied = new Date(2026, 10, 30);
  assert.strictEqual(store.computeDeadline(applied, applied).getDate(), 15);
  assert.strictEqual(store.computeDeadline(applied, new Date(2026, 11, 7)).getDate(), 22);
});

test('allowance: 1/4 wage for the first 30 days, 1/2 after (s. 11(2))', () => {
  assert.strictEqual(dialog.allowanceFor(10, 1), Math.round(10 * 255 / 4));
  assert.strictEqual(dialog.allowanceFor(40, 1), Math.round(30 * 255 / 4 + 10 * 255 / 2));
  assert.strictEqual(dialog.allowanceFor(10, 3), Math.round(3 * 10 * 255 / 4));
});

test('overdue request offers a section 11 complaint and files it on yes', () => {
  store.reset();
  const { r } = call(['मेरी अर्ज़ी का क्या हुआ', 'रसीद 482017', 'हाँ']);
  assert.ok(r.claim.includes('482017'));
  assert.ok(r.claim.includes('धारा 11'));
  assert.ok(store.findByReceipt('482017').claim.allowance > 0);
});

test('unknown names are flagged, not silently dropped', () => {
  store.reset();
  const { r } = call(['kaam chahiye rampur se', 'zorawar']);
  assert.match(r.subtitle, /not on this panchayat's job-card list/);
});

test('empty speech asks to repeat', () => {
  const { r } = call(['   ']);
  assert.ok(r.retry);
});
