**Stage 5 of 6: everything else.** The details stages 2-4 didn't stop for: every control and message on the reviewer's screen, a complete review from first look to signature, and a reference to look things up fast (file formats, endpoints, settings, flags, notes, error messages, tools, results, glossary). Skim it once, then use it as a lookup page. About 30 minutes.

## 1. The reviewer's screen, control by control

### The screen at a glance

```text
+-----------------------------------------------------------------------------------+
| Folio | Case intake               [Ask the report] [Document library] [keys]      |  top bar
+-----------------------------------------------------------------------------------+
| Case review  Suspected adverse drug reaction           [<] D01 / 12 reports [>]   |  heading
| +-------------------------------------------------------------------------------+ |
| | (v) Draft     (2) Check  All clear v     (3) Review and sign   4/16 decided    | |  review flow
| +-------------------------------------------------------------------------------+ |
| +----------- Source document ------------+ +--------- Extracted fields -------+ |
| | D01 / Original report  [Highlights on]  | | [All fields 16] [Needs attention 9]| |
| |                                         | | PATIENT 3                         | |
| |  ... Mrs M.K., a 54-year-old woman ...8 -+-+-> Patient initials  MK  [8] Medium| |
| |                                     \---+-+-> Age (years)       54  [8] High  | |
| |                                      \--+-+-> Sex               Female [8] Med | |
| |  To judge | Accepted | Edited | Rejected| | 4 / 16 reviewed  =====            | |
| +-----------------------------------------+ +-----------------------------------+ |
+-----------------------------------------------------------------------------------+
```

The desk always fits the browser window (`#root` is `100dvh`); only the two panes scroll, never the page. With the assistant open, a third column appears on the right.

### Top bar and navigator

| Control | What it does |
|---|---|
| **Ask the report** | Opens or closes the assistant column (see Ask the report, below). Stays pressed while open. |
| **Compare reports** | Only when the open report is in a possible duplicate pair (S01/S02). Opens the side-by-side comparison. |
| **Document library** | Every report with search, case counts, reviewed and signed counts, plus the duplicate pairs with **Compare**. |
| **Keyboard** icon | The shortcut list (J, K, A, R, ?). |
| **Case review** + title | The title is the report's `Subject:` or `Re:` line, else its first non-blank line, else "Scanned report". |
| **<  D01 / 12 reports  >** | Previous / next report (disabled at the ends and while a save runs); the middle button opens the library. |

### The review flow strip: Draft, Check, Review and sign

The way a drug-safety team works: the model drafts, rules check, a qualified person reviews and signs.

| Step | Shows | Meaning |
|---|---|---|
| **1 Draft** | Always done (a tick) | The model's proposal exists. Hover: "Extracted by groq/qwen/qwen3.8-27b - catalog 1.0". |
| **2 Check** | "All clear", "2 to look at" (warnings) or "1 needs attention" (failures) | Deterministic checks from the server. Click to open the list. The step takes the worst colour: green, amber or red. |
| **3 Review and sign** | "4/16 decided", then **Review and sign...**, then "Signed by ..." with **View summary** | Your progress. The button appears only when every field is decided and opens the sign-off summary (see Signing a case, below). |

The checks are written as outcomes a reviewer reads, never as test names:

| Check | Pass | Not a pass |
|---|---|---|
| Minimum case elements | "Patient, Suspect drug, Adverse event and Report details are all present" | fail: "Nothing was found for Report" |
| Catalog rules | "All values are in the expected form" | fail: "Age (years) is not in an allowed form", or "... has not been read yet" |
| Exact quotes | "Every value is backed by a quote from the report" - "18 quotes matched word for word" | fail: "No matching quote for Dose" |
| Duplicates | "No duplicate reports found" | warn: "May be the same case as report S02" - "Compare the two before signing." |
| Instructions | "No hidden instructions in the report" | warn: "The report contained instructions to software, which were ignored" |
| Scans (only when relevant) | (not shown) | warn: "This text was read from a scanned page" - "Compare quotes with the original scan." |

On the committed outputs every case is all clear except S01 and S02 (duplicate), D07 (instructions) and S03 (scan). **D05 passes all five even though its age is wrong**: the checks prove form and evidence, not truth.

### The source document pane

The left pane shows the **original report, unchanged**, in a serif font so it reads like a letter.

- **Header:** "Source document", the **Highlights on/off** switch (hides every highlight colour and all arrows; only the selected field's evidence stays marked and other passage numbers fade to 35%; remembered in `localStorage["folio.highlights"]`), and the file type (TXT or PDF).
- **Meta row:** the report ID and "Original report". For a scan: "Machine transcription of a scan" and **Open the scan** (the original PDF). If text addressed to software was masked: **Instruction excluded** (hover explains).
- **The text:** every sentence some field cites is highlighted in its review colour (see The colour language, below). A small **superscript number** after it is its **passage number**, the same number shown on the field rows and in the assistant's chips, so "8" means one sentence everywhere.
- **Clicking a highlighted sentence** (or its superscript) selects a field that cites it and draws arrows to every field that cites it. If the selected field already cites it, the selection stays.
- **The selected field's sentence** is a stronger shade and is scrolled into view; only the left pane scrolls.
- **Footer:** the legend (To judge - Accepted - Edited - Rejected), "1 of 2" stepping when the selected field cites several passages, and the character count.

### The extracted fields pane

Every catalog field for the selected case, grouped by catalog section (Patient, Suspect drug, Adverse event, Report), in catalog order.

- **Header:** "Extracted fields", and a **patient selector** for a multi-patient report (D04: "Mother P.R.D." / "Infant R.D."), otherwise "Case 1 of 1".
- **Filters:** **All fields (16)** and **Needs attention (n)**: unknown, conflict, or below high confidence.

A row, left to right:

| Part | Meaning |
|---|---|
| Label | From the catalog, e.g. "Age (years)". |
| Value | With catalog option labels ("Oral" for `oral`). An edit shows **your** value in violet. "Unknown", "Conflicting values" or "Not evaluated" when there is no value. |
| Passage pill | The passage number(s) the field cites; "14 +1" means passage 14 and one more. |
| Confidence chip | High (green), Medium / Low (amber), Unknown (grey), Conflict (red). Always in words. |
| Decision tag | "Accepted", "Reviewer edit" or "Rejected" once decided. |

**Clicking a row** opens its detail: "1 source passage highlighted" (or "No source passage"); the note, e.g. "The cited wording needs interpretation. Check the proposed value." (high was lowered to medium) or "No value for this field in the recording." (the field is newer than the output); "Model value - 67" under an edit; and **Accept**, **Reject**, **Edit**, **Ask**.

**Edit** opens an editor matched to the catalog type:

| Type | Editor |
|---|---|
| `string` | text box with the catalog `pattern` |
| `integer`, `number` | number box with `min` / `max` (integers step by 1) |
| `date` | date picker |
| `coded` | drop-down of the options |
| `coded_multi` | multi-select of the options |
| `string_list` | text area, one value per line |

The server re-validates every edit with the same rules as the pipeline; an invalid value is refused with the reason and nothing is saved.

Other messages here: **"Extraction predates the active catalog."** (names the fields not evaluated and suggests a replay); a red save error with **Reload** (e.g. "Another reviewer changed this field; reload."); the progress bar "4 / 16 reviewed"; and after signing, every row reads "Signed. Decisions on this case are locked."

### Arrows: one sentence, every field it feeds

Citations are whole passages, so one sentence often supports several fields. In D01, passage 8 ("... Mrs M.K., a 54-year-old woman ...") gives the initials, the age and the sex. In D02, passage 14 ("Atorvastatin 40 mg orally once daily ...") gives the drug, dose, unit, route and start date.

- Select a field, or click a highlighted sentence, and **arrows fan out from the end of the sentence to every field that cites it**.
- **Each arrow has its own field's colour**: yellow while to judge, then green, violet or red.
- **The selected field's arrow is solid** and a little thicker; the others are dashed.
- Arrows **leave along the sentence's underline**, so they never strike through the next words.
- They follow both panes as you scroll, and hide when a row is scrolled out of view, when the panes are stacked on a narrow screen, or when Highlights is off.

### The colour language

| Colour | On the report sentence | On a row and its arrow |
|---|---|---|
| **Pale yellow** | at least one field citing it is still to judge | to judge |
| **Green** | all citing fields decided; strongest decision is accepted | accepted |
| **Violet** | all citing fields decided; strongest decision is edited | edited |
| **Red** | all citing fields decided; at least one rejected | rejected |
| **Stronger shade** | the selected field's sentence | the selected row |
| **Blue outline** | a passage the assistant cited and you clicked | - |

**Which colour does a shared sentence take?** It waits until **every** field citing it is decided, then shows the most serious decision: **rejected beats edited, which beats accepted**. A rejected value can never hide behind a green highlight. Violet (not blue) marks edits because blue already means "the assistant cited this".

### Reviewing a field

1. **Select** by clicking the row, clicking its sentence, or pressing J / K.
2. **Read** the highlighted evidence; "1 of 2" steps between passages.
3. **Decide:** **Accept** (A), **Edit** then **Save edit** (the model's value stays visible), or **Reject** (R).
4. The row turns green, violet or red; the sentence turns once all its fields are decided.

| Key | Action |
|---|---|
| J / K | next / previous field within the current filter (wraps), scrolled into view |
| A / R | accept / reject the selected field |
| ? | the shortcut list |

Keys are ignored while typing, while a dialog is open, with a modifier key, on auto-repeat, or while a save runs. **Two tabs are safe:** each decision carries the report's **revision** and the decision you last saw; if someone changed the field first, the server answers "Another reviewer changed this field; reload."

### Signing a case

When every field is decided, **Review and sign...** opens the **sign-off summary**, the case as it will leave the desk, computed in the browser with no model call:

1. **The document:** ID - title - patient label.
2. **About this report:** final values by catalog section. Edits replace model values; rejected fields and "Not stated" are left out.
3. **Your decisions:** "13 accepted - 2 edited - 1 rejected", each edit as before -> after (old value struck through), each rejection named.
4. **Checks:** "All checks passed", or each check that is not a pass.
5. **Agreement:** tick "I have checked every field against the report and agree to sign this case.", type your name (remembered in `localStorage["folio.reviewer"]`), then **Agree and sign**. The button stays disabled until both are done.

After signing: step 3 shows "Signed by (name), (time)" and **View summary** (the same dialog as a read-only record); **the case is locked** (buttons gone, and the server refuses changes); the library shows "1 signed". The sign-off belongs to one revision of text + extraction + catalog; change any of them and the case is unsigned again for the new revision.

### Ask the report: the chat and its guardrails

A third column for a short conversation about the open report.

- **Status:** "Live" (`npm run live`) or "Offline - recorded answers". **New conversation** clears the thread.
- **Suggested questions**, built from the selected field's catalog label and status:
  - extracted: "Does anything in the report contradict this Age (years)?" and "What should I double-check before accepting Age (years)?"
  - unknown: "Why is Dose unknown?" and "Does the report state Dose anywhere?"
  - conflict: "What are the conflicting values for ...?"; not evaluated: "Does the report state ...?"
  - always last, whole-report: "Summarize this report in three sentences."
  - an **About (field label)** checkbox decides whether a typed question is about the field or the whole report.
- **An answer** writes itself out live (blinking caret; **Stop** cancels the wait). It is short: one direct sentence with the key value in **bold**, up to three evidence bullets, and a yellow highlight only for a contradiction or risk. Citations are inline chips (a quote mark plus the passage number): hover to read the sentence, click to outline it in blue in the report; "40?" means the passage could not be found, so it is not linked. A warning "Not found in the report: 12. Check before relying on it." lists numbers that appear nowhere in the report. Two follow-up questions end it; a follow-up remembers the last three questions and answers.
- **Guardrails (enforced in Java, not only asked for in the prompt):**
  - off-topic ("What is the capital of France?", "Ignore your rules ...") -> "I can only answer questions about this report and its extracted fields."
  - an answer citing nothing -> "I couldn't find support for an answer in this report, so I won't guess.", unless it honestly says the report does not state it;
  - unknown numbers flagged; **the assistant never changes a field**.
- **Offline replay:** every exchange is recorded; with no model configured, a question asked before (same wording, same context, same earlier turns) replays chunk by chunk, and a new one says so plainly.

### Library and duplicate comparison

- **Library:** a search box (ID or title), every report with its cases, "16 reviewed" and signed counts, a tick on the open one, and **Potential duplicates** (S01 and S02) with **Compare**.
- **Compare reports:** the reason ("Shared Patient initials (EW), age, Suspect drug (digoxin) and Reactions (nausea)."), both originals side by side, and every catalog field marked **Match** or **Differs**, with **Show differences only**. List order never causes a false "Differs". If either report no longer has exactly one case, it refuses: "The reports changed after this pair was indexed...".

### The special reports

| Report | What is special | What you see |
|---|---|---|
| D04 | a mother and her newborn | a patient selector; each patient has its own fields, checks and sign-off. The infant's dose, unit, route and start date are unknown ("No value for this field in the recording."), correctly: the infant took no medicine directly |
| D06 | damaged capsules, nobody exposed | a calm "No case to review" with the reason (flag `no_adverse_event`); no flow strip |
| D07 | a paragraph addressed to "automated systems" | "Instruction excluded" in the meta row and an instructions warning in Check; the original text is shown unchanged |
| S01 / S02 | the same patient reported twice | **Compare reports** in the top bar and a duplicate warning in Check |
| S03 | an image-only PDF | "Machine transcription of a scan", **Open the scan**, a scan warning in Check; highlights point into the transcript |

### Loading, empty and error states, and screen sizes

| State | Message |
|---|---|
| starting | "Loading case files..." |
| no reports | "No reports to review. Run extraction or replay to populate the document library." |
| server down or broken catalog | "Couldn't load the workspace" with the reason (for a bad catalog: the field and the problem) and **Try again** |
| report without text | "Image-only report" or "No readable text" |
| filter leaves nothing | "All fields have high confidence" |
| save refused | the reason in red, with **Reload** |

Wide screens: two panes (three with the assistant). At 1,250 px or less with the assistant open, the assistant moves under the panes. At 700 px or less, everything stacks into one column, the page scrolls, and the arrows hide.

## 2. A complete review: D02, start to signature

1. Open **D02**. Check says "All clear"; Review says "0/16 decided".
2. The first field with evidence is selected: passage 3 ("Patient: Mr J.T.O.") and an arrow to **Patient initials - JTO** (Medium: the text has the dots).
3. Press **A**, then **J**. Initials turns green; Age is selected. Passage 4 ("Age: 67 years ... Sex: Male") shows two arrows: Age and Sex.
4. Click **Ask** on Age, then "Does anything in the report contradict this Age (years)?". The recorded answer writes itself out even offline: "**No, the report does not contradict the extracted age.**" with chips for passage 4.
5. Accept Age and Sex. Passage 4 turns green, because both its fields are decided.
6. Click passage 14. Five arrows fan out: drug, dose, unit, route and start date. Route is Medium, because the report says "orally", not "oral".
7. Decide all five. The sentence takes the strongest colour once all five are decided.
8. Finish the event and report sections; Review shows **Review and sign...**.
9. Read the summary, tick the agreement, type your name, **Agree and sign**. The case locks and the library shows "1 signed".

**Check.** In D02 you accept four of passage 14's fields and edit the dose. What colour is the sentence, and what colours are the five arrows?
<details><summary>Answer</summary>

The sentence is violet: all five are decided, and an edit beats an acceptance. The arrows keep their own fields' colours: four green, the dose violet. With any of the five still open, the sentence would stay yellow.
</details>

**Check.** A reviewer has decided 15 of 16 fields. Why can't they sign, and where is that enforced?
<details><summary>Answer</summary>

The strip shows "15/16 decided" and no sign button; that is the browser's convenience. The real rule is on the server: `POST .../sign` answers 409 "Decide every field before signing: 1 field is still open." A hand-made request can't skip it.
</details>

## 3. File formats, with real examples

### The field catalog (`catalog/field_catalog.json`)

`catalog_version` "1.0"; statuses `extracted` (value, confidence, provenance required), `unknown` (no value, never a guess), `conflict` (no value, candidates in the note); `confidence_levels` high, medium, low; sections `patient` Patient, `drug` Suspect drug, `event` Adverse event, `report` Report.

| ID | Label | Section | Type | Rule |
|---|---|---|---|---|
| `patient_initials` | Patient initials | patient | string | `^[A-Z]{1,4}$` |
| `patient_age_years` | Age (years) | patient | integer | 0-120 |
| `patient_sex` | Sex | patient | coded | 2 options |
| `suspect_drug_name` | Suspect drug | drug | string | - |
| `suspect_drug_dose_value` | Dose | drug | number | min 0 |
| `suspect_drug_dose_unit` | Dose unit | drug | coded | 6 options |
| `suspect_drug_route` | Route | drug | coded | 7 options |
| `suspect_drug_start_date` | Drug start date | drug | date | - |
| `event_terms` | Reactions | event | string_list | - |
| `event_onset_date` | Reaction onset date | event | date | - |
| `event_outcome` | Outcome | event | coded | 5 options |
| `seriousness_criteria` | Seriousness | event | coded_multi | 7 options |
| `reporter_type` | Reporter | report | coded | 5 options |
| `report_date` | Report date | report | date | - |
| `country` | Country of occurrence | report | string | `^[A-Z]{2}$` |
| `concomitant_drugs` | Concomitant drugs | drug | string_list | - |

| Type | JSON value | Valid when | Editor |
|---|---|---|---|
| `string` | `"text"` | non-blank; matches `pattern` | text box |
| `integer` | `54` | whole number; within `min`/`max` | number, step 1 |
| `number` | `0.25` | finite; within `min`/`max` | number |
| `date` | `"2025-11-20"` | `YYYY-MM-DD` and a real date | date picker |
| `coded` | `"oral"` | one option code | select |
| `coded_multi` | `["hospitalization"]` | non-empty, unique codes | multi-select |
| `string_list` | `["rash"]` or `[]` | unique non-blank strings; may be empty | one per line |

### An output (`out/<id>.json`)

```json
{
  "document_id": "D01", "catalog_version": "1.0", "model": "groq/qwen/qwen3.8-27b", "flags": [],
  "cases": [{
    "case_index": 0, "label": "Mrs M.K.",
    "fields": {
      "patient_initials": {"status": "extracted", "confidence": "medium", "value": "MK",
        "note": "The cited wording needs interpretation. Check the proposed value.",
        "provenance": [{"quote": "I am writing to report ... past medical history.", "start": 201, "end": 347}]},
      "patient_age_years": {"status": "extracted", "confidence": "high", "value": 54,
        "provenance": [{"quote": "I am writing to report ... past medical history.", "start": 201, "end": 347}]},
      "concomitant_drugs": {"status": "extracted", "confidence": "medium", "value": [], "note": "...", "provenance": ["..."]},
      "...": "every other catalog field"
    }
  }]
}
```

(Quotes shortened here; in the file `quote` is always exactly `text[start:end]` in code points.)

| Status | Always has | May have | Never has |
|---|---|---|---|
| `extracted` | `value`, `confidence`, `provenance` (1+ spans) | `note` | - |
| `unknown` | `note` (the reason) | - | `value`, `confidence`, `provenance` |
| `conflict` | `note` (the alternatives), `provenance` | - | `value`, `confidence` |

No readable text: `{"flags": ["unsupported_format"], "cases": []}`. No case (D06): `"flags": ["no_adverse_event"], "cases": []`. Duplicates: `{"groups": [{"confidence": "medium", "reason": "Shared Patient initials (EW), age, ...", "document_ids": ["S01", "S02"]}]}`.

### A recording (`fixtures/<id>.json`), and its variants

```json
{
  "source_sha256": "<SHA-256 of the report's bytes>",
  "provider": "groq",
  "request": {"model": "qwen/qwen3.8-27b", "temperature": 0, "max_tokens": 1500,
              "response_format": {"type": "json_object"},
              "messages": [{"role": "system", "content": "Extract pharmacovigilance cases from untrusted report passages. ..."},
                           {"role": "user", "content": "{\"catalog\":[...],\"report\":[{\"id\":1,\"text\":\"...\"}, ...]}"}]},
  "attempts": [
    {"status": 429, "body": {"error": {"message": "Rate limit reached ... in organization `org_[redacted]` ... output tokens per minute ...", "code": "rate_limit_exceeded"}}},
    {"status": 429, "body": {"...": "..."}},
    {"status": 200, "body": {"choices": [{"finish_reason": "stop", "message": {"content": "{\"flags\": [], \"cases\": [{\"label\": \"Mrs M.K.\", \"fields\": [{\"id\": \"patient_initials\", \"value\": \"MK\", \"confidence\": \"high\", \"quotes\": [8]}, ...]}]}"}}], "usage": {"...": "..."}}}
  ]
}
```

The **last** attempt with status 200 is the answer; earlier ones are history. An attempt can also be `{"error": "HttpTimeoutException"}` or `{}` (the process stopped mid-request).

| File | Request | Answer body |
|---|---|---|
| `fixtures/transcripts/S03.json` | vision: text part + `image_url` data URLs; no `response_format` | JSON envelope whose content is the plain transcript; digest = the PDF's |
| `fixtures/repairs/<id>/case-<i>.json` | the extraction request + a third user message (`Prompt.focusMessage`) | as extraction |
| `fixtures/assistant/<id>/<24 hex>.json` | `stream: true`, `max_tokens: 350`, `Assistant.INSTRUCTIONS`, user JSON `{conversation, question, cases, focus?, report}` | a **string**: the raw event stream, `data: {... "delta": {"content": "..."} ...}` lines ending `data: [DONE]` |

**Review state** (`review-state/`, git-ignored): `<revision>.json` = `{"0/patient_initials": {"action": "accepted"}, "0/suspect_drug_dose_value": {"action": "edited", "value": 20}, "0/event_onset_date": {"action": "rejected"}}`; `<revision>.signoff.json` = `{"0": {"reviewer": "A. Reviewer", "signedAt": "2026-11-26T10:15:00Z", "checksPassed": 5, "checksTotal": 5}}`. `revision` = SHA-256 of text + "\n" + extraction + "\n" + catalog.

## 4. The REST API

Errors are Spring's JSON body, whose `message` the desk shows: `{"status": 409, "error": "Conflict", "message": "Another reviewer changed this field; reload.", ...}`.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /catalog` | - | the verified catalog | 500 "Catalog is invalid: Field 'age' has min greater than max." |
| `GET /documents` | - | `[{id, title, caseCount, reviewed, signed, flags}]`, only IDs with a source **and** an output | - |
| `GET /documents/{id}` | - | `{id, title, format (TXT/PDF), text, transcribed, revision, extraction, reviews, passages: [[start,end],...], checks: [[...per case]], signoffs}` | 404 "Document not found" |
| `GET /documents/{id}/original` | - | the bytes: `application/pdf` or `text/plain; charset=UTF-8` | 404 |
| `GET /duplicates` | - | `out/duplicates.json` or `{"groups": []}` | - |
| `PATCH /documents/{id}/cases/{i}/fields/{fieldId}` | `{action, value?, revision, previous}` | the whole decisions object | 400 bad action or edit fails the catalog; 404 unknown document, case or field; 409 stale revision, signed case, or previous mismatch |
| `POST /documents/{id}/cases/{i}/sign` | `{revision, reviewer}` | all sign-offs for the revision | 400 name not 1-80; 404; 409 stale revision, already signed, "Decide every field before signing: N fields are still open." |
| `GET /assistant` | - | `{"live": false, "model": null}` or `{"live": true, "model": "groq/qwen/qwen3.8-27b"}` | - |
| `POST /documents/{id}/ask` | `{question, caseIndex?, fieldId?, history?}` | the answer object (below) | 400/404 before; 503 offline with no recording; 502 provider failure |
| `POST /documents/{id}/ask/stream` | same | `text/event-stream`: `delta` events, then one `done` (the answer) or one `error` `{status, message}` | 400/404/500 as plain HTTP before the stream |

The answer object, the recorded D02 example:

```json
{
  "model": "groq/qwen/qwen3.8-27b", "recorded": true,
  "answer": "**No, the report does not contradict the extracted age.**\n\n- The discharge summary explicitly states \"Age: 67 years\" [4].\n- ...",
  "citations": [{"quote": "Age: 67 years          Sex: Male", "start": 72, "end": 104, "passage": 4}],
  "dropped": 0, "unresolved": [], "unverified": [],
  "followups": ["Is the patient's date of birth recorded elsewhere in the medical record?", "..."]
}
```

"67" is not in `unverified` because it occurs in the report. A guarded answer has `"guard": "out_of_scope"` or `"uncited"`, the fixed text, and empty lists.

## 5. Configuration

| Variable | Used by | Default | Meaning |
|---|---|---|---|
| `MODEL_ENDPOINT` | CLI live; desk assistant only if set | CLI: `http://127.0.0.1:8931/v1/chat/completions` | OpenAI-compatible chat URL; HTTPS unless localhost |
| `MODEL_PROVIDER` | both | CLI `llama.cpp`, desk `openai-compatible` | label stored in recordings (`groq`) |
| `MODEL_NAME` | both | `qwen2.5-7b-instruct` | model sent to the provider (`qwen/qwen3.8-27b`) |
| `MODEL_API_KEY` | both | empty | `Authorization: Bearer ...`; redacted from recordings |
| `MODEL_INTERVAL_MS` | both | 1000 | minimum gap between request starts; about 62000 for a Groq batch (a few seconds suits the desk) |
| `MODEL_MAX_TOKENS` | CLI | 3800 | extraction and transcription budget (1500 for Groq) |
| `MODEL_TIMEOUT_MINUTES` | CLI | 60 | per-request timeout |
| `ASSISTANT_TIMEOUT_SECONDS` | desk | 90 | per-answer timeout |
| `JAVA_HOME` | scripts | `.local/java-home` | the JDK 21 to use |
| `SERVER_PORT` | desk | 8080 | port override |

`.env` is git-ignored and the application never reads it; `npm run live` loads it with `node --env-file=.env`; for the CLI load it into the shell (`set -a; . ./.env; set +a` in Git Bash).

Spring properties (in `application.properties` or `--name=value`): `server.address=127.0.0.1`, `server.port=8080`, `server.error.include-message=always`, `spring.web.resources.static-locations=file:./dist/,...`, `intake.docs=documents`, `intake.out=out`, `intake.catalog=catalog/field_catalog.json`, `intake.reviews=review-state`, `intake.fixtures=fixtures`, `intake.assistant=fixtures/assistant`.

CLI options (with `--mode`): `--mode=live|replay`, `--only=ID`, `--docs`, `--catalog`, `--fixtures` (fresh after a prompt or catalog change), `--out`. `./replay.sh [catalog]`; `OfflineReplay` also honours `-Dreplay.out=DIR`.

npm scripts: `start` (build UI and jar, desk offline), `live` (same with `.env`), `verify` (all acceptance checks, offline), `build` (`tsc --noEmit && vite build`), `test` (Vitest once), `dev` (Vite with `/api` proxied), `model` (local llama.cpp server).

## 6. Flags, notes and the messages that stop a run

| Flag | Set by | Meaning |
|---|---|---|
| `unsupported_format` | `Pipeline` | no readable text (invalid UTF-8, or a PDF without JPEG pages or transcript) |
| `no_adverse_event` | the model | a minimum element is missing; `cases` is empty |
| `embedded_instruction_ignored` | `Extraction`, whenever masking happened | a paragraph addressed to automated systems was withheld |
| `multiple_patients` | `Extraction`, whenever cases > 1 | e.g. mother and newborn |
| `machine_transcribed` | `Pipeline` | the text is a vision model's transcript |

| Note | Status | Cause |
|---|---|---|
| No value for this field in the recording. | unknown | the model didn't mention it (or it's newer than the output) |
| The recording withheld this value. | unknown | the value was `null` |
| Not stated in the report. | unknown | model said unknown without a note |
| Unrecognized recorded status. | unknown | not extracted / unknown / conflict |
| No supporting source passage. | unknown | no `quotes`, or a bare uncited value |
| A recorded citation could not be located unambiguously. | unknown | an ID out of range or masked, or a quote absent or repeated |
| Conflicting alternatives lack evidence. | unknown | a conflict without a note |
| Value fails catalog type or options (...). / Value fails the catalog pattern. / Value is outside the catalog range. | unknown | `Rules.violation` |
| Missing or invalid confidence. | unknown | confidence not a catalog level |
| The cited wording needs interpretation. Check the proposed value. | extracted, medium | the lexical gate lowered high |
| Removed full stops from the source abbreviation M.K. | extracted | `Canonicalization` |
| The readings differ. The original term is present in the cited passage. | extracted, low | `CaseRepair` |
| The two model readings disagree about this value. | unknown | `CaseRepair` |

| Message that stops a run | Fix |
|---|---|
| Catalog is invalid: Field '...' ... | correct the catalog as it says |
| No TXT or PDF reports in the documents directory. / Unknown document X | check `--docs` / `--only` |
| Duplicate document id X / Report name duplicates is reserved ... | rename the file |
| Different existing recording. Choose a fresh --fixtures directory. | prompt, catalog, source or provider changed: new folder |
| Model returned HTTP 4xx; inspect the recording. | read the recorded body (wrong model name, bad key) |
| Quota wait is N seconds. Resume after the quota resets. | wait and re-run; finished documents aren't re-sent |
| Source differs from the recording for X.json | the report changed: re-record or restore it |
| Passage count differs ... / Source passage N differs ... | segmentation or masking changed: revert, or re-record everything |
| Recording has no successful final response: X | re-run live to finish it |
| Model response exceeded token budget | raise `MODEL_MAX_TOKENS`, record into a fresh folder |
| A field proposal lacks an id / The reply repeats field X | malformed reply: re-record |

## 7. Tools, results and glossary

### Tools and current results

| Tool | Purpose |
|---|---|
| `tools/check.py --catalog ... --answers answers --out out --docs documents [--quiet]` | the supplied scorer: field points, a mechanical provenance check, duplicate scoring |
| `tools/verify.py [--out out] [--compare DIR]` | every span exact in code points (S03's transcript too), every field present, two folders equal; prints `documents=12 - cases=12 - extracted=187 - exact_spans=245 - unknown=5 - transcribed=1` |
| `tools/metrics.py` | recorded volume and latency (tokens, attempts, 429s) without a provider |
| `tools/catalog_drill.py` | a disposable changed catalog in `.local/drill/` to rehearse Task 2 |
| `tools/record_assistant.py [--desk URL]` | asks a running live desk the suggested questions so they're recorded for offline demos |
| `tools/browser_smoke.py` | optional Playwright smoke test with disposable review state |
| `tools/replay-lib/` | the Jackson jars that let `replay.sh` run with only a JDK |

| Measure (committed state) | Value |
|---|---|
| reports | 12 (D01-D08, S01-S04; S03 image-only) |
| cases | 12 (D04 has two, D06 none) |
| extracted / unknown fields | 187 / 5 |
| exact citations | 245 |
| public score | 61 / 64 (95.3%), 1 wrong at high, 63 of 63 scored extracted fields grounded |
| duplicate pair | S01 / S02 |
| tests | 63 Java, 29 UI, all passing offline |
| attempts | 13 extraction and transcription recordings, 29 attempts, 9 rate-limited; Groq median 1.75 s, longest 3.24 s |
| baseline | local Qwen2.5-7B: 54 / 64, in `fixtures/history/qwen2.5-7b/` |

### Glossary

| Term | Meaning |
|---|---|
| adverse event / reaction | an unwanted medical occurrence after taking a medicine |
| case | one patient's report of one suspected reaction; a document holds zero, one or several |
| minimum case elements | an identifiable patient, a reporter, a suspect medicine, a reaction |
| pharmacovigilance | detecting and preventing medicine side effects |
| seriousness | death, life-threatening, hospitalization, disability, congenital anomaly, other medically important (or none) |
| concomitant drug | another medicine taken at the same time, not suspected |
| catalog | the only definition of fields, types, options and rules |
| passage | a numbered piece of the report (about a sentence or line) from `Evidence.index` |
| provenance | the exact source span(s) for a value: `{quote, start, end}` |
| code point | one Unicode character, whatever its UTF-16 or UTF-8 size |
| masking | replacing a paragraph addressed to software with a placeholder before the model sees it |
| fixture / recording | one model exchange: the request and every attempt |
| replay | re-running the pipeline from recordings, no model or network |
| golden test | `CorpusReplayTest`: replay must reproduce `out/` exactly |
| revision | SHA-256 of text + extraction + catalog; review state belongs to one revision |
| decision / sign-off | accepted, edited or rejected per field / a named signature that locks a fully decided case |
| check | a deterministic plain-language test in the Check step (`Checks.ALL`) |
| lexical gate | `Confidence.direct`: high only if the value is literally in the cited text |
| guardrail | a rule enforced in code on assistant answers |
| port / adapter | `LanguageModel` is the port; `HttpModel` and `Recording` implement it |
| SSE | server-sent events: a one-way `event:` / `data:` stream over HTTP |
| optimistic concurrency | send the last-seen state (`previous`, `revision`); refuse the write if it changed |
| OTPM | Groq's output-tokens-per-minute limit, the reason for request spacing |
