'use strict';
// Panchayat side: what the gram rozgar sahayak sees after workers call.

const $ = (id) => document.getElementById(id);
let editing = false;

function badge(st) {
  if (st.state === 'allocated') return '<span class="badge allocated">Work allocated</span>';
  if (st.state === 'overdue') return `<span class="badge overdue">${st.overdueDays} days overdue · allowance ≥ ₹${st.allowance}</span>`;
  const cls = st.daysLeft <= 3 ? 'soon' : 'waiting';
  return `<span class="badge ${cls}">${st.daysLeft} days left</span>`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function card(d) {
  const st = d.status;
  const cls = st.state === 'waiting' && st.daysLeft <= 3 ? 'waiting soon' : st.state;
  const people = d.people.map((p) => `<li>${esc(p.name)} · ${esc(p.relative)} · <code>${esc(p.jobcard)}</code>${p.ekyc ? '' : ' <span class="badge soon">e-KYC pending</span>'}</li>`).join('');
  const needs = d.needsList && d.needsList.length ? `<p><b>Worksite needs:</b></p><ul>${d.needsList.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
  const unreg = d.unregistered.length ? `<p class="muted">Not on job-card list (needs registration): ${d.unregistered.map(esc).join(', ')}</p>` : '';
  const alloc = d.allocation ? `<p><b>Allocated:</b> ${esc(d.allocation.site)} from ${d.dates.allocatedFrom}</p>` : '';
  const claim = d.claim ? `<details open><summary><b>Allowance claim filed</b> (${d.dates.claimAt}, ≈ ₹${d.claim.allowance})</summary><pre>${esc(d.claim.letter)}</pre></details>` : '';
  const said = d.transcript.length ? `<details><summary>What the caller said</summary><pre>${d.transcript.map(esc).join('\n')}</pre></details>` : '';
  const actions = d.allocation ? '' :
    `<input placeholder="Work site, e.g. Pond desilting, ward 3" data-site="${d.id}"><button class="btn" data-alloc="${d.id}">Allocate work</button>`;
  return `<div class="req ${cls}">
    <div>
      <div>${badge(st)} &nbsp; <b>Receipt ${esc(d.receipt)}</b> · ${esc(d.panchayatName)} · ${d.people.length} worker(s) · ${d.days} days from ${d.dates.start}</div>
      <div class="muted">Oral application, ${d.dates.applied}, by ${esc(d.channel)} · work due by <b>${d.dates.deadline}</b> (s. 11(1))</div>
      <ul>${people}</ul>${needs}${unreg}${alloc}${claim}${said}
    </div>
    <div class="actions">${actions}</div>
  </div>`;
}

function stats(ds) {
  const by = (s) => ds.filter((d) => d.status.state === s).length;
  const workers = ds.reduce((n, d) => n + d.people.length, 0);
  const owed = ds.reduce((n, d) => n + (d.status.allowance || 0), 0);
  const open = ds.filter((d) => d.status.state !== 'allocated');
  const kyc = open.reduce((n, d) => n + d.people.filter((p) => !p.ekyc).length, 0);
  const kids = open.reduce((n, d) => n + ((d.needs && d.needs.childrenUnder5) || 0), 0);
  const kidsNote = kids >= 5 ? 'assign a childminder (Sch. II 4(3))' : 'childminder needed at 5+';
  $('stats').innerHTML = [
    ['Open requests', open.length, `${workers} workers asked in total`],
    ['Overdue', by('overdue'), 'past the 15-day deadline'],
    ['Allowance owed (min.)', '₹' + owed, 'statutory floor, s. 11(2)'],
    ['e-KYC pending', kyc, 'workers at risk of being turned away'],
    ['Children under 5 expected', kids, kidsNote],
  ].map(([k, v, sub]) => `<div class="stat"><span class="muted">${k}</span><b>${v}</b><small class="muted">${sub}</small></div>`).join('');
}

async function refresh() {
  if (editing) return;
  const r = await fetch('/api/demands');
  const j = await r.json();
  $('today').textContent = j.todayText + (j.clockOffsetDays ? ` (demo: +${j.clockOffsetDays} days)` : '');
  $('clock').value = j.clockOffsetDays;
  $('clockVal').textContent = j.clockOffsetDays;
  stats(j.demands);
  $('list').innerHTML = j.demands.length ? j.demands.map(card).join('') : '<p class="muted">No requests yet. Make a call from the Worker\'s call page.</p>';
}

$('list').addEventListener('focusin', (e) => { if (e.target.tagName === 'INPUT') editing = true; });
$('list').addEventListener('focusout', () => { editing = false; });
$('list').addEventListener('click', async (e) => {
  const id = e.target.dataset.alloc;
  if (!id) return;
  const input = document.querySelector(`[data-site="${id}"]`);
  editing = false;
  await fetch(`/api/demands/${id}/allocate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: input.value || 'Village work site' }) });
  refresh();
});
$('clock').addEventListener('input', (e) => { $('clockVal').textContent = e.target.value; });
$('clock').addEventListener('change', async (e) => {
  await fetch('/api/clock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offsetDays: Number(e.target.value) }) });
  refresh();
});
$('resetBtn').onclick = async () => { await fetch('/api/reset', { method: 'POST' }); refresh(); };

refresh();
setInterval(refresh, 3000);
