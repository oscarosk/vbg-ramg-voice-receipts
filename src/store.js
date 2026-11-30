'use strict';
// Tiny JSON-file store. Good enough for a single-panchayat prototype; swap for
// Postgres when this runs for a whole block.

const fs = require('fs');
const path = require('path');
const { addDays, startOfDay } = require('./nlu');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let db = null;
let clockOffsetDays = 0; // demo "time travel" so reviewers can see day 16 without waiting
let clockSetAt = 0;
// On a shared live demo, one reviewer's time jump must not confuse the next,
// so the demo clock snaps back to today after two minutes.
const CLOCK_RESET_MS = 2 * 60 * 1000;

function expireClock() {
  if (clockOffsetDays && Date.now() - clockSetAt > CLOCK_RESET_MS) clockOffsetDays = 0;
}

function now() {
  expireClock();
  return addDays(new Date(), clockOffsetDays);
}

function setClockOffset(days) {
  clockOffsetDays = Math.max(0, Math.min(60, Number(days) || 0));
  clockSetAt = Date.now();
  return clockOffsetDays;
}

function getClockOffset() {
  expireClock();
  return clockOffsetDays;
}

function seed() {
  const today = startOfDay(new Date());
  const applied = addDays(today, -19);
  return {
    nextReceipt: 482101,
    demands: [
      {
        id: 1,
        receipt: '482017',
        panchayat: 'SMR',
        workers: [21, 22, 23],
        unregistered: [],
        days: 14,
        appliedOn: applied.toISOString(),
        startFrom: applied.toISOString(),
        deadline: addDays(applied, 15).toISOString(),
        callerPhone: '98xxxx4410',
        channel: 'voice-call',
        transcript: ['हम तीन लोग सिमरी से, फूलमती रामू और सरिता, चौदह दिन का काम चाहिए आज से', 'कुछ नहीं', 'हाँ'],
        needs: { childrenUnder5: 0, nearOnly: false, lightWork: false },
        allocation: null,
        claim: null,
      },
    ],
  };
}

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (_) {
    db = seed();
    save();
  }
  return db;
}

function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    // Read-only filesystems (some free hosts) still work, just without persistence.
    console.warn('[store] could not persist:', e.message);
  }
}

function reset() {
  db = seed();
  clockOffsetDays = 0;
  save();
  return db;
}

// The guarantee runs from the date of application or the date from which work
// is sought, whichever is later.
function computeDeadline(appliedOn, startFrom) {
  const base = startFrom > appliedOn ? startFrom : appliedOn;
  return addDays(startOfDay(base), 15);
}

function createDemand({ panchayat, workers, unregistered, days, startFrom, transcript, callerPhone, needs }) {
  load();
  const appliedOn = startOfDay(now());
  const start = startOfDay(startFrom || appliedOn);
  const demand = {
    id: db.demands.reduce((m, d) => Math.max(m, d.id), 0) + 1,
    receipt: String(db.nextReceipt++),
    panchayat,
    workers,
    unregistered: unregistered || [],
    days,
    appliedOn: appliedOn.toISOString(),
    startFrom: start.toISOString(),
    deadline: computeDeadline(appliedOn, start).toISOString(),
    callerPhone: callerPhone || 'demo-caller',
    channel: 'voice-call',
    transcript: transcript || [],
    needs: needs || { childrenUnder5: 0, nearOnly: false, lightWork: false },
    allocation: null,
    claim: null,
  };
  db.demands.push(demand);
  save();
  return demand;
}

function findByReceipt(receipt) {
  load();
  return db.demands.find((d) => d.receipt === String(receipt)) || null;
}

function findLatestForWorker(workerId) {
  load();
  return [...db.demands].reverse().find((d) => d.workers.includes(workerId)) || null;
}

function allocate(id, { site, from }) {
  load();
  const d = db.demands.find((x) => x.id === Number(id));
  if (!d) return null;
  d.allocation = { site: String(site || 'Work site').slice(0, 80), from: from || startOfDay(now()).toISOString(), at: now().toISOString() };
  save();
  return d;
}

function attachClaim(id, claim) {
  load();
  const d = db.demands.find((x) => x.id === Number(id));
  if (!d) return null;
  d.claim = claim;
  save();
  return d;
}

function list() {
  load();
  return db.demands;
}

module.exports = { load, reset, now, setClockOffset, getClockOffset, createDemand, findByReceipt, findLatestForWorker, allocate, attachClaim, list, computeDeadline };
