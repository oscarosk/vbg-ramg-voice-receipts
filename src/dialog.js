'use strict';
// The phone-call conversation. One session per call. Every turn returns what
// the line says back (Hindi, with an English subtitle for reviewers).
//
// Design rules:
//  1. Ask for one missing thing at a time.
//  2. Never create a request without reading it back and hearing "haan".
//  3. If we did not understand, say so and give an example of what to say.
//
// Legal rules implemented (VB-G RAM G Act, 2025; in force 1 July 2026):
//  - Oral applications are valid; each must be registered with a dated receipt
//    (Sch. II para 2(1), 2(3)). Groups may apply together (para 2(4)).
//  - At least six days of continuous work per application (Sch. II para 2(6)).
//  - Work within 15 days of application, or from the date sought if later,
//    else a daily unemployment allowance (s. 11(1)): not less than 1/4 of the
//    wage rate for the first 30 days, not less than 1/2 after (s. 11(2)).
//  - No work during the State's notified 60-day peak agricultural season (s. 6).
//  - Work within 5 km where possible, +10% wage beyond (Sch. II para 3(5), 3(7));
//    a childminder when 5+ children under five come to a site (Sch. II para 4(3)).

const nlu = require('./nlu');
const reg = require('./registry');
const store = require('./store');

const WAGE_RATE = Number(process.env.WAGE_RATE_INR || 255); // illustrative; states notify actual rates
const MONTHS_HI = ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dHi(iso) { const d = new Date(iso); return `${d.getDate()} ${MONTHS_HI[d.getMonth()]}`; }
function dEn(iso) { const d = new Date(iso); return `${d.getDate()} ${MONTHS_EN[d.getMonth()]}`; }
function spellDigits(s) { return String(s).split('').join(' '); }

function reply(hi, en, extra = {}) {
  return { say: hi, subtitle: en, ...extra };
}

const GREETING = reply(
  'नमस्ते, काम चाहिए हेल्पलाइन में आपका स्वागत है। बताइए, कितने लोगों को, किस पंचायत में, कब से काम चाहिए? अपनी पुरानी अर्ज़ी के बारे में पूछना हो तो कहिए: मेरी अर्ज़ी का क्या हुआ।',
  'Welcome to the Kaam Chahiye helpline. Tell me how many people need work, in which panchayat, and from when. To check an old request, say "what happened to my request".'
);

const EXAMPLE = 'जैसे बोलिए: हम पाँच लोग रामपुर से, पंद्रह दिन का काम, कल से।';
const EXAMPLE_EN = 'For example: "Five of us from Rampur, fifteen days of work, from tomorrow."';

function newSession() {
  return {
    stage: 'open',
    intent: null,
    panchayat: null,
    groupSize: null,
    people: [],          // [{name_en, candidates:[worker], chosen: worker|null}]
    unregistered: [],
    days: null,
    startFrom: null,
    misses: 0,
    transcript: [],
    statusDemandId: null,
    asked: null,
    needs: null,         // { childrenUnder5, nearOnly, lightWork } once asked
    peakChecked: false,
    minDaysChecked: false,
    suggestion: null,    // a value we proposed and are waiting for haan/nahi on
  };
}

// ---------- status of an existing request (shared with dashboard) ----------
function statusOf(demand, today = store.now()) {
  const t = nlu.startOfDay(today);
  const deadline = new Date(demand.deadline);
  const msDay = 86400000;
  if (demand.allocation) return { state: 'allocated', daysLeft: 0, overdueDays: 0, allowance: 0 };
  const diff = Math.round((deadline - t) / msDay);
  if (diff >= 0) return { state: 'waiting', daysLeft: diff, overdueDays: 0, allowance: 0 };
  // Allowance accrues only for the days of work that were asked for.
  const overdueDays = Math.min(-diff, demand.days);
  return { state: 'overdue', daysLeft: 0, overdueDays, allowance: allowanceFor(overdueDays, demand.workers.length) };
}

// Statutory minimum: 1/4 of the wage rate for the first 30 days, 1/2 after (s. 11(2)).
// States may notify more; this is the floor, used as an estimate.
function allowanceFor(days, people) {
  const first = Math.min(days, 30);
  const rest = Math.max(0, days - 30);
  return Math.round(people * (first * WAGE_RATE / 4 + rest * WAGE_RATE / 2));
}

function claimLetter(demand, st) {
  const p = reg.getPanchayat(demand.panchayat);
  const names = reg.workersByIds(demand.workers).map((w) => `${w.name_hi} (${w.relation} ${w.relative_hi}, जॉब कार्ड ${w.jobcard})`);
  return [
    `सेवा में, कार्यक्रम अधिकारी, प्रखंड ${p.block}, जिला ${p.district}, ${p.state}`,
    `विषय: वीबी-जी राम जी अधिनियम, 2025 की धारा 11 के अंतर्गत बेरोज़गारी भत्ते की शिकायत एवं दावा — रसीद संख्या ${demand.receipt}`,
    `महोदय, हमने ${dHi(demand.appliedOn)} को ग्राम पंचायत ${p.name_hi} में ${demand.days} दिन लगातार काम के लिए मौखिक आवेदन दिया था (काम ${dHi(demand.startFrom)} से)। ` +
      `धारा 11(1) के अनुसार ${dHi(demand.deadline)} तक काम मिलना था, लेकिन आज तक काम नहीं मिला। ${st.overdueDays} दिन की देरी हो चुकी है।`,
    `आवेदक: ${names.join('; ')}`,
    `धारा 11(2) के अनुसार भत्ता पहले 30 दिन मज़दूरी दर के कम से कम एक-चौथाई और उसके बाद कम से कम आधे की दर से देय है। अनुमानित न्यूनतम राशि: ₹${st.allowance}।`,
    `अनुरोध है कि भत्ता स्वीकृत किया जाए, काम जल्द आवंटित किया जाए, और अनुसूची I पैरा 28 के अनुसार इस शिकायत की दिनांकित पावती दी जाए।`,
    `यह शिकायत काम चाहिए हेल्पलाइन पर आवेदकों के बोले गए और पढ़कर पुष्टि किए गए बयान से तैयार की गई है।`,
  ].join('\n');
}

// ---------- slot filling ----------
function absorb(s, text) {
  if (!s.panchayat) {
    const p = reg.findPanchayat(text);
    if (p) s.panchayat = p.code;
  }
  const g = nlu.parseGroupSize(text);
  if (g) s.groupSize = g;
  const days = nlu.parseDays(text);
  if (days) s.days = days;
  const start = nlu.parseStartDate(text, store.now());
  if (start && start.toISOString() !== s.startFrom) {
    s.startFrom = start.toISOString();
    s.peakChecked = false;
  }
  if (s.panchayat) {
    // Names may have been said before the panchayat was known, so scan the whole call.
    for (const f of reg.namesInText(s.transcript.join(' ') + ' ' + text, s.panchayat)) {
      if (s.people.some((p) => p.name_en === f.name_en)) continue;
      s.people.push({ name_en: f.name_en, candidates: f.matches, chosen: f.matches.length === 1 ? f.matches[0] : null });
    }
  }
}

function nextQuestion(s) {
  if (!s.panchayat) {
    s.asked = 'panchayat';
    return reply('आप किस ग्राम पंचायत से बोल रहे हैं? जैसे रामपुर या सिमरी।', 'Which gram panchayat are you calling from? For example Rampur or Simri.');
  }
  if (s.people.length === 0) {
    s.asked = 'names';
    if (s.groupSize && s.groupSize > 1) {
      return reply(`ठीक है, ${s.groupSize} लोग। अब सबके नाम एक एक करके बोलिए।`, `OK, ${s.groupSize} people. Now say everyone's names one by one.`);
    }
    return reply('जिन्हें काम चाहिए, उनका नाम बोलिए। अगर कई लोग हैं तो सबके नाम बोलिए।', 'Say the name of the person who needs work. If there are several, say all the names.');
  }
  const unclear = s.people.find((p) => !p.chosen);
  if (unclear) {
    s.asked = 'disambiguate';
    const rels = unclear.candidates.map((c) => c.relative_hi).join(' या ');
    const relsEn = unclear.candidates.map((c) => c.relative_en).join(' or ');
    return reply(`पंचायत में दो ${unclear.candidates[0].name_hi} हैं। ${unclear.candidates[0].relation === 'पति' ? 'पति' : 'पिता'} का नाम बताइए: ${rels}?`,
      `There are two people named ${unclear.name_en} in this panchayat. Father's or husband's name: ${relsEn}?`, { focus: unclear.name_en });
  }
  if (s.groupSize && s.people.length < s.groupSize && s.asked !== 'more-names-done') {
    s.asked = 'more-names';
    const left = s.groupSize - s.people.length;
    return reply(`${s.people.length} नाम मिल गए। बाकी ${left} लोगों के नाम बोलिए, या बोलिए बस इतने ही।`,
      `${s.people.length} names found. Say the other ${left} names, or say "that's all".`);
  }
  if (!s.days) {
    s.asked = 'days';
    return reply('कितने दिन का काम चाहिए? कम से कम छह दिन।', 'How many days of work do you need? At least six.');
  }
  if (s.days < 6) {
    s.asked = 'days-min';
    return reply(`नियम के अनुसार एक बार में कम से कम छह दिन लगातार काम माँगना होता है। आपने ${s.days} दिन बोला। क्या छह दिन लिख दूँ? हाँ या नहीं में जवाब दीजिए।`,
      `The rules require at least six days of continuous work per request. You said ${s.days}. Shall I make it six days? Say yes or no.`);
  }
  if (!s.startFrom) {
    s.asked = 'start';
    return reply('कब से काम चाहिए? जैसे आज से, कल से, या सोमवार से।', 'From when? For example today, tomorrow, or Monday.');
  }
  if (!s.peakChecked) {
    const w = reg.peakWindowFor(s.panchayat, new Date(s.startFrom));
    if (w) {
      const next = nlu.addDays(w.toDate, 1);
      s.asked = 'peak';
      s.suggestion = next.toISOString();
      return reply(
        `${dHi(s.startFrom)} ${w.label_hi} के मौसम में आता है। राज्य ने इस पंचायत में ${dHi(w.fromDate)} से ${dHi(w.toDate)} तक योजना का काम बंद रखा है। क्या ${dHi(next)} से काम माँग लें? हाँ या नहीं में जवाब दीजिए।`,
        `${dEn(s.startFrom)} falls in the ${w.label_en} season. The State has paused scheme work here from ${dEn(w.fromDate)} to ${dEn(w.toDate)}. Shall I ask for work from ${dEn(next)} instead? Say yes or no.`
      );
    }
    s.peakChecked = true;
  }
  if (!s.needs) {
    s.asked = 'needs';
    return reply('पंचायत को कुछ बताना है? जैसे साथ में पाँच साल से छोटे बच्चे आएँगे, पाँच किलोमीटर से दूर नहीं जा सकते, या हल्का काम चाहिए। नहीं तो कहिए, कुछ नहीं।',
      'Anything the panchayat should know? For example: young children under five will come along, you can\'t travel beyond 5 km, or you need lighter work. Otherwise say "nothing".');
  }
  s.asked = 'confirm';
  s.stage = 'confirm';
  return readBack(s);
}

// What the caller says about worksite needs. Returns null if we heard nothing usable.
function parseNeeds(text) {
  const t = nlu.normalise(text);
  const needs = { childrenUnder5: 0, nearOnly: false, lightWork: false };
  let heard = false;
  if (/(बच्चे|बच्चा|बच्ची|बच्चों|bachche|bachcha|bacche|bache|children|kids|child)/.test(t)) {
    needs.childrenUnder5 = nlu.parseNumber(t) || 1;
    heard = true;
  }
  if (/(पास में|पास का|दूर नहीं|ज़्यादा दूर|ज्यादा दूर|पाँच किलोमीटर|5 किलोमीटर|paas|door nahi|dur nahi|nearby|near|5 km|far)/.test(t)) {
    needs.nearOnly = true;
    heard = true;
  }
  if (/(हल्का|बुज़ुर्ग|बुजुर्ग|बूढ़े|विकलांग|दिव्यांग|बीमार|halka|budhe|buzurg|viklang|divyang|light work|elderly|disab|old)/.test(t)) {
    needs.lightWork = true;
    heard = true;
  }
  if (heard) return needs;
  if (nlu.isNo(text) || /(कुछ नहीं|कोई नहीं|kuch nahi|koi nahi|nothing|none)/.test(t)) return needs;
  return null;
}

function needsText(n) {
  const hi = [];
  const en = [];
  if (n.childrenUnder5) { hi.push(`${n.childrenUnder5} छोटे बच्चे साथ आएँगे`); en.push(`${n.childrenUnder5} child(ren) under five coming along`); }
  if (n.nearOnly) { hi.push('पाँच किलोमीटर के अंदर काम चाहिए'); en.push('needs work within 5 km'); }
  if (n.lightWork) { hi.push('हल्का काम चाहिए'); en.push('needs lighter work'); }
  return { hi: hi.join(', '), en: en.join(', ') };
}

// First notified peak-season day inside the requested work period, if any.
function overlapsPeak(s) {
  const start = new Date(s.startFrom);
  for (let i = 0; i < Math.min(s.days, 125); i++) {
    const d = nlu.addDays(start, i);
    const w = reg.peakWindowFor(s.panchayat, d);
    if (w) return { day: d, window: w };
  }
  return null;
}

function readBack(s) {
  const p = reg.getPanchayat(s.panchayat);
  const names = s.people.map((x) => x.chosen.name_hi);
  const namesEn = s.people.map((x) => x.chosen.name_en);
  const who = names.length === 1 ? 'एक व्यक्ति' : `${names.length} लोग`;
  let hi = `मैं पढ़कर सुनाती हूँ। ग्राम पंचायत ${p.name_hi}। ${who}: ${names.join(', ')}। ${s.days} दिन का काम, ${dHi(s.startFrom)} से।`;
  let en = `Reading back: Gram panchayat ${p.name_en}. ${namesEn.length} ${namesEn.length === 1 ? 'person' : 'people'}: ${namesEn.join(', ')}. ${s.days} days of work from ${dEn(s.startFrom)}.`;
  const nt = needsText(s.needs);
  if (nt.hi) { hi += ` ज़रूरत: ${nt.hi}।`; en += ` Needs: ${nt.en}.`; }
  const ov = overlapsPeak(s);
  if (ov) {
    hi += ` ध्यान दें: ${dHi(ov.day)} से ${ov.window.label_hi} के कारण काम रुक जाएगा।`;
    en += ` Note: work will pause from ${dEn(ov.day)} for ${ov.window.label_en}.`;
  }
  if (s.unregistered.length) {
    hi += ` ${s.unregistered.length} नाम जॉब कार्ड सूची में नहीं मिले, उन्हें अलग से नोट किया है।`;
    en += ` ${s.unregistered.length} name(s) were not on the job-card list; noted separately.`;
  }
  return reply(hi + ' क्या यह सही है? हाँ या नहीं में जवाब दीजिए।', en + ' Is this correct? Say yes or no.');
}

function finalise(s) {
  const demand = store.createDemand({
    panchayat: s.panchayat,
    workers: s.people.map((x) => x.chosen.id),
    unregistered: s.unregistered,
    days: s.days,
    startFrom: new Date(s.startFrom),
    transcript: s.transcript,
    needs: s.needs,
  });
  s.stage = 'done';
  const pending = s.people.map((x) => x.chosen).filter((w) => !w.ekyc);
  let hi = `आपका मौखिक आवेदन दर्ज हो गया। रसीद संख्या है ${spellDigits(demand.receipt)}। आवेदन की तारीख ${dHi(demand.appliedOn)}। ` +
    `कानून के अनुसार ${dHi(demand.deadline)} तक काम मिलना चाहिए। अगर नहीं मिला, तो आपको बेरोज़गारी भत्ते का हक़ है।`;
  let en = `Your oral application is registered. Receipt number ${demand.receipt}, dated ${dEn(demand.appliedOn)}. By law, work must be given by ${dEn(demand.deadline)}. ` +
    'If not, you are entitled to an unemployment allowance.';
  if (pending.length) {
    hi += ` एक ज़रूरी बात: ${pending.map((w) => w.name_hi).join(', ')} का ई-केवाईसी बाकी है। इसके बिना काम और मज़दूरी रुक सकती है। पंचायत भवन या नज़दीकी जन सेवा केंद्र पर जल्दी करवा लें।`;
    en += ` Important: e-KYC is pending for ${pending.map((w) => w.name_en).join(', ')}. Without it, work and wages can be held up. Get it done at the panchayat office or nearest CSC soon.`;
  }
  hi += ' रसीद का एसएमएस भेज दिया है। इसी नंबर पर फ़ोन करके अर्ज़ी के बारे में पूछ सकते हैं।';
  en += ' An SMS receipt has been sent. Call this number any time to check on it.';
  return reply(hi, en, { done: true, receipt: demand.receipt, demand });
}

const FIX_WORDS = {
  panchayat: ['पंचायत', 'गांव', 'गाँव', 'panchayat', 'gaon', 'village'],
  names: ['नाम', 'naam', 'name', 'names'],
  days: ['दिन', 'din', 'days'],
  start: ['तारीख', 'कब', 'tarikh', 'date', 'kab', 'start'],
  needs: ['ज़रूरत', 'जरूरत', 'बच्चे', 'zaroorat', 'jarurat', 'bachche', 'needs', 'children'],
};

function handleFix(s, text) {
  for (const [slot, words] of Object.entries(FIX_WORDS)) {
    if (nlu.hasAny(text, words)) {
      if (slot === 'panchayat') { s.panchayat = null; s.people = []; }
      if (slot === 'names') { s.people = []; s.unregistered = []; }
      if (slot === 'days') s.days = null;
      if (slot === 'start') { s.startFrom = null; s.peakChecked = false; }
      if (slot === 'needs') s.needs = null;
      s.stage = 'collect';
      absorb(s, text);
      return nextQuestion(s);
    }
  }
  s.stage = 'fix';
  return reply('क्या गलत है? नाम, पंचायत, दिन, तारीख, या ज़रूरत?', 'What is wrong? The names, panchayat, days, date, or needs?');
}

// ---------- status flow ----------
function statusReply(s, demand) {
  s.statusDemandId = demand.id;
  const st = statusOf(demand);
  const p = reg.getPanchayat(demand.panchayat);
  if (st.state === 'allocated') {
    s.stage = 'done';
    return reply(`रसीद ${spellDigits(demand.receipt)}: आपको काम मिल गया है। जगह: ${demand.allocation.site}, ${dHi(demand.allocation.from)} से।`,
      `Receipt ${demand.receipt}: work has been allocated at ${demand.allocation.site} from ${dEn(demand.allocation.from)}.`, { demand, status: st });
  }
  if (st.state === 'waiting') {
    s.stage = 'done';
    return reply(`रसीद ${spellDigits(demand.receipt)}, पंचायत ${p.name_hi}: अभी काम आवंटित नहीं हुआ। ${st.daysLeft} दिन बाकी हैं, ${dHi(demand.deadline)} तक काम मिलना चाहिए।`,
      `Receipt ${demand.receipt}, ${p.name_en}: work not allocated yet. ${st.daysLeft} days left; work is due by ${dEn(demand.deadline)}.`, { demand, status: st });
  }
  s.stage = 'claim-offer';
  return reply(
    `रसीद ${spellDigits(demand.receipt)}: ${dHi(demand.deadline)} तक काम मिलना था, लेकिन नहीं मिला। ${st.overdueDays} दिन की देरी है। ` +
      `आपको बेरोज़गारी भत्ते का हक़ है। कानून के अनुसार कम से कम लगभग ${st.allowance} रुपये बनते हैं। क्या मैं प्रखंड के कार्यक्रम अधिकारी के लिए शिकायत और दावा तैयार करूँ? हाँ या नहीं में जवाब दीजिए।`,
    `Receipt ${demand.receipt}: work was due by ${dEn(demand.deadline)} but has not come. ${st.overdueDays} days late. ` +
      `You are entitled to an unemployment allowance: by law at least about ₹${st.allowance}. Shall I prepare a complaint and claim for the block Programme Officer? Say yes or no.`,
    { demand, status: st }
  );
}

function handleStatusLookup(s, text) {
  const r = nlu.parseReceiptNumber(text);
  if (r) {
    const d = store.findByReceipt(r);
    if (d) return statusReply(s, d);
  }
  const p = reg.findPanchayat(text) || (s.panchayat && reg.getPanchayat(s.panchayat));
  if (p) s.panchayat = p.code;
  const names = reg.namesInText(text, s.panchayat);
  if (names.length && names[0].matches.length) {
    for (const w of names[0].matches) {
      const d = store.findLatestForWorker(w.id);
      if (d) return statusReply(s, d);
    }
  }
  s.misses++;
  if (s.misses >= 3) {
    s.stage = 'done';
    return reply('माफ़ कीजिए, अर्ज़ी नहीं मिली। पंचायत रोज़गार सेवक से बात करवा रही हूँ।', 'Sorry, I could not find the request. Connecting you to the panchayat employment assistant.', { handoff: true });
  }
  return reply('रसीद संख्या बोलिए, या अपना नाम और पंचायत बोलिए।', 'Say the receipt number, or your name and panchayat.');
}

// ---------- main entry ----------
function handle(s, rawText) {
  const text = String(rawText || '').slice(0, 500);
  if (!nlu.normalise(text)) {
    return reply('आवाज़ साफ़ नहीं आई, कृपया फिर से बोलिए।', "I couldn't hear that clearly. Please say it again.", { retry: true });
  }
  s.transcript.push(text);

  if (s.stage === 'done') {
    return reply('धन्यवाद। कोई और मदद चाहिए तो फिर से फ़ोन कीजिए।', 'Thank you. Call again if you need anything else.', { done: true });
  }

  if (s.stage === 'open') {
    const intent = nlu.detectIntent(text);
    if (intent === 'status') {
      s.stage = 'status';
      const r = handleStatusLookup(s, text);
      return r;
    }
    if (intent === 'help') return reply(EXAMPLE, EXAMPLE_EN);
    s.stage = 'collect';
    if (intent === 'demand') s.saidDemand = true;
  }

  if (s.stage === 'status') return handleStatusLookup(s, text);

  if (s.stage === 'claim-offer') {
    const d = store.list().find((x) => x.id === s.statusDemandId);
    if (nlu.isYes(text) && d) {
      const st = statusOf(d);
      const letter = claimLetter(d, st);
      store.attachClaim(d.id, { letter, at: store.now().toISOString(), allowance: st.allowance, overdueDays: st.overdueDays });
      s.stage = 'done';
      return reply('शिकायत और दावा तैयार है और प्रखंड कार्यालय को भेज दिया गया है। नियम के अनुसार इसकी जाँच सात कामकाजी दिनों में और निपटारा पंद्रह दिनों में होना चाहिए। कॉपी एसएमएस पर भेजी है।',
        'The complaint and claim are ready and have been sent to the block office. By the rules, it must be enquired into within seven working days and resolved within fifteen days. A copy was sent by SMS.', { done: true, claim: letter });
    }
    s.stage = 'done';
    return reply('ठीक है। जब चाहें, फिर से फ़ोन करके दावा बनवा सकते हैं।', 'OK. Call again any time to prepare the claim.', { done: true });
  }

  if (s.stage === 'confirm') {
    if (nlu.isYes(text)) return finalise(s);
    if (nlu.isNo(text)) return handleFix(s, text);
    return reply('क्या ऊपर पढ़ी गई जानकारी सही है? हाँ या नहीं में जवाब दीजिए।', 'Please say yes or no. Is the information I read out correct?');
  }

  if (s.stage === 'fix') return handleFix(s, text);

  // collecting details: first the yes/no sub-questions we may have asked
  if (s.asked === 'days-min') {
    const n = nlu.parseNumber(text);
    if (n && n >= 6) s.days = n;
    else if (nlu.isYes(text)) s.days = 6;
    else s.days = null;
    return nextQuestion(s);
  }
  if (s.asked === 'peak') {
    const newStart = nlu.parseStartDate(text, store.now());
    if (newStart) { s.startFrom = newStart.toISOString(); s.peakChecked = false; }
    else if (nlu.isYes(text)) { s.startFrom = s.suggestion; s.peakChecked = true; }
    else { s.startFrom = null; s.peakChecked = false; }
    s.suggestion = null;
    return nextQuestion(s);
  }
  if (s.asked === 'needs') {
    const n = parseNeeds(text);
    if (n) { s.needs = n; s.misses = 0; return nextQuestion(s); }
    s.misses++;
    if (s.misses >= 2) { s.needs = { childrenUnder5: 0, nearOnly: false, lightWork: false }; s.misses = 0; return nextQuestion(s); }
    return reply('माफ़ कीजिए, समझ नहीं आया। छोटे बच्चे, पास में काम, या हल्का काम? नहीं तो कहिए, कुछ नहीं।',
      'Sorry, I did not get that. Young children, work nearby, or lighter work? Otherwise say "nothing".');
  }

  const before = JSON.stringify([s.panchayat, s.people.length, s.days, s.startFrom, s.groupSize]);

  if (s.asked === 'disambiguate') {
    const unclear = s.people.find((p) => !p.chosen);
    if (unclear) {
      const t = nlu.normalise(text);
      const pick = unclear.candidates.find((c) => reg.key(t).includes(reg.key(c.relative_hi)) || reg.key(t).includes(reg.key(c.relative_en)));
      if (pick) unclear.chosen = pick;
    }
  }

  if (s.asked === 'more-names' && nlu.hasAny(text, ['बस', 'इतने ही', 'इतना ही', 'और नहीं', 'bas', 'itne hi', 'bus', "that's all", 'thats all', 'no more', 'done'])) {
    s.groupSize = s.people.length;
    s.asked = 'more-names-done';
  }

  if (s.asked === 'days' && !nlu.parseDays(text)) {
    const n = nlu.parseNumber(text);
    if (n) s.days = n;
  }

  absorb(s, text);

  if (s.asked === 'names' || s.asked === 'more-names') {
    const stop = ['हम', 'हमारे', 'लोग', 'लोगों', 'नाम', 'और', 'है', 'हैं', 'बस', 'के', 'का', 'की', 'साथ', 'मेरे',
      'चाहिए', 'काम', 'दिन', 'लिखो', 'लिख', 'डालो', 'भी', 'सब', 'सबका', 'मैं', 'मेरा', 'हूँ', 'हूं', 'जी', 'से', 'तक', 'वाले', 'वाली',
      'hum', 'log', 'naam', 'aur', 'hai', 'hain', 'bas', 'ke', 'ka', 'ki', 'saath', 'mere', 'and', 'the', 'names', 'are',
      'kaam', 'chahiye', 'din', 'likho', 'bhi', 'sab', 'main', 'mera', 'hoon', 'wale', 'wali', 'from', 'work', 'need',
      'my', 'name', 'is', 'am', 'me', 'our', 'us', 'we', 'of', 'for', 'this', 'also', 'please', 'only', 'with', 'her', 'his',
      'मेरी', 'हमारा', 'हमारे', 'यह', 'ये', 'भी', 'सिर्फ', 'केवल', 'साथ', 'उनका', 'उसका'];
    const before2 = s.unregistered.length;
    for (const u of reg.unknownNames(text, stop)) {
      if (!s.unregistered.includes(u) && !reg.findPanchayat(u) && nlu.parseNumber(u) === null) s.unregistered.push(u);
    }
    if (s.people.length === 0 && s.unregistered.length > before2) {
      return reply(`${s.unregistered.slice(before2).join(', ')} — यह नाम इस पंचायत की जॉब कार्ड सूची में नहीं मिला। नाम फिर से बोलिए, या जिनका जॉब कार्ड है उनका नाम बोलिए।`,
        'That name is not on this panchayat\'s job-card list. Say it again, or say the name of someone who has a job card.');
    }
  }

  const after = JSON.stringify([s.panchayat, s.people.length, s.days, s.startFrom, s.groupSize]);
  const firstDemand = s.saidDemand && s.transcript.length === 1;
  const progressed = firstDemand || before !== after || (s.asked === 'disambiguate' && !s.people.some((p) => !p.chosen)) || s.asked === 'more-names-done';
  if (!progressed) {
    s.misses++;
    if (s.misses >= 2) {
      s.misses = 0;
      const q = nextQuestion(s);
      return reply('माफ़ कीजिए, समझ नहीं आया। ' + EXAMPLE + ' ' + q.say, "Sorry, I didn't understand. " + EXAMPLE_EN + ' ' + q.subtitle);
    }
    const q = nextQuestion(s);
    return reply('माफ़ कीजिए, फिर से बोलिए। ' + q.say, 'Sorry, please say that again. ' + q.subtitle);
  }
  s.misses = 0;
  return nextQuestion(s);
}

module.exports = { newSession, handle, GREETING, statusOf, claimLetter, allowanceFor, parseNeeds, WAGE_RATE };
