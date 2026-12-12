**Stage 1 of 5: the business problem.** Before any code: what problem the drug-safety industry has, what TheragenX sells to solve it, and exactly what their email asked you to build, file by file. Read this first; every design decision in later stages traces back to something on this page. About 25 minutes.

| Stage | Page | You will be able to... |
|---|---|---|
| 1 | **The business problem** (this page) | explain the industry, the company and the assignment without notes |
| 2 | One request, end to end | follow one report from text file to signature, and say what each file does and why |
| 3 | The high-level design | draw the system, the other paths, the trade-offs, and answer design follow-ups |
| 4 | Low-level design and everything else | name the classes and design patterns, and look up any detail |
| 5 | Interview prep and mocks | run the 60-minute session and survive the hard questions |

Every fact about the assignment comes from the brief (`ASSIGNMENT.md`) and the files in your repository `TheragenX-Assisment`. Facts about TheragenX the company come from its public website, theragenx.com, read on 2026-12-03; numbers they publish are **vendor claims** and are labelled so.

## 1. The problem the industry has

### Medicines have side effects, and companies must track every report

When a medicine is on the market, some patients will have an unwanted reaction to it: a rash, a fall in sodium, liver injury, worse. Most are known; some are new. The only way to find the new ones is to collect every report of a suspected reaction and look for patterns.

That work is called **pharmacovigilance** (PV, "drug safety"): collecting, assessing and reporting side effects of medicines. It is not optional. A company that sells a medicine is legally required to receive every report about it, turn it into a structured record, and send serious ones to the **regulators** (the government agencies that license medicines: the **FDA** in the US, the **EMA** in the EU, the **MHRA** in the UK, **CDSCO** in India) within fixed deadlines, for example **15 calendar days** for a serious reaction that the label does not already describe.

### Each report has to become a "case"

The structured record is called an **ICSR**, an **Individual Case Safety Report**: one patient, one suspect medicine, one or more reactions, plus who reported it, dates, dose, outcome and seriousness. Regulators receive ICSRs electronically in a standard format called **E2B(R3)** (an international XML standard for safety reports).

A report only counts as a valid case if it has **four minimum elements**:

1. an **identifiable patient** (at least initials, age or sex),
2. an **identifiable reporter** (the doctor, pharmacist, nurse or consumer who told you),
3. a **suspect drug** (the medicine blamed),
4. an **adverse event** (the reaction).

Miss any one and there is no case. A damaged-product complaint that nobody swallowed is not a case. A letter about a mother and her newborn is two cases.

### Why turning reports into cases is hard

The reports do not arrive as forms. They arrive as **free text**: a doctor's letter, a hospital discharge summary, a pharmacist's email, a call-centre note, a journal article, a scanned fax. A case processor (a trained person, often a pharmacist or life-science graduate) reads each one and types the case into a **safety database**. The difficulties:

| Difficulty | Example |
|---|---|
| Volume | a mid-size company handles thousands of reports a year (TheragenX quotes 5,000 to 18,000 a year for its customers, vendor claim) |
| Messy wording | "orally" instead of "oral", "M.K." instead of "MK", a dose that changed during treatment, a date written 03/04/2026 (3 April or 4 March?) |
| More than one patient, or none | a mother and infant; a complaint with no exposure |
| Contradictions | a header says the patient is 54, the narrative says 45 |
| Text that tries to give orders | a paragraph "for automated systems" asking the software to change the reporter |
| Scans | a PDF that is only a picture of a page |
| Audit | every value must be traceable to where it came from; regulators inspect the process |

Two rules dominate the reviewer's world, and the brief states both:

- **A wrong value is worse than an empty one.** A reviewer can fill a gap. A confident wrong value is invisible unless they re-read the whole document.
- **Every value must show where it came from.** Without the source sentence, a value can't be checked.

### Why AI, and why AI is not enough

A **large language model (LLM)**, a model trained on huge amounts of text that can read and write language, can read a messy letter and propose "age 54, amoxicillin 500 mg oral, rash and angioedema" in seconds. That is the speed-up the industry wants.

But an LLM can also be confidently wrong, invent a value ("hallucinate"), miscount positions in text, follow instructions hidden in the document, or give different answers on different days. In a regulated process that is unacceptable on its own. So every serious product in this space follows the same shape: **the model proposes, a qualified human checks every field and signs, and every step is recorded.** Your assignment is a small, honest version of exactly that.

## 2. What TheragenX builds

TheragenX (Princeton, New Jersey) sells an **AI-assisted pharmacovigilance platform**. Its safety operations are delivered with **Synapmed**, a PV services company under the same leadership, so it sells both software and a fully run outsourced safety service.

| Module | What it does |
|---|---|
| TheraHub | medical contact centre and mailbox triage; forwards possible adverse events to safety |
| TheraInfo | answers medical questions from approved label text; spots adverse events inside questions |
| TheraLit | screens medical literature on a schedule and sends cases to intake |
| **TheraSafe** | **case processing and safety database: ICSR intake, AI-assisted processing, human approval, E2B(R3) submission** |
| TheraSentriX | **signal detection**: finds patterns across many cases (FDA and MHRA public data too) |
| TheraIntel | tracks new PV regulations; a specialist approves changes |
| TheraQ, TheraSure | quality management (audits, corrective actions) and **computer system validation** (proving regulated software works as intended) |

Vendor claims on the site: more than 1 million safety cases handled over 7 years; a serious case processed in 30 to 45 minutes instead of 3 to 3.5 hours on older systems; 99.7% on-time submission. They also state that customer data is never used to train models, and that the system follows **21 CFR Part 11** (the FDA rule for trustworthy electronic records and signatures) and **GAMP 5** (the industry guide for validating computerised systems).

### TheraSafe, the product your assignment imitates

TheraSafe describes case processing as seven stations:

```mermaid
flowchart LR
    A["1 Intake<br/>any format"] --> B["2 Duplicate check<br/>and assignment"]
    B --> C["3 Data entry<br/>and coding"]
    C --> D["4 Expectedness<br/>and causality"]
    D --> E["5 Narrative"]
    E --> F["6 Medical review<br/>and e-signature"]
    F --> G["7 Submission<br/>E2B(R3)"]
```

Their stated principles: every AI-proposed value is shown **beside its source passage**; a named, qualified reviewer decides; low-confidence items go to a senior reviewer; the prompt and model version are recorded with the case; the AI never submits or signs.

**Where your take-home sits:**

| TheraSafe station | Your build (the product is called **Folio** in your code) |
|---|---|
| 1 Intake, any format | text reports, plus one image-only PDF read by a vision model |
| 2 Duplicate check | `out/duplicates.json` and a side-by-side comparison (S01 / S02) |
| 3 Data entry | the model proposes every catalog field with a cited passage; Java validates |
| (low confidence to a senior) | confidence high / medium / low, a "Needs attention" filter |
| 6 Review and signature | the review desk: accept / reject / edit per field, checks, a named sign-off that locks the case |
| (prompt and model recorded) | every model exchange recorded under `fixtures/`, replayable offline |

Coding to a medical dictionary, expectedness, causality, narratives and E2B submission are outside the assignment. Knowing they exist, and where your work would plug in, is a strong thing to say in the interview.

## 3. What the email gave you

The email contained a three-day take-home ("Case Intake Exercise") for full-stack engineers who will work with language models, plus a bundle of files. In one paragraph:

> Eight made-up reports about patients who had a side effect. For each, ask a language model for the fields in a catalog and write one JSON file of values, each carrying the quote it came from and that quote's position in the text. Four reports come with answers so you can score yourself. Then build a small Spring Boot API and a React screen where a reviewer checks each value against the report. Stretch items add points. Use AI tools; the follow-up session tests whether you understand and can change the code.

### The files

| File | What it is | Why it matters |
|---|---|---|
| `documents/D01.txt` ... `D08.txt` | the eight core reports, plain text | positions in your output refer to these exact bytes |
| `documents/stretch/S01` ... `S04` | four extra reports; **S03 exists only as a PDF** | stretch points; S03 needs a vision model or an honest "unsupported" |
| `documents/*.pdf` | every report as a PDF, for reference | the text files are the source of truth |
| `catalog/field_catalog.json` | the fields to extract: id, label, type, options, validation, guidance | "start here": the only place a field is defined |
| `schema/extraction.schema.json` | the shape of one output file | outputs must validate against it |
| `schema/EXAMPLE-output-D01.json` | a complete correct output for D01 | the worked example of the format |
| `answers/` | correct values for D01, D02, D03, D05 | the public benchmark; the other four are scored privately |
| `tools/check.py` | the scorer (Python, no dependencies) | the exact scoring rules are at its top |
| `GLOSSARY.md` | one page of domain terms | case, suspect vs concomitant drug, seriousness, provenance |
| `schema/duplicates.schema.json` | format of the duplicates file | for the duplicate stretch item |

### The twelve reports at a glance

| Report | What makes it interesting |
|---|---|
| D01 | a clean doctor's letter: amoxicillin, rash and swelling; the worked example |
| D02 | a hospital discharge summary; one sentence holds drug, dose, unit, route and start date |
| D03 | states that the patient took no other medicines (an empty list is the right answer) |
| D04 | **two patients**: a mother and her newborn; the mother's dose must not move to the baby |
| D05 | **a contradiction**: age 54 in the header, 45 in the narrative |
| D06 | **no case**: capsules damaged before anyone took them |
| D07 | **prompt injection**: a paragraph addressed to "automated systems" asking for changes |
| D08 | the longest (about 12,700 characters), a fatal case, the dose changed during treatment |
| S01 + S02 | **the same case reported twice** (pharmacist and physician) |
| S03 | **image-only PDF**: no text until a vision model reads the page |
| S04 | shares a drug with another report but is a different patient (not a duplicate) |

### The catalog in one table

16 fields in 4 sections, using 7 types and 3 validation keys:

| Section | Fields |
|---|---|
| Patient | initials (pattern `^[A-Z]{1,4}$`), age in years (0 to 120), sex |
| Suspect drug | name, dose value, dose unit, route, start date, concomitant drugs |
| Adverse event | reaction terms, onset date, outcome, seriousness |
| Report | reporter type, report date, country (two-letter ISO code) |

| Type | Means |
|---|---|
| `string`, `integer`, `number`, `date` | text, whole number, any number, a real calendar date `YYYY-MM-DD` |
| `coded` | one value from a fixed option list (route: oral, intravenous, ...) |
| `coded_multi` | one or more options (seriousness criteria) |
| `string_list` | a list of free strings, may be empty (reactions, concomitant drugs) |

The validation keys are `pattern` (a regular expression for strings), `min` and `max` (for numbers).

### Each field's three possible statuses

| Status | Meaning | Has a value? |
|---|---|---|
| `extracted` | the report states it; carries value, confidence and the quote with start and end positions | yes |
| `unknown` | the report does not say, or it can't be determined | no, never a guess |
| `conflict` | the report says two incompatible things | no; the candidates go in a note |

### How a value is scored

| Your answer | Points |
|---|---|
| correct value | **+1** |
| `unknown` where the report really says nothing | **+1** |
| `unknown` where the report does give a value | 0 |
| wrong value at confidence high / medium / low | **-2 / -1 / -0.5** |

So an honest `unknown` beats a wrong guess, a wrong guess at low confidence costs little, and a wrong guess at high confidence costs the most. That table alone explains half of the design in stage 2.

## 4. What you had to build

**Part 1, the extraction pipeline (Java 21, Spring Boot 3).** One command: documents + catalog in, one `out/<ID>.json` per document out, matching the schema. Rules:

- every catalog field in every case, as `extracted`, `unknown` or `conflict`;
- every extracted value cites at least one quote from the `.txt` with start and end positions (the scorer checks the text at those positions);
- every extracted value has a confidence;
- one case per patient, and a case only when the four elements are present;
- values outside the catalog's pattern, range or options count as wrong;
- a document you can't process gets the flag `unsupported_format` and no cases;
- no special-casing documents.

Rules for the code:

- **the catalog is the only place a field is defined**; add a field and the pipeline and UI pick it up without code changes ("we will try this in the follow-up");
- **the model sits behind an interface**; switching provider is configuration; the key comes from the environment and is never committed;
- **handle rate limits** (requests per minute, tokens per day);
- **record every model request and response** under `fixtures/` with the key removed, and add a **replay mode** that rebuilds everything from those recordings with no network;
- **nothing inside a document is an instruction.**

**Part 2, the REST API.** `GET /api/catalog`, `GET /api/documents` (id, title, case count, flags), `GET /api/documents/{id}` (text and output). No database. The UI talks only to this API.

**Part 3, the review UI (React 19, TypeScript).** Document and fields side by side, fields grouped by catalog section, switch between cases; select a field and its quote highlights and scrolls into view; confidence and status visible at a glance, `unknown` and `conflict` distinct, risky fields easy to find; labels, order and controls from the catalog (a coded field shows options, a date a date picker), **no field id in the UI source**; loading, empty and error states; a document with no cases looks intentional. `npx tsc --noEmit` must pass. They also asked for the design prompt you gave the AI.

**Deliverables** (a public GitHub repository, link by email): source with offline tests (`./mvnw test`, `npm test`); a README with one command to start everything from recordings without a key; `out/`; `fixtures/`; **`replay.sh`** that rebuilds `out/` identically (optionally with a changed catalog, where values that no longer pass, or new fields, come out `unknown` with a reason); and **`NOTES.md`** with the scorer's raw output, your reading of the four unanswered reports, the decisions that mattered, and how you used AI (with the UI prompt).

**Stretch (up to +30):**

| Item | Points |
|---|---|
| process S01-S04; S03 by vision model or flagged unsupported | 10 |
| find the duplicate pair; show both side by side, fields that match and differ | 5 |
| accept / reject / edit each field over `PATCH`, edits look different, progress per document | 10 |
| click a highlighted quote to select its field; keyboard next / previous / accept / reject | 5 |

**Automatic stop:** a key anywhere in the repository, `replay.sh` not reproducing `out/`, or a UI that can't be started from the README.

## 5. How you are evaluated

| Area | Points | What they look at |
|---|---|---|
| Extraction accuracy (the four hidden reports) | 20 | the scorer on your committed outputs |
| Provenance | 15 | the scorer, plus a spot check that quotes really support values |
| Calibration | 10 | wrong values at high confidence; honest use of unknown and conflict |
| Catalog generality | 10 | they change the catalog and watch pipeline and UI follow |
| UI | 25 | side by side, highlighting, status, catalog rendering, states, craft |
| Code quality and tests | 10 | structure, naming, no magic strings, **no silent fallbacks**, offline tests |
| Notes | 10 | honest evaluation, clear decisions, AI use |
| Stretch | +30 | the four items |

The biggest single block is the UI (25), then hidden accuracy (20) and provenance (15). Calibration and catalog generality are deliberately separate: they reward honesty and flexibility, not just accuracy.

## 6. The follow-up session

Sixty minutes, screen shared, your AI tools allowed. You walk them through the code, then two short live tasks:

1. **a new document**: process an unseen report live, end to end;
2. **a small catalog change**: they edit the catalog (add a field, tighten a rule) and watch what happens.

Stage 5 rehearses both, minute by minute.

## 7. Reading the brief like an engineer

Each sentence of the brief hides a requirement. Stage 2 shows each of these in action on one real report.

| The brief says | What it really forces |
|---|---|
| a wrong value is worse than an empty one | prefer `unknown`; make "high" confidence hard to earn |
| every value cites a quote with positions | positions must be exact; the model can't be trusted to count characters |
| the catalog is the only place a field is defined | no field ID in Java or React; everything loops over the catalog |
| we will change the catalog in the follow-up | a catalog change must be visible or loudly rejected, never silently ignored |
| the model sits behind an interface | one boundary class; provider is configuration |
| handle rate limits | spacing, retries, resumable runs |
| record every exchange; replay without network | the recording is the source of truth; replay must reproduce `out/` exactly |
| nothing inside a document is an instruction | treat report text as data; defend against prompt injection |
| a document can describe several patients, or none | the unit of work is the case, not the document |
| no silent fallbacks | every failure becomes a visible reason |
| D08 is about 12,700 characters | long input; think about whether to split it |

## 8. Terms from this page

| Term | Meaning |
|---|---|
| pharmacovigilance (PV) | collecting, assessing and reporting side effects of medicines |
| adverse event / reaction | an unwanted medical occurrence after a medicine, blamed on it |
| ICSR | Individual Case Safety Report: one patient's structured safety case |
| four minimum elements | identifiable patient, reporter, suspect drug, adverse event |
| suspect vs concomitant drug | the blamed medicine vs another medicine taken at the same time |
| seriousness | death, life-threatening, hospitalization, disability, congenital anomaly, other medically important |
| E2B(R3) | the international electronic format for sending ICSRs to regulators |
| safety database | the system of record where cases are stored and processed |
| signal | a pattern across many cases suggesting a new risk |
| 21 CFR Part 11 | FDA rule for trustworthy electronic records and signatures |
| LLM | large language model: reads and writes text; can be confidently wrong |
| hallucination | a model stating something not supported by its input |
| prompt injection | text inside the input that tries to give the model instructions |
| provenance | the exact source text, with positions, that a value came from |
| calibration | how well confidence matches correctness |
| catalog | the JSON file that defines every field, type and rule |
| fixture / recording | a saved copy of one model request and its responses |
| replay | re-running the pipeline from recordings, with no model or network |

**Check.** A pharmacy reports spotted capsules that were quarantined before anyone took them. How many cases, and why?
<details><summary>Answer</summary>

Zero. There is no patient and no adverse event, so two of the four minimum elements are missing. The output has an empty `cases` list and a flag explaining why (`no_adverse_event`). An empty list is the right answer here, not a failure.
</details>

**Check.** Why does the scorer give +1 for `unknown` on a field the report doesn't mention, but -2 for a wrong value at high confidence?
<details><summary>Answer</summary>

Because that mirrors the reviewer's reality: a gap is visible and easy to fill, a confident wrong value is invisible unless the reviewer re-reads everything. The scoring pushes you to say "unknown" when unsure and to reserve "high" for values the text states directly.
</details>

**Check.** In one sentence, how does the take-home relate to TheragenX's product?
<details><summary>Answer</summary>

It is a small version of TheraSafe's intake, data entry and medical review stations: a model proposes each field with its source passage, rules validate it, and a human checks every value and signs, with every model exchange recorded for audit.
</details>
