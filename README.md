# Kaam Chahiye · काम चाहिए

**Rural workers ask for guaranteed work by speaking on a phone call. The line turns what they say into the dated record the law requires, and keeps the 15-day clock running for them.**

India Runs on Voice (Scaler × Wispr Flow), Round 2 · Theme: Livelihoods and small business · Oscar Kandir (solo)

▶️ **Demo video (2:57):** https://youtu.be/LwCaIY4zIGk

> Caller: *"हम चार लोग रामपुर से, रमेश सुनीता कमला और बबलू, पंद्रह दिन का काम चाहिए कल से।"*
> ("Four of us from Rampur, Ramesh, Sunita, Kamla and Bablu, need fifteen days of work from tomorrow.")
>
> Line: asks which of the two Rameshes, asks about young children, reads it all back, and on "हाँ" gives receipt 482101, applied 30 Nov, work due by 16 Dec. It also warns that Kamla's e-KYC is pending.

---

## Live demo

**Live link:** https://kaam-chahiye.onrender.com · Free hosting: the first load after a quiet spell can take up to a minute. Use Chrome or Edge for the microphone. The live demo is shared, so its data is shared too; the dashboard's demo clock resets to today after two minutes.

## Run it

```bash
docker compose up --build
```

* Worker's call: **http://localhost:3000**
* Panchayat dashboard: **http://localhost:3000/panchayat**

No `.env` file or API key is needed; everything in the demo works without one. Use **Chrome or Edge** for the microphone. Any browser can type instead, or tap a phrase under "Try saying". Without Docker: `npm start` (Node 20+, no packages to install). Tests: `npm test` (17 tests).

### Environment variables (all optional, see `.env.example`)

| Variable | Purpose | If not set |
|---|---|---|
| `SARVAM_API_KEY` | Natural Hindi voice via Sarvam Bulbul text-to-speech | Browser's Hindi voice; `/api/tts` returns `key not set` |
| `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | Sarvam model and speaker | `bulbul:v3`, `priya` |
| `WAGE_RATE_INR` | Wage rate used to estimate the minimum allowance | `255` |
| `ADMIN_TOKEN` | Required header for dashboard actions (allocate, demo clock, reset) | Actions open (demo) |
| `PORT`, `DATA_DIR` | Port and storage folder | `3000`, `./data` |

---

## The problem

The **VB-G RAM G Act, 2025** replaced MGNREGA on **1 July 2026**. It guarantees each rural household **at least 125 days of work a year**. If work is not given **within 15 days of applying**, the State owes a **daily unemployment allowance** (s. 11).

The Act already allows a spoken request. Applications *"may be oral or written"* (Sch. II para 2(3)), but each one must be *"compulsorily registered, and a receipt issued with the date"* and entered on the digital platform (para 2(1)). The 15 days run from that date.

That last step is where the right breaks:

* **Requests go unrecorded.** CAG audits found work demands with "the number of days of work demanded and the corresponding dates of demand either missing or not recorded."
* **The allowance is almost never paid.** Parliamentary committee data: in Rajasthan, 1,831 workers were eligible over five years and 9 received it. No state paid it promptly.
* **The person recording has a reason not to.** A recorded request starts a clock that ends in an allowance the State must pay. Under the new Act, States also pay for spending above a fixed central allocation (s. 22(5)).
* **Workers ask out loud.** Gram Vaani, which has run a voice platform for rural workers since 2010, found that at least 40% of the MGNREGA grievances on its line were about not getting work, and that people "would just verbally ask their panchayat heads for sanctioning work."

## This has been tried. Here is why it didn't work, and what's different now.

In **2013** the Ministry of Rural Development, responding to panchayat secretaries refusing to register demand, directed states to accept demand through **kiosks, telephones and IVRS**, with an automatic date and time stamp. Some states built call centres. Karnataka's MGNREGA call centre got 8,000 calls on its first day and its server crashed. Most toll-free lines today give information and take complaints.

| What existed | Why it fell short | What Kaam Chahiye does |
|---|---|---|
| Keypad IVR ("press 1…") | Can't capture names, dates or a group; caller must know their job-card number | Understands a full spoken sentence: names, days, date, a whole group |
| Human call centres | Staff cost, office hours, can't absorb peaks | Automated, any time, almost no cost per call |
| NGO voice lines (Gram Vaani) | Each grievance needs a volunteer to follow up | Deadline tracking, allowance maths and the complaint letter are automatic |
| Rules written for MGNREGA | Out of date since July 2026 | Built on the 2025 Act: 6-day minimum, peak-season pause, e-KYC, new allowance floor |

Speech recognition in Indian languages is now good enough, and cheap enough, to make the 2013 idea work at village scale.

## What the call does

Each behaviour below comes from a specific rule in the Act.

| On the call | Rule |
|---|---|
| A caller can ask for a whole group in one sentence | Groups may apply together (Sch. II 2(4)) |
| Each name is matched to the panchayat's job-card list; two people with one name are told apart by father's or husband's name; unknown names are flagged for registration | Any adult of a registered household may apply (Sch. II 2(1)) |
| Workers whose **e-KYC is pending** are told on the call, by name, and where to fix it | Old job cards stay valid only once e-KYC is done (MoRD FAQ, Q12) |
| Fewer than 6 days asked → it explains the minimum and offers 6 | At least six days of continuous work (Sch. II 2(6)) |
| A start date inside the State's notified **sowing/harvest pause** → it says so and offers the first day after | No work in the notified 60-day peak season (s. 6) |
| It asks about **young children** and **distance** | Childminder when 5+ children under five (Sch. II 4(3)); work within 5 km where possible, +10% beyond (3(5), 3(7)) |
| **Nothing is saved until the caller hears it read back and says "हाँ"**; "नहीं, दिन गलत है" fixes only that field | Applications must be registered as made |
| Receipt spoken and sent by SMS: number, date applied, date work is due | "Receipt issued with the date" (Sch. II 2(1)) |
| Deadline = 15 days from the later of the application date and the start date asked for | s. 11(1) |
| Calling back after the deadline: it explains the allowance and estimates the legal minimum | ≥ ¼ wage for the first 30 days, ≥ ½ after, only for the days asked (s. 11(2), 11(3)) |
| On "हाँ", it files a complaint citing s. 11, asking for a dated acknowledgement | Grievance timelines: enquiry in 7 working days, resolution in 15 (Sch. I 28) |

**The panchayat dashboard** shows each spoken request with its countdown (green, then amber at 3 days, then red with the allowance building up), what the caller said, job cards, e-KYC flags and worksite needs. Its totals include **children under five expected on site** (5 or more means a childminder must be assigned) and **workers with e-KYC pending**. One click allocates work. A demo clock lets you jump ahead to day 16; it resets to today after two minutes.

## Try it in two minutes

1. Open `/`, press **Call**, and say (or tap): *"हम चार लोग रामपुर से, रमेश सुनीता कमला और बबलू, पंद्रह दिन का काम चाहिए कल से"*
2. "Which Ramesh?" → *"सुरेश"*. "Any needs?" → *"दो छोटे बच्चे साथ आएँगे"*. Read-back → *"हाँ"*. Note the e-KYC warning for Kamla.
3. Open `/panchayat` in another tab: the request is there, with Kamla's flag and the children counted.
4. Call again: *"मेरी अर्ज़ी का क्या हुआ, रसीद 482017"* → overdue → *"हाँ"* → the s. 11 complaint appears on the dashboard.
5. Try the rules: *"kaam chahiye, rampur se, mera naam sunita hai, char din"* (6-day minimum), then *"15 july se"* (peak season).
6. Drag the dashboard's demo clock to +17 days and watch your own request turn red.

## How it's built

```
caller speech ──► browser speech recognition (hi-IN / en-IN, no key)
                    │
                    ▼
   POST /api/call/:id/say ──► dialog.js   one session per call; asks only what's missing,
                                │         reads back, applies the Act's rules
                                ├─ nlu.js       numbers, dates, yes/no, intents in Devanagari,
                                │               Hinglish and English ("पंद्रह", "das", "15")
                                ├─ registry.js  job cards, e-KYC status, phonetic name matching,
                                │               notified peak-season windows
                                └─ store.js     requests, receipts, deadlines, needs, complaints
                    │
                    ▼
   reply: Hindi to speak + English subtitle ──► Sarvam Bulbul (if key) or browser speechSynthesis
```

**Why rule-based understanding instead of a large language model?** This record has legal consequences, so every value saved must be something the caller said and then confirmed. Rules can't invent a name or a date. They also cost nothing per call and keep working if an AI provider is down or changes its prices. Speech recognition and the voice are pluggable.

Zero npm dependencies: Node's `http` module, a JSON file store, plain HTML/CSS/JS.

```
src/nlu.js        speech understanding (Hindi / Hinglish / English)
src/registry.js   demo job-card register, e-KYC status, peak-season windows
src/dialog.js     the call: slot filling, legal checks, read-back, corrections, status, complaint
src/store.js      requests, receipts, 15-day deadline, demo clock
src/server.js     HTTP API and static files
public/           caller phone (index.html, app.js) and dashboard (panchayat.*)
test/             17 tests, including each legal rule above
```

## Legal standing, honestly

Today a Kaam Chahiye receipt is **independent, timestamped evidence** that a worker asked for work: who, when, for how many days, in their own words. It becomes an **official** receipt once a State designates the line as one of its "digital platforms" for applications (the Act allows applications through digital platforms, Sch. II 2(3)) or an authorised person operates it. Our launch plan starts with a civil-society partner using it as evidence, and works towards state adoption.

## Limits of this prototype

* The phone call runs in a browser that looks like a phone. A real number (Exotel or Twilio) is the first thing we add.
* Two fictional panchayats in Gaya, Bihar, with fictional workers, job cards, e-KYC flags and a fictional peak-season notification.
* Hindi and Hinglish only. Bhojpuri, Magahi and Maithili need Sarvam speech recognition (planned).
* The allowance shown is the statutory minimum estimate; each State notifies its rate.
* The SMS is shown on screen, not sent.

## What we build next (and at the finale)

1. A real toll-free number with missed-call callback, so it works on any feature phone.
2. Sarvam speech recognition for Bhojpuri, Magahi, Maithili.
3. A day-10 reminder call, and automatic escalation on day 16 (Sch. I 28(l)).
4. Wages: "has my wage been paid?" and delay compensation at 0.05% per day (Sch. II 6).
5. A block view for Programme Officers across panchayats.

## Built with Wispr Flow

<!-- Oscar: describe honestly how you used Wispr Flow, e.g. dictating prompts, this README, commit messages, the video narration. -->

## Sources

* VB-G RAM G Act, 2025 (Act 36 of 2025), India Code: https://www.indiacode.nic.in/bitstream/123456789/22478/1/a2025-36.pdf
* MoRD / PIB FAQ on the VB-G RAM G Act (May 2026): https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/may/doc2026511867701.pdf
* CAG audit report 2026, Chapter V: https://cag.gov.in/uploads/download_audit_report/2026/15_Chapter-V-06a56119ab9bf23.91536641.pdf
* Down To Earth on unemployment allowance (Standing Committee data): https://www.downtoearth.org.in/amp/story/governance/just-3-of-mnrega-job-seekers-received-unemployment-allowance-shows-central-panel-report-94429
* Governance Now, 2013 directive on kiosks, telephones and IVRS: https://www.governancenow.com/news/regular-story/soon-kiosks-telephones-and-ivrs-demanding-mnregs-work
* Deccan Herald, Karnataka MGNREGA call centre: https://www.deccanherald.com/content/315154/mgnrega-call-centre-flooded-queries.html
* The India Forum / Gram Vaani on MGNREGA grievances: https://theindiaforum.in/sites/default/files/article_pdf/2021/08/15/892-1629007653.pdf
* Outlook India, 12.16 crore active workers: https://www.outlookindia.com/national/falling-funds-and-employment-not-guaranteed-what-government-data-reveals-about-mgnregs
* LibTech India, e-KYC status (Nov 2025): https://libtech.in/wp-content/uploads/2025/11/India_Apr-Sep_2025_English.pdf

All people, job cards and receipts in this demo are fictional. License: MIT.
