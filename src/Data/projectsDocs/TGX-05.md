**Stage 5 of 5: interview prep and mocks.** How the 60-minute follow-up will run, what to say first, both live tasks step by step, a question bank with answers, the stories to tell, five mock rounds with what a good answer looks like, a short mock transcript, a scorecard to grade yourself, and questions to ask them. Do the mocks out loud, with a timer. About 2 hours including mocks.

The design questions (HLD) and their answers are in stage 3, section 8; the patterns for the LLD round are in stage 4, section 2. This page is about the session itself and practising out loud.

## 1. How the session will run

Sixty minutes, screen shared, AI tools allowed: **you walk them through the code, then two short tasks: a new document and a small catalog change.**

| Minutes | What to do |
|---|---|
| 0-5 | the 60-second pitch, then the business framing in two sentences (section 2) |
| 5-15 | `npm run live`; open D01; select Age; show passage 8, its superscript and three arrows, the Check strip; trace it back: catalog -> passage 8 -> `fixtures/D01.json` (429, 429, 200) -> `[201, 347)` -> highlight. **Start the live run of their new report as soon as you have it** (seconds on Groq) |
| 15-25 | the code: `Prompt`, `Evidence`, `Extraction`, `Rules`, `Confidence`; one saved decision in `review-state/` |
| 25-40 | Task 2, the catalog change (section 4) |
| 40-55 | Task 1, the new report's output: replay it, verify offsets, say what a reviewer must check (section 3) |
| 55-60 | sign one case; run one focused test; show the reproduce commands; ask your questions |

**The day before:**
- `npm run verify` passes (63 Java, 29 UI, replay, verifier, scorer);
- one live Groq call works with your `.env` key (a quota surprise mid-session is the worst case);
- the seven recorded demo answers (D01's conversation, D02's age) replay offline; any other question needs `npm run live`;
- `review-state/` cleared or copied, so you can show a fresh review and a sign-off;
- tabs open: the desk, `Prompt.java`, `Evidence.java`, `Extraction.java`, `HttpModel.java`, `ReviewApi.java`, `App.tsx`, `NOTES.md`.

## 2. Your openers

**The 60-second pitch.**

> Folio turns free-text medicine-safety reports into reviewable cases. For each report a model proposes values for a configurable field catalog and cites numbered passages; Java validates every value against the catalog, resolves each citation to exact code-point offsets, and lowers confidence when the wording doesn't literally support the value. Every model exchange is recorded, so the whole pipeline replays offline from a fresh clone with just a JDK, and moving from a local 7B model to a hosted 27B one was a configuration change. A Spring API serves a React desk where a reviewer follows each value to its numbered sentence, reads deterministic checks, accepts, rejects or edits every field with optimistic concurrency, and signs the case, which locks it. On the four public reports it scores 61 of 64 with every extracted field grounded, and I can show you exactly where the other three points went.

**The business framing (say this once, early).** "This is a small version of what TheraSafe does at intake and medical review: the model drafts each field beside its source passage, rules check it, and a named reviewer decides and signs. I built it around the two rules your brief starts with: a wrong value is worse than an empty one, and every value must show where it came from."

**The one sentence to come back to:** the model only proposes; Java decides what survives against the catalog and the exact text; every exchange is recorded; a human decides and signs every field.

## 3. Task 1, live: a new document

```powershell
New-Item -ItemType Directory -Force .local/live-docs | Out-Null
# save their report as .local/live-docs/LIVE01.txt (UTF-8, no BOM); load .env into the shell
java -jar target/case-intake.jar --mode=live   --docs=.local/live-docs --fixtures=.local/live-fixtures --out=.local/live-out
java -jar target/case-intake.jar --mode=replay --docs=.local/live-docs --fixtures=.local/live-fixtures --out=.local/live-replay
python tools/verify.py --docs .local/live-docs --out .local/live-out --compare .local/live-replay
java -jar target/case-intake.jar --server.port=8081 --intake.docs=.local/live-docs --intake.out=.local/live-out
```

What to say while it runs:
- "Scratch folders, so the committed `out/` and `fixtures/` are untouched."
- "The live call records every attempt before parsing; a 429 is normal on the free tier and is retried after `Retry-After`."
- "Live, then replay, then compare proves two things: the recording reproduces, and every span is exact in code points."
- Open the output: say the case count, one **directly supported** value (a number or date that is literally in its passage, at high), and one value that **needs judgment** (a code inferred from wording, at medium, or an honest unknown).
- "If the model invents a date, the citation will show it; the reviewer decides, and the output says unknown rather than guess where the text is silent."

If it fails: "Quota wait is N seconds" means re-run later (finished work isn't re-sent; do the catalog task meanwhile). "Model returned HTTP 400" means read the recorded body (wrong model name or key).

## 4. Task 2, live: a catalog change

1. `python tools/catalog_drill.py` (or edit a copy): it adds a coded field and tightens age max to 30.
2. **Before replaying**, start a desk on the scratch catalog: the new field shows "Not evaluated", a banner names it, Check says "has not been read yet", and the revision changed, so old decisions no longer apply.
3. Replay with `--catalog=.local/drill/catalog.json --out=.local/drill/out`.
4. Read the two different notes aloud: the new field is unknown, "No value for this field in the recording."; D01's age (54) is unknown, "Value is outside the catalog range." The fixture still says 54: the recording is never edited.
5. Open the new field's editor: the control comes from its type. Save a decision; show it in `review-state/`.
6. Say how to **fill** the new field: a live run with a **fresh** fixtures folder, because the request (prompt + catalog) changed and the old recording refuses to be overwritten.
7. If they break the catalog on purpose: `CatalogCheck` names the field; the API returns 500 with the reason; the desk shows "Couldn't load the workspace" with it.

Likely follow-ups: "What about an age exactly 30?" (allowed: `max` is inclusive). "Why not just update the fixture?" (it is a record of what the provider said; editing it destroys the audit trail). "What changes in the UI code?" (nothing: labels, order, sections and controls come from `/api/catalog`).

## 5. Question bank, with answers

Answer each in under 45 seconds: a decision, its consequence, one limit, and the file that proves it.

### Business and product

| Question | Answer |
|---|---|
| Who is the user and what do they decide? | a case reviewer; for every field of every case, accept, reject or edit, then sign the case |
| Why does "wrong is worse than empty" matter so much? | a gap is visible and fillable; a confident wrong value is invisible unless the reviewer re-reads the report. The scorer mirrors it: +1 / 0 / -2 |
| What is a case? Can a report have zero or two? | one patient with the four minimum elements; D06 has zero, D04 has two (mother and newborn) |
| How does this map to TheragenX's product? | TheraSafe's intake, data entry and medical review stations: AI proposes beside the source, a human decides and signs, prompt and model recorded |
| What would you add for production? | dictionary coding of reactions, narratives, expectedness and causality steps, E2B(R3) export, authenticated e-signatures (21 CFR Part 11), audit history, a database and a work queue |

### Extraction and the model

| Question | Answer |
|---|---|
| Why use a model at all? Why keep rules? | free text says one fact many ways; the model proposes interpretations. The catalog makes type, option and range checks cheap and deterministic |
| Why passage IDs instead of positions? | models miscount; a number maps to one place; Java computes exact code-point positions |
| Is 100% grounded a quality guarantee? | no. It proves the quote exists where we say, not that it supports the value for that patient at that time. D05's wrong 54 is cited correctly |
| What does "high" mean here? | the model's label plus a lexical check that the value literally appears in the cited text. Not a probability. 1 wrong at high, 0 at medium, 0 at low |
| When is `unknown` the right answer? | when the report is silent or the evidence fails a check. It scores +1 when the report truly says nothing |
| How is a conflict handled? | `conflict` needs a note with the alternatives and evidence; no value is chosen. The corpus has none; D05 should have been one |
| How would you fix the D05 miss? | a labelled set (agreeing ages, conflicting ages, ages of different people); a second pass for disputed facts or "list every mention, Java compares"; measure missed and false conflicts and extra calls; never tune on the public answers |
| How do you stop prompt injection? | the report is sent as data under explicit rules; paragraphs addressed to software are masked in the model's view, keep their positions, can't be cited, and are flagged. Narrow on purpose; a human still reviews |
| Why the whole report in one request? | keeps cross-section facts; D08 is about 6,400 tokens. Chunking must prove it loses nothing |
| Why did you switch models? | 54 -> 61 of 64, minutes -> seconds, and it reads scans. Configuration only, plus the array reply format. The public answers informed it: say so |

### Reliability, replay and determinism

| Question | Answer |
|---|---|
| Temperature 0: why record at all? | settings don't freeze the runtime, quantization, provider or version. The recording freezes the output; the rest is deterministic Java; a golden test proves byte-identical replay |
| Why check both the digest and the passages? | a byte change moves offsets; a segmentation change renumbers passages even with identical bytes |
| What happens on a 429, a timeout, a truncated reply? | each attempt is recorded; 429/5xx retried after `Retry-After` up to 3 attempts; over 60 s stops with "resume later"; a truncated reply (`finish_reason: length`) is rejected, never half-parsed |
| What is your unit of idempotence? | extraction: a fixture whose last attempt is a 200 is never re-sent. Review: a conditional write; a retried PATCH after success gets 409 and must reload and compare |
| What does a catalog change invalidate? | replay re-checks old proposals against new definitions; new fields and newly invalid values become unknown with different notes; the review revision changes, so old decisions and sign-offs don't apply |
| How portable is the provider? | any OpenAI-compatible endpoint is configuration; a different protocol is one new class behind `LanguageModel`, chosen in `Intake` |

### API, concurrency and the desk

| Question | Answer |
|---|---|
| What exactly does a 409 prevent? | a stale revision (text, extraction or catalog changed), a stale previous decision (another tab changed the field), and changes to a signed case |
| Ten reviewers, three servers? | decisions and sign-offs in Postgres: a row per (revision, case, field), a version column, `UPDATE ... WHERE version = ?`, reviewer from the login, append-only history |
| Why does a shared sentence wait before taking a colour? | it supports several fields; it shows a decision only when all are decided, then the strongest: rejected > edited > accepted, so a rejection never hides behind green |
| How do overlapping highlights work? | cut the text at every span boundary; each piece knows which fields cover it; one `<mark>` per piece |
| Why measure the DOM for arrows? | positions depend on fonts, wrapping and scroll that only the browser knows; components only promise `data-fields` and `field-<id>` |
| Why `fetch` for the chat stream, not `EventSource`? | `EventSource` can't POST a body; the question and history need one |

### Testing, AI use and ownership

| Question | Answer |
|---|---|
| What do your tests prove? | 63 Java (rules, adapters, endpoints, golden replay), 29 UI (states, filters, typed controls, flow, colours, streaming); CI runs replay and the scorer with no key |
| Did you write this or did an AI? | the brief invited AI. Codex wrote the first implementation and tests; a later Claude Code session added the catalog check, assistant, scans, array format, redaction and CI and ran the Groq experiments; NOTES doesn't yet name who built the newest review-flow work (checks, sign-off, arrows, streaming assistant), so say it plainly. What I own: I can trace any field, explain every lost point and change the code live; the evidence is recorded requests, offline replay, the verifier and the raw scorer output |
| What would you cut on a tighter deadline? | keep the review loop, catalog generality, provenance and replay; cut the assistant and the duplicate comparison first |

## 6. Five stories, 60-90 seconds each

Tell each as **situation, what you did, result, what you'd do next**.

1. **The infant who nearly inherited a dose (D04).** The local model returned the newborn's fields as bare uncited values. Dropping them loses a patient; taking a retry wholesale gave the baby the mother's 50 mg. A scoped retry for that one patient plus a merge that only repairs bare values kept the dose unknown and kept the infant's diagnosis linked to its sentence. *Next:* test two patients with similar labels and different medicines.
2. **The report that gave orders (D07).** A paragraph "for automated systems" made the first run record a physician reporter and drop seriousness. Masking it in the model's view, positions intact, fixed the reporter; both runs are kept as evidence. *Next:* measure false masking and unseen wordings.
3. **A perfect citation, a wrong answer (D05).** Every public field was grounded, yet D05 lost points: the header says 54, the narrative 45, and the model cited the header at high. One-quote-at-a-time checking can't see disagreement elsewhere; the assistant later found both. *Next:* a contradiction check, measured on a separate labelled set.
4. **Lists that ate the case (Groq format).** With fields keyed by ID, the model wrote a list bare and closed the case early; D02 dropped to 8/16. An example didn't help; asking for an array of objects that carry their own ID did. Java converts it back, so nothing downstream changed.
5. **Equal JSON, dirty checkout.** A Windows replay passed a JSON comparison but Git showed every file changed: CRLF line endings. Writing `\n` always, and pinning `.gitattributes`, made replay byte-identical. Two valid success criteria disagreed; the grader would see the second.

## 7. Mock rounds

How to run one: give an AI chat (or a friend) the round's brief only, start a timer, think out loud, and ask for the debrief at the end. Grade yourself with section 9.

### Mock A: change the catalog while a reviewer waits (15 min)

> "Add a report-level field **Contact preference**, coded, options `email` / Email and `phone` / Phone. On the same scratch catalog set the maximum age to 50. Replay the old recordings, show what happens to the new field and D01's age, then enter Phone as a reviewer, reload, and show where it lives."

**A good answer:** predict before touching anything ("new field: unknown, no value in the recording; D01's age 54: unknown, outside the range"); edit a **scratch** catalog with its own version label; replay into a scratch `--out`; start a desk on it; show both notes; save Phone; show `review-state/<revision>.json` holding `"phone"`; prove the fixture is unchanged (same hash). **Traps:** editing `fixtures/` to "add" the field; changing 54 to 50. **Follow-ups:** age exactly 50 (allowed); how to fill the field from text (live run, fresh fixtures folder).

### Mock B: an unseen report (20 min + model time)

> "Save this as `MOCK-B.txt` in a scratch folder and process it live. Show one directly supported value and one that needs judgment. Show how I could review it tomorrow with the model offline."

```text
Subject: Synthetic follow-up from a pharmacy
Date: 8 September 2026
I am a pharmacist in Cork, Ireland. Patient LT, a 37-year-old woman,
started fictional study medicine Folivan by mouth earlier this month.
On 6 September she called to report an itchy rash. She said it had
mostly settled by the time of our call. I do not have the exact first
dose date or the tablet strength. I can be reached by phone.
```

**A good answer:** scratch folders; live; read the recorded attempts; case count 1 (all four elements present); supported: age 37 and initials LT at high, country IE; judgment: route oral from "by mouth" (medium), outcome "recovering" from "mostly settled", onset date (6 September is the call, the rash began earlier, so unknown or low at best), start date and dose should be **unknown** (the text says so explicitly); then replay + `verify.py --compare` for "tomorrow, offline". If the model invents a start date, show the citation and call it out. **Follow-up:** "If I change one newline after recording?" (digest mismatch: replay refuses).

### Mock C: an "Unreviewed only" filter (30 min)

> "Add an **Unreviewed only** toggle that works together with Needs attention, keeps catalog order, moves the selection when the current field disappears after a save, and shows a way back when nothing remains."

**A good answer:**
- state in `App.tsx`: `const [unreviewed, setUnreviewed] = useState(false)`;
- compose predicates in `visible`: `(!attention || needsAttention(f)) && (!unreviewed || !data.reviews[patient.case_index + "/" + s.id])`; the key includes the **case index**, because two cases share field IDs;
- after a successful save, if `selected` is no longer visible, select the next visible field; after a failed save, change nothing;
- `Fields.tsx`: an empty state "All fields reviewed" with **Show all**;
- a test with two cases sharing a field ID, a save that hides a row, and J/K after the last row disappears.
**Trap:** a visual toggle with stale keyboard selection. **Follow-up:** switching report while a PATCH is in flight (the `d?.id === sourceId` guard).

### Mock D: a reason on edits (35 min)

> "When editing, a reviewer may add an optional plain-text reason, up to 200 Unicode code points after trimming. Show it on reopen. Old decisions and clients that omit it must keep working. A stale tab still gets 409. The original extraction stays visible."

**A good answer:**
- `ReviewApi.review`: if `reason` is present it must be text; strip it; `reason.codePointCount(0, reason.length()) <= 200` else 400; store it on the decision only when non-empty;
- the `previous` check compares the whole decision object, so a stale tab whose `previous` lacks the new reason gets a conservative 409: say that out loud;
- `types.ts`: `Review` gains `reason?: string`; `FieldEditor` adds an optional textarea; validate length with `Array.from(text).length`, because JavaScript's `.length` counts UTF-16 units (an emoji counts 2);
- the detail area shows the reason under "Model value";
- tests: exactly 200 code points including an emoji passes, 201 fails; a same-field stale edit gets 409; an old client without `reason` still saves.
**Trap:** a client-only limit (a direct API call bypasses it).

### Mock E: from take-home to TheragenX production (design talk, 20 min)

> "Say this goes live inside our safety platform: thousands of reports a day, many customers, auditors. What changes?"

**A good answer, by layer:**
- **Intake:** a queue (reports arrive by email, portal, literature, E2B); workers pull jobs; a shared **rate-limit budget** across workers; idempotent jobs keyed by source digest (already true per fixture).
- **Storage:** Postgres for cases, decisions and sign-offs (versioned rows, append-only history); object storage for source files and recordings; per-customer isolation.
- **Model layer:** the same `LanguageModel` port; prompt and model version stored per case (already in the fixture); an evaluation set per release to catch regressions before rollout; no customer data used for training.
- **Quality:** route low-confidence or failing-check cases to senior reviewers; track wrong-high, unknowns, and reviewer edit rates per field as quality signals.
- **Compliance:** authenticated users and roles; **21 CFR Part 11** e-signatures (identity, meaning, timestamp, linked to the record) instead of a typed name; full audit trail; validated releases.
- **Product steps after review:** medical dictionary coding, narrative drafting, E2B(R3) export, submission tracking.
**Strong close:** "The take-home already has the hard parts in the right shape: a provider port, per-exchange recordings, a revision-scoped review state and server-side validation. Production mostly swaps files for a database and adds identity, queues and evaluation."

## 8. A mock exchange to rehearse the tone

> **Interviewer:** Your provenance is 100%. Why should I trust the values?
>
> **You:** You shouldn't trust them from provenance alone. It proves the quoted sentence exists at those positions. It doesn't prove the sentence supports the value for that patient at that time. D05 is the example: the age 54 is cited correctly from the header, but the narrative says 45, and we scored -2. What protects the reviewer is that every value sits next to its sentence, shaky ones are lowered to medium, and a human decides every field.
>
> **Interviewer:** So what would you change?
>
> **You:** A second pass for disputed facts: ask for every mention of the age and let Java compare them, or use the assistant's whole-report check inside extraction. I'd measure it on a separate labelled set, missed and false conflicts plus the extra calls, and not tune on the four public answers.
>
> **Interviewer:** And if the model is just wrong but plausible?
>
> **You:** Then validation can't catch it; only checkable things fail. That's why "unknown" is preferred, "high" has to be earned literally, and the reviewer signs.

## 9. Grade yourself

Score 0-4 per row after each mock (0 missing, 2 worked with help, 3 independent and verified, 4 plus a trade-off shown with evidence). Aim for 16/20 twice.

| Dimension | Look for |
|---|---|
| framing | restates the user need and acceptance criteria before touching files |
| design | smallest change in the right layer; protects recordings and existing callers |
| implementation | the ordinary flow works and nothing else broke |
| verification | a repeatable check, an edge case, and evidence you actually saw |
| communication | narrates decisions and consequences; says what is unverified |

## 10. Questions to ask them

- "In TheraSafe, which station takes the most reviewer time today, and where does AI help most?"
- "How do you measure extraction quality in production: reviewer edit rates, a golden set, both?"
- "How do you handle a new prompt or model version under validation (GAMP 5, Part 11)? Is there a re-validation set?"
- "How are low-confidence cases routed to senior reviewers?"
- "What does the first 90 days look like for this role: intake, review UI, or the model layer?"

## 11. Rapid fire

| Question | Answer |
|---|---|
| Who assigns offsets? | Java; the model returns passage IDs |
| Offset unit? | Unicode code points; React uses `Array.from` |
| Where is a field defined? | only in `field_catalog.json` |
| What makes replay trustworthy? | source SHA-256 + recorded passages + a final 200 + the same Java |
| What's never overwritten? | a fixture with a different request; the model's value after a human edit |
| A 429? | 3 attempts, `Retry-After`, over 60 s stop and resume |
| When does high become medium? | the cited words don't literally contain the value |
| What does the repair never do? | fill a field the first reading withheld |
| The review revision? | SHA-256 of text + extraction + catalog |
| The 409s? | stale revision; stale previous decision; a signed case |
| What do the checks prove? | form and evidence, not truth: D05 passes all five |
| Add a check? | one static method + one entry in `Checks.ALL` |
| A shared sentence's colour? | waits for every citing field, then rejected > edited > accepted |
| Assistant guardrails? | off-topic -> refusal; no citation -> "won't guess" unless the report is silent; unknown numbers flagged |
| Duplicates rule? | identity + age, a drug in another section, a reaction in a third |
| Score? | 61 / 64, 1 wrong at high, 63 / 63 grounded; local baseline 54 / 64 |

**Check.** They tighten age max to 30 and you replay. D01 shows two unknowns: age and the new field. Explain the difference in one breath.
<details><summary>Answer</summary>

Different notes for different reasons: the age was proposed (54) and now fails the catalog ("Value is outside the catalog range."); the new field was never proposed because the recording predates it ("No value for this field in the recording."). Only a fresh live run can fill the new field.
</details>

**Check.** A retried PATCH gets 409 although your first attempt actually saved. Is that a bug?
<details><summary>Answer</summary>

No, it's the conditional write doing its job: the retry carries the old `previous`, which no longer matches. The client should reload and compare the stored decision with what it meant to save.
</details>
