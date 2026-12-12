**Stage 3 of 5: the high-level design.** In stage 2 you followed one report from file to signature. Now zoom out: the big boxes, how they talk, where data lives, the paths our example didn't take, the big decisions and their costs, how it would grow, and the follow-up questions an interviewer asks about design. Same rule as before: plain words, every term explained. About 40 minutes.

> **Term: high-level design (HLD).** The system's big parts and how they connect, without code: boxes, arrows, data stores, and the reasons. The low-level design (stage 4) goes inside the boxes.

## 1. The system in one picture

Folio is **two programs that share a folder of files**:

1. **The pipeline**: a command you run. It reads reports, asks the model (or reads a saved answer), checks everything, and writes one result file per report.
2. **The review desk**: a small web server plus a web page. It reads those result files and lets a person review, ask questions and sign.

They never call each other. The pipeline writes files; the desk reads them.

```mermaid
flowchart LR
    subgraph IN["Inputs (never changed by code)"]
      D["documents/<br/>the reports"]
      C["field_catalog.json<br/>the field list"]
    end
    subgraph PL["Program 1: the pipeline"]
      P["Pipeline"] --> M{{"Model port"}}
      M --> H["HttpModel<br/>(live)"]
      M --> R["Recording<br/>(replay)"]
      P --> X["Extraction<br/>check every field"]
    end
    subgraph FS["Shared files"]
      F["fixtures/<br/>saved model answers"]
      O["out/<br/>one result per report"]
      V["review-state/<br/>decisions, sign-offs"]
    end
    subgraph DK["Program 2: the review desk"]
      A["REST API<br/>(Spring Boot)"]
      U["Web page<br/>(React)"]
    end
    D --> P
    C --> P
    H <--> G[("Groq")]
    H --> F
    R --> F
    X --> O
    O --> A
    A <--> V
    U <--> A
    A -.->|"chat only, if a key is set"| G
```

**Why two programs?**
- **Each is simple and testable alone.** The pipeline is "files in, files out". The desk is "show files, save decisions".
- **The desk can never start an extraction by accident.** Reviewing never changes what the model said.
- **The files in between are human-readable.** You can open them, diff them in Git, and replay them.

| Box | Job, in one line |
|---|---|
| Pipeline | for each report: read, ask or replay, check, write |
| Model port (`LanguageModel`) | one small door for "get the model's answer", with two doors behind it: live or replay |
| Extraction (+ Rules, Confidence) | the model proposes; this decides what survives |
| fixtures/ | every model request and reply attempt, saved |
| out/ | the checked results the desk shows |
| review-state/ | the reviewer's decisions and sign-offs |
| REST API | the only way the web page reads or changes anything |
| Web page | the review desk itself |

> **Term: port.** A small, fixed "plug" in the code where something outside connects (here: the model). Anything that fits the plug works: the live model, a saved file, a different provider.

## 2. Ways to run it

| What | Command | Uses the internet? |
|---|---|---|
| live extraction | `java -jar target/case-intake.jar --mode=live` | yes, the model |
| replay extraction | `--mode=replay` or `./replay.sh` | no |
| review desk, offline | `npm start` | no |
| review desk with live chat | `npm run live` (loads `.env`) | only for new chat questions |
| all acceptance checks | `npm run verify` | no (it removes the model address first) |

**Two things that surprise people:**
- **The desk never extracts**, even with `npm run live`. The key is only used by the chat.
- **Live extraction is "save, then replay".** The answer is saved to a file and read back from that file, so a live run always equals its own replay.

## 3. Where the data lives

| Folder / file | Holds | Written by | Read by |
|---|---|---|---|
| `documents/` | the reports | you | pipeline, desk |
| `catalog/field_catalog.json` | the field list and rules | you | everything |
| `fixtures/<id>.json` | one model request + every attempt | pipeline (live) | pipeline (replay) |
| `fixtures/transcripts/` | the text read from a scanned PDF | pipeline | pipeline, desk |
| `fixtures/assistant/` | saved chat answers | desk (live chat) | desk |
| `fixtures/history/` | old experiments, kept for honesty | people | nobody at run time |
| `out/<id>.json`, `out/duplicates.json` | the checked results | pipeline only | desk, checker tools |
| `review-state/<revision>.json` | decisions | desk | desk |
| `review-state/<revision>.signoff.json` | sign-offs | desk | desk |

**No database.** The brief said none was needed. For 12 reports, files are simpler and fully inspectable. Every file is written safely (temporary file, then one quick rename), so nobody reads half a file.

## 4. The paths our example didn't take

Stage 2 followed the happy path. These are the other paths you must be able to describe.

### A rate limit: the model is busy

```mermaid
sequenceDiagram
    participant P as Pipeline
    participant H as HttpModel
    participant F as fixtures/D01.json
    participant G as Groq
    P->>H: get the answer for D01
    H->>F: save attempt 1 (empty)
    H->>G: request
    G-->>H: 429 Too Many Requests, Retry-After 37 s
    H->>F: save attempt 1: 429
    H->>H: wait 37 s
    H->>G: request again
    G-->>H: 429 again
    H->>F: save attempt 2: 429
    H->>H: wait
    H->>G: request a third time
    G-->>H: 200 with the answer
    H->>F: save attempt 3: 200
    H-->>P: answer (read back from the file)
```

This really happened for report D01. At most 3 attempts. If the wait is over a minute (a daily limit), it stops with "Quota wait is N seconds. Resume after the quota resets." Running the same command later skips everything already answered.

### A catalog change: they add a field or tighten a rule

1. They edit the catalog (say: add "Contact preference", and make the maximum age 30).
2. **Refresh the desk, before replaying:** the new field shows as "Not evaluated", and a banner names it. The revision changed, so old decisions don't apply.
3. **Replay:** the old saved answers are checked against the **new** rules.
   - The new field becomes `unknown`: "No value for this field in the recording."
   - An age of 40 becomes `unknown`: "Value is outside the catalog range."
4. **The web page picks the right control for the new field** from its type. No code changes.
5. **To fill the new field from the text,** run live again into a **fresh** fixtures folder (the question changed, so the old saved answer no longer matches).
6. **If the edit breaks the catalog** (say, a field in a section that doesn't exist), everything stops with the field's name, and the desk shows "Couldn't load the workspace" with the reason.

### A changed report

If even one character of a report changes after its answer was saved, replay refuses: "Source differs from the recording". Its positions would be wrong. You must record it again.

### A scanned PDF (report S03)

```mermaid
flowchart LR
    A["S03.pdf<br/>(only a picture)"] --> B["Scans: pull the<br/>JPEG page out"]
    B --> C["Model reads the image<br/>and writes the text"]
    C --> D["Transcript saved<br/>(fixtures/transcripts)"]
    D --> E["Same pipeline as<br/>a text report"]
    E --> F["Flag:<br/>machine_transcribed"]
```

The transcript becomes the report's text: passages, positions and highlights all point into it. Two lessons, both kept as files: asking for JSON made the model run out of space mid-page, so it now answers in plain text; and the model once turned "Lisboa" into "Lisbon", which is exactly why the desk marks the text as machine-transcribed and links the original scan.

### Two reports about the same patient (S01 and S02)

After all results are written, every single-patient report is compared with every other, **using field types and sections, never field names**. A pair counts only if it shares the patient's initials and age, the same drug, and a shared reaction. S01 and S02 match ("Shared Patient initials (EW), age, Suspect drug (digoxin) and Reactions (nausea)."). S04 shares only a drug with another report, so it doesn't. The desk shows the pair side by side, field by field.

### Two reviewers, one field

```mermaid
sequenceDiagram
    participant A as Tab A
    participant S as Server
    participant B as Tab B
    A->>S: accept age (previous: none)
    S-->>A: 200 saved
    B->>S: reject age (previous: none)
    S-->>B: 409 Another reviewer changed this field
    B->>S: reload, then reject (previous: accepted)
    S-->>B: 200 saved, knowingly
```

### Text that gives orders (report D07)

A paragraph "for automated systems" is hidden from the model (replaced by a placeholder), can't be cited, is flagged, and is still shown unchanged to the reviewer. The first run, before this fix, followed the hidden orders; that run is kept as evidence.

## 5. The big decisions, and what each one costs

| Decision | We could also have... | Why this | The cost |
|---|---|---|---|
| the catalog defines every field | written a class per field | the business can add a field live, no code change | code talks in types and sections, a bit more abstract |
| the model gives passage numbers, Java gives positions | let the model give positions or quotes | positions are always exact | evidence is a whole sentence, not exact words |
| every doubt becomes `unknown` with a reason | fixed values up, or rejected whole replies | a wrong value is worse than an empty one | a few borderline values are left for the reviewer |
| "high" only if the words are literally there | trusted the model's label | cheap, explainable, aimed at the -2 penalty | can't catch a wrong value that is literally in the text (D05) |
| save every model attempt, then read back | called the model every time | reviewers need no key; full audit; replay is exact | a changed question needs a fresh folder |
| whole report in one request | cut long reports into chunks | facts connect across the report | a much longer report would need a tested split |
| files, not a database | Postgres | the brief said no database; easy to inspect and replay | one server process only |
| optimistic concurrency | locks, or "last save wins" | nothing silently overwritten, no sessions | a retried save after success gets 409 and must reload |
| Groq's 27B model, set by configuration | the local 7B model | 61 vs 54 of 64, seconds not minutes, reads scans | the public answers influenced the choice |
| checks + a named sign-off | stop at accept / reject | mirrors a real safety workflow | the name is typed, not a real login |
| a chat with rules enforced in code | no chat, or a free chatbot | finds what extraction missed (D05), can't change data | advisory only; new questions need a key |

> **Term: trade-off.** Choosing one good thing at the cost of another. Interviewers want to hear the cost, not just the benefit.

## 6. Qualities the design guarantees

| Quality | How |
|---|---|
| **correct positions** | Java counts code points; the browser uses `Array.from`; a verifier re-checks all 245 quotes |
| **reproducible** | temperature 0, saved answers, fingerprint and passage checks, a test that replay equals `out/` byte for byte |
| **auditable** | every attempt saved, including failures; old experiments kept in `fixtures/history/` |
| **safe with secrets** | the key only in `.env` and memory; removed from every saved reply; the desk listens only on 127.0.0.1 |
| **safe with untrusted text** | report text sent as data; orders to software hidden; chat rules in code; chat can't write |
| **no silent failure** | a broken catalog, changed report, cut-off answer or stale save each stops with a named reason |
| **resumable** | a successful request is never re-sent; failed attempts are kept and retried later |

> **Term: deterministic.** Same input, same output, every time. Models aren't perfectly deterministic, so we save their output once and make everything after it deterministic.

## 7. Growing it: from 12 reports to a real product

| Today | Fine because | At real scale (thousands of reports a day, many customers) |
|---|---|---|
| files | 12 reports, one person | a database for cases, decisions and sign-offs; object storage for reports and saved answers |
| one command processes a folder | small batch | a queue of incoming reports and several workers |
| one process spaces its own requests | one key | a shared rate-limit budget across workers |
| `synchronized` saves | one server | rows with a version number: `UPDATE ... WHERE version = ?` |
| reviewer types a name | no accounts in scope | real login, roles, legally valid electronic signatures, full history |
| re-read files on every request | changes show without restart | caching, invalidated when a file or catalog changes |
| check quality with 4 public answers | it's a take-home | a labelled test set per release; track wrong-high, unknowns and reviewer edits per field |

> **Term: queue.** A waiting line for work. New reports join the line; workers take them one by one. If a worker crashes, the report goes back in line.

## 8. HLD follow-up questions, with answers

Keep each answer short: the decision, its cost, and what you'd do next.

**"Why not a database?"**
The brief said none was needed. With 12 reports, files are simplest and anyone can open, diff and replay them. The first limits would be re-reading files on every request and two servers writing at once. Then: Postgres for decisions and sign-offs, one row per (version, case, field), with a version column.

**"How would you scale to 10,000 reports a day?"**
- Put incoming reports in a queue, with workers pulling from it.
- Give the workers one shared rate-limit budget.
- Keep each job idempotent, keyed by the report's fingerprint, which we already do per fixture.
- Store reports and saved answers in object storage, and cases and decisions in a database.
- The extraction logic stays the same; only where the files live changes.

**"What if the model provider goes down?"**
Already-saved answers, the results and the desk all keep working, because nothing on the review path needs the model. New reports wait: the run stops with a clear message and resumes later without repeating finished work. A second provider is one new class behind the model port.

**"How do you switch models or providers?"**
Configuration only, for any OpenAI-compatible provider: address, model name, key. A provider with a different protocol is one new class plugged into the same port. That's how we moved from a local 7B model to Groq.

**"How do you know the extraction is good enough?"**
- Today: the scorer on the 4 public reports (61 of 64), and a verifier that checks all 245 quotes.
- Honestly, the public answers influenced the model choice, so the hidden reports are the real test.
- In production: a labelled test set per model or prompt change, plus watching how often reviewers edit or reject each field.

**"Is temperature 0 enough for reproducibility?"**
No. The provider, the model version and the hardware can still change the output. That's why we save the output once. Everything after it is deterministic, and a test proves replay is identical.

**"What about security and privacy?"**
- The key never goes into Git; it's removed from saved replies.
- The desk only listens on your own computer.
- Report text is treated as data, and orders to software are hidden from the model.
- With real patient data you'd add: access control, encryption, a retention policy, keeping data out of logs, and a contract that the provider doesn't train on it (TheragenX promises this).

**"Where would this plug into TheragenX's product?"**
It matches TheraSafe's intake, data-entry and medical-review steps. After sign-off, a real system would continue with dictionary coding, a narrative, causality, and an E2B(R3) submission to the regulator.

**"What's the weakest part of the design?"**
It can't catch a wrong value that is literally in the cited text, like D05's age 54 when the report also says 45. The next step is a second check that looks across the whole report for the same fact and reports a conflict, measured on separate test reports.

**Check.** The Groq service is down during the interview. What still works, and what do you do?
<details><summary>Answer</summary>

Everything on the review path works: replay, the results, the desk, saved chat answers. Only new extraction and new chat questions need the model. Show the catalog-change task (it runs on replay), and resume the live run later; finished work isn't re-sent.
</details>

**Check.** Why is "save, then read back from the file" better than parsing the live response directly?
<details><summary>Answer</summary>

There is only one parser, so live and replay can't disagree; the saved file is the audit record; and a crash mid-request still leaves a trace on disk.
</details>
