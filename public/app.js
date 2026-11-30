'use strict';
// Caller side: a phone call in the browser. Speech in via the Web Speech API
// (no key needed), speech out via speechSynthesis or Sarvam (if a key is set).

const $ = (id) => document.getElementById(id);
const els = {
  callBtn: $('callBtn'), dial: $('dialPad'), convo: $('convo'), controls: $('controls'), mic: $('micBtn'),
  heard: $('heard'), typeForm: $('typeForm'), typeIn: $('typeIn'), hang: $('hangBtn'), handsFree: $('handsFree'),
  state: $('callState'), timer: $('timer'), lang: $('lang'), chips: $('chips'),
  receiptCard: $('receiptCard'), receiptText: $('receiptText'), claimCard: $('claimCard'), claimText: $('claimText'), voiceNote: $('voiceNote'),
};

let callId = null;
let config = { sarvamVoice: false };
let recog = null;
let listening = false;
let speaking = false;
let ended = false;
let timerHandle = null;

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

fetch('/api/config').then((r) => r.json()).then((c) => {
  config = c;
  els.voiceNote.textContent = 'Voice: ' + c.voiceNote + (SR ? ' · Speech recognition: browser (no key needed)' : ' · This browser has no speech recognition: use Chrome or Edge, or type.');
}).catch(() => {});

function bubble(who, text, sub) {
  const div = document.createElement('div');
  div.className = 'msg ' + who;
  div.innerHTML = '<p></p>' + (sub ? '<small></small>' : '');
  div.querySelector('p').textContent = text;
  if (sub) div.querySelector('small').textContent = sub;
  els.convo.appendChild(div);
  els.convo.scrollTop = els.convo.scrollHeight;
}

function setState(t) { els.state.textContent = t; }

function startTimer() {
  const t0 = Date.now();
  timerHandle = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    els.timer.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }, 1000);
}

function pickHindiVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => v.lang === 'hi-IN') || voices.find((v) => v.lang.startsWith('hi')) || null;
}

async function speak(text) {
  speaking = true;
  setState('Speaking…');
  try {
    if (config.sarvamVoice) {
      const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      if (r.ok) {
        const { audio } = await r.json();
        if (audio) {
          await new Promise((resolve) => { const a = new Audio('data:audio/wav;base64,' + audio); a.onended = resolve; a.onerror = resolve; a.play().catch(resolve); });
          return;
        }
      }
    }
    if ('speechSynthesis' in window) {
      // Speak sentence by sentence: Chrome's voices can stop silently on long
      // utterances (about 15 s), which would leave the call waiting.
      const parts = text.split(/(?<=[।?.!])\s+/).filter((x) => x.trim());
      speechSynthesis.cancel();
      const v = pickHindiVoice();
      for (const part of parts) {
        if (ended) break;
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(part);
          u.lang = 'hi-IN';
          if (v) u.voice = v;
          u.rate = 0.95;
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          u.onend = finish;
          u.onerror = finish;
          speechSynthesis.speak(u);
          setTimeout(finish, Math.min(12000, 900 + part.length * 110)); // safety net
        });
      }
    }
  } finally {
    speaking = false;
    setState(ended ? 'Call ended' : 'Your turn: speak');
  }
}

async function handleReply(r) {
  bubble('bot', r.say, r.subtitle);
  if (r.done && r.receipt && r.demand) showReceipt(r.demand);
  if (r.claim) { els.claimText.textContent = r.claim; els.claimCard.hidden = false; }
  await speak(r.say);
  if (r.done) { endCall(true); return; }
  if (els.handsFree.checked && SR && !ended) listen();
}

function showReceipt(d) {
  const names = d.people.map((p) => p.name).join(', ');
  els.receiptText.textContent =
    `KAAM CHAHIYE · Receipt ${d.receipt}\nPanchayat: ${d.panchayatName}\nWorkers: ${names}\nDays: ${d.days}, from ${d.dates.start}\n` +
    `Oral application: ${d.dates.applied}\nWork due by: ${d.dates.deadline}\n` +
    (d.people.some((p) => !p.ekyc) ? `e-KYC pending: ${d.people.filter((p) => !p.ekyc).map((p) => p.name).join(', ')}. Complete it at the panchayat or a CSC.\n` : '') +
    'If no work by then, you are owed an unemployment allowance. Call 1800-KAAM-DO.';
  els.receiptCard.hidden = false;
}

async function sendText(text) {
  if (!callId || ended || !text.trim()) return;
  if (listening && recog) { try { recog.abort(); } catch (_) {} listening = false; els.mic.classList.remove('on'); }
  bubble('me', text);
  els.heard.textContent = '';
  setState('Thinking…');
  try {
    const r = await fetch(`/api/call/${callId}/say`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    const j = await r.json();
    if (!r.ok) { bubble('bot', j.error || 'Something went wrong'); return; }
    await handleReply(j);
  } catch (e) {
    bubble('bot', 'नेटवर्क की समस्या है, फिर से बोलिए।', 'Network problem, please try again.');
  }
}

function listen() {
  if (!SR || listening || speaking || ended) return;
  recog = new SR();
  recog.lang = els.lang.value;
  recog.interimResults = true;
  recog.maxAlternatives = 1;
  let finalText = '';
  recog.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    els.heard.textContent = finalText || interim;
  };
  recog.onerror = (e) => {
    if (e.error === 'not-allowed') bubble('bot', 'माइक की अनुमति नहीं मिली। नीचे लिखकर भेज सकते हैं।', 'Microphone permission denied. You can type below instead.');
  };
  recog.onend = () => {
    listening = false;
    els.mic.classList.remove('on');
    if (finalText.trim()) sendText(finalText.trim());
    else if (!ended && !speaking) setState('Tap the mic to speak');
  };
  listening = true;
  els.mic.classList.add('on');
  setState('Listening…');
  try { recog.start(); } catch (_) { listening = false; els.mic.classList.remove('on'); }
}

async function startCall() {
  ended = false;
  els.convo.innerHTML = '';
  els.receiptCard.hidden = true;
  els.claimCard.hidden = true;
  els.dial.classList.add('hidden');
  els.convo.classList.remove('hidden');
  els.controls.classList.remove('hidden');
  setState('Connecting…');
  startTimer();
  // Unlock audio on the user's tap (needed on mobile browsers).
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  const r = await fetch('/api/call/start', { method: 'POST' });
  const j = await r.json();
  callId = j.callId;
  await handleReply(j);
}

function endCall(auto) {
  ended = true;
  if (recog) try { recog.abort(); } catch (_) {}
  if ('speechSynthesis' in window && !auto) speechSynthesis.cancel();
  clearInterval(timerHandle);
  setState('Call ended');
  els.controls.classList.add('hidden');
  const again = document.createElement('button');
  again.className = 'call again';
  again.textContent = '📞 Call again';
  again.onclick = () => { again.remove(); startCall(); };
  els.convo.appendChild(again);
  els.convo.scrollTop = els.convo.scrollHeight;
}

els.callBtn.onclick = startCall;
els.mic.onclick = () => (listening ? recog && recog.stop() : listen());
els.hang.onclick = () => endCall(false);
els.typeForm.onsubmit = (e) => { e.preventDefault(); const t = els.typeIn.value; els.typeIn.value = ''; sendText(t); };
document.querySelectorAll('.chips').forEach((box) => box.addEventListener('click', async (e) => {
  if (e.target.tagName !== 'BUTTON') return;
  if (!callId || ended) await startCall();
  sendText(e.target.textContent);
}));
if (!SR) els.mic.title = 'Speech recognition is not available in this browser. Use Chrome or Edge, or type.';
