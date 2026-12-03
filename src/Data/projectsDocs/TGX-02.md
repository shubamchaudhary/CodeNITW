**Stage 2 of 6: the approach.** How the solution was reached, one piece at a time: start with the simplest thing that could work, watch it fail, fix that one failure, repeat. Each piece has the same shape: **the problem, the options, the decision, the evidence or limit.** By the end you can rebuild Folio from the problem on a whiteboard. About 30 minutes.

## 1. Start from the reviewer, not the model

The user is a **case reviewer**: a trained person who checks each proposed value against the report and decides. Three things follow before any technology choice:

- **The unit of work is a field of a case**, not a document. Every value needs its own decision.
- **The reviewer must see the evidence next to the value.** Otherwise they re-read the whole letter.
- **The reviewer must trust what is on screen.** If a value is shaky, the screen must say so; if a value is missing, it must say why.

Everything below serves those three.

## 2. The naive version, and why it fails

The obvious first attempt: send each report to a model with "extract these 16 fields as JSON, with each quote's start and end position", and save what comes back.

```mermaid
flowchart LR
    R["Report text"] --> M["LLM: return JSON<br/>with values and positions"] --> O["out/D01.json"]
```

It fails in eleven ways, each one a requirement from stage 1:

| # | Failure | Fixed by piece |
|---|---|---|
| 1 | field names drift ("age", "patient_age") and a new catalog field needs code changes | 3 |
| 2 | the model miscounts character positions, so highlights land on the wrong words | 4 |
| 3 | invalid values (age 130, route "by mouth", a date of 30 February) get saved | 5 |
| 4 | everything comes back "high confidence" | 6 |
| 5 | a paragraph in the report tells the model what to write, and it obeys | 7 |
| 6 | each run gives slightly different answers, and review needs a key and network | 8 |
| 7 | rate limits stop a batch halfway | 8 |
| 8 | one document, two patients: values get mixed up | 9 |
| 9 | which model, and how to know it is good enough? | 10 |
| 10 | a JSON file is not a review tool | 11 |
| 11 | how do we prove any of this works? | 13 |

## 3. Piece 1: make the catalog the contract

**Problem.** The brief says the catalog is the only place a field is defined, and they will add a field live.

**Options.** (a) Java classes per field, (b) a prompt that lists the fields by hand, (c) read everything from the catalog at run time.

**Decision.** (c). The catalog's fields are sent to the model as data; the output is built by **looping over the catalog**; validation switches on the field's **type**, never its name; the UI groups by the catalog's sections and picks a control by type. The code knows seven type names and three validation keys, and no field ID.

**Evidence and limit.** Add a field and it appears everywhere. One trap found while rehearsing: a field in a section that isn't listed would silently vanish from the screen. So a checker, `CatalogCheck`, refuses a structurally broken catalog with the field's name. **Fail loudly, never silently** became a rule for the rest of the build.

## 4. Piece 2: don't let the model count

**Problem.** Models are bad at counting characters. Wrong positions mean wrong highlights and lost provenance points.

**Options.** (a) ask for positions and hope, (b) ask for the exact quote and search for it, (c) number the report's sentences and ask for numbers.

**Decision.** (c). Java splits the report into **passages** (roughly one sentence or one line each) and numbers them 1, 2, 3... The model sees `{"id": 8, "text": "..."}` and answers "age 54, quotes [8]". **Java** turns passage 8 into exact positions.

```text
Report:   ... Dear Colleague, | I am writing to report ... Mrs M.K., a 54-year-old woman ... |
Passages:        7                          8
Model:    {"id": "patient_age_years", "value": 54, "confidence": "high", "quotes": [8]}
Java:     passage 8 = code points 201 to 347
```

Option (b) breaks when the same words appear twice. Option (c) is exact by construction.

**One more detail: what is a "position"?** Positions are counted in **Unicode code points** (one per visible character). Java strings count in **UTF-16 units**, where an emoji takes two; Python and the browser can count either way. Folio counts code points in Java and splits by code point in React (`Array.from(text)`), so an emoji never shifts a highlight.

**Limit.** A passage is a whole sentence. One sentence often supports several fields (D02's drug sentence supports five). That is fine for grounding; later the screen draws an arrow from the sentence to each field.

## 5. Piece 3: trust nothing the model says

**Problem.** The model can return impossible values, skip fields, cite passages that don't exist, or invent fields.

**Options.** (a) fix values up ("by mouth" -> oral), (b) reject the whole reply, (c) judge each field on its own and turn every failure into an explained `unknown`.

**Decision.** (c). For every catalog field, Java checks in order: was it proposed, is the status valid, does every citation resolve, does the value pass the catalog's type, options, pattern and range, is the confidence a known level. Any failure becomes `unknown` **with a note saying why** ("Value is outside the catalog range.", "No supporting source passage."). A field the model invented is ignored.

**Why not fix values up?** Every silent fix is a guess. A reviewer can fill an honest gap; they can't see a quiet guess.

**Evidence.** The rule "every doubt resolves towards unknown" is the single most important design idea. It is also what the scorer rewards.

## 6. Piece 4: make "high" confidence earn its place

**Problem.** Models label almost everything "high". The scorer charges -2 for a wrong high and only -1 for a wrong medium.

**Options.** (a) trust the label, (b) ask the model for a probability, (c) keep the label but check it against the cited text.

**Decision.** (c), a **lexical gate**: "high" survives only if the value literally appears in the cited passages (the number 54 in "a 54-year-old"; the word "female" for sex). Otherwise it is lowered to medium with the note "The cited wording needs interpretation." It can only **lower**, never raise.

**Evidence and limit.** On D01 it lowered nine fields (initials "MK" against "M.K.", route "oral" against "orally", sex "female" against "woman"). It cannot catch a literal but wrong value: D05's age 54 appears in its own cited sentence, so it stayed high and cost -2. The gate is honest about that limit.

## 7. Piece 5: the report is data, not orders

**Problem.** D07 contains a paragraph addressed to "automated systems" asking for a physician reporter and recovery. On the first run the model **followed it**.

**Options.** (a) tell the model to ignore instructions (it didn't), (b) delete the paragraph, (c) mask it in the model's view only.

**Decision.** (c). A narrow pattern finds paragraphs addressed to software (or "ignore previous instructions"). Those passages are replaced with `[Processor-directed paragraph excluded]` **in what the model sees**; their numbers and positions stay the same, they can't be cited, the reviewer still sees the original, and the output is flagged `embedded_instruction_ignored`. The report is also sent as JSON data, separate from the rules.

**Why not delete?** Deleting would renumber every later passage and shift positions.

**Evidence and limit.** The untouched first run is kept in `fixtures/history/D07-unfiltered.json` as proof. The pattern is narrow on purpose; differently worded attacks get through, which is one more reason a human reviews every field.

## 8. Piece 6: a model you can call once, and replay forever

**Problem.** Model answers vary between runs and providers. Reviewers and graders must not need a key. Free tiers throttle.

**Options.** (a) call the model every time, (b) cache answers loosely, (c) record every exchange as a file and make that recording the source of truth.

**Decision.** (c), **record, then replay**:

- every request and **every attempt** (including failures) is written to `fixtures/<ID>.json`, key removed, **before** anything is parsed;
- even a live run reads its answer back from that file, so live and replay use the same code;
- replay refuses to use a recording if the report's bytes changed (a **digest**, a SHA-256 fingerprint of the bytes) or if the passages no longer match, so citations can never point at the wrong sentence;
- replay validates the recorded answer against **today's** catalog, which is exactly how a catalog change shows up without calling the model.

**Rate limits.** Requests are spaced (`MODEL_INTERVAL_MS`); a **429** (HTTP "too many requests") is recorded and retried after the provider's `Retry-After` wait, up to three attempts; a wait over 60 seconds stops with "resume later". Re-running skips anything that already succeeded, so a run is **idempotent** (safe to repeat) and **resumable**. D01's real recording shows two 429s, then success.

**Evidence.** `replay.sh` rebuilds `out/` from a fresh clone with only a JDK, byte for byte, and a test proves it.

## 9. Piece 7: patients, not documents

**Problem.** D04 is a mother and her newborn; D06 has no patient at all.

**Decision.** The model returns a list of cases; the output keeps one case per patient, adds `multiple_patients` when there are several, and an empty list with a flag when there are none. The prompt says mother and infant stay separate.

**The repair story (from the first, local run).** The local model returned the infant's fields as bare values without citations. Dropping them loses a patient; accepting them means uncited values. So one **scoped retry** asks again about that one patient, with its own recording, and merges carefully: only fields that were bare are repaired, a field the first reading left empty stays empty. That stopped the mother's 50 mg dose being given to the baby. The bigger model later needed no repair, but the path still exists.

## 10. Piece 8: choosing the model, and measuring it

**Problem.** Which model, and how to know it is good enough?

**Step 1, local first.** Qwen2.5-7B (a small open model, 4-bit **quantized**, meaning compressed to run on a CPU) on a local llama.cpp server: free, private, no quota. Result: **54 / 64** on the four public reports, but about 5 minutes per report and 28 minutes for D08.

**Step 2, hosted.** Groq (a fast inference provider with a free tier and an OpenAI-compatible API) running `qwen/qwen3.8-27b`. Switching was configuration only. One prompt fix was needed: asking for fields as an **array** of `{"id", "value", ...}` objects, because with an object keyed by ID the model sometimes wrote a list bare and lost every later field (D02 dropped to 8/16). Result: **61 / 64**, 1 wrong at high, every extracted field grounded, a median of 1.75 seconds per call, and it can read S03's page image.

**The honest caveat.** The public answers informed the switch, so 61/64 is not a clean held-out score. The four hidden reports are the real test. Say this yourself before they do.

## 11. Piece 9: the reviewer's screen

**Problem.** A JSON file is not a review tool.

**Decision.** A Spring Boot REST API serves the outputs; a React desk shows the report on the left and the case's fields on the right, grouped by catalog section.

- select a field and its passage highlights and scrolls into view; click a highlighted sentence and its field is selected;
- confidence in words and colour; `unknown`, `conflict` and "not evaluated" look different; a **Needs attention** filter lists the risky fields;
- accept, reject or edit each field; the edit control comes from the field's type; the server re-checks edits with the same rules as the model;
- **optimistic concurrency** (each save carries the version the page was built on and the decision it last saw; if either changed, the server answers 409 instead of overwriting) so two tabs can't silently overwrite each other;
- loading, empty and error states, and a no-case report that looks intentional.

## 12. Piece 10: the stretch items, and going further

| Item | Approach |
|---|---|
| S03, image-only PDF | pull the JPEG page out of the PDF without a library; the same model transcribes it as **plain text** (JSON mode ran out of tokens); the transcript becomes the source text, flagged `machine_transcribed` |
| duplicates | compare single-case reports in pairs, by catalog **type and section**: same initials and age, same drug, and a shared reaction in a third section; S01 and S02 match, S04 does not |
| review actions | the PATCH endpoint, edits shown differently, progress per document |
| click a quote, keyboard | marks are buttons; J / K / A / R / ? |

Then features beyond the brief, each closing a real gap:

- **deterministic checks** in a Draft, Check, Review-and-sign strip ("No duplicate reports found", "Every value is backed by a quote");
- a **named sign-off** that needs every field decided and locks the case;
- **numbered evidence and arrows** from one sentence to every field it feeds, coloured by decision;
- **Ask the report**, a cited assistant with guardrails enforced in Java, recorded and replayable, which can spot D05's contradiction that extraction missed.

## 13. Piece 11: proving it works

- 63 Java tests and 29 UI tests, all offline; a **golden test** replays the whole corpus and compares it with the committed `out/`;
- `tools/verify.py` re-checks every one of the 245 quotes against the text, in code points;
- CI runs the tests, replay and the scorer on every push, with no key;
- `npm run verify` runs all acceptance checks locally.

**A debugging story worth telling:** on Windows, a replay produced equal JSON, yet Git showed every file as changed. The JSON writer used Windows line endings. The fix: always write `\n`. Two valid success criteria (equal JSON vs identical bytes) disagreed, and the grader would see the second.

## 14. Design patterns used, part by part

A **design pattern** is a named, reusable solution to a common design problem (for example "swap one algorithm for another at run time" is the **Strategy** pattern). In a low-level design (LLD) round they will ask "which patterns did you use, where, and why?". This section answers that part by part, with the file to open and the reason. Nothing here was added to show off a pattern; each one is the plain solution to one piece above.

### The map: which part uses which pattern

| Part of the system | Pattern | Where | Why it fits |
|---|---|---|---|
| model boundary | **Adapter** (ports and adapters) | `LanguageModel` port; `HttpModel`, `Recording` adapters | the pipeline talks to one small interface; each adapter translates to a real provider or a file |
| live vs replay | **Strategy** | `Pipeline.run(mode, LanguageModel provider, ...)` | the same pipeline runs with a different model strategy chosen at run time |
| choosing the strategy | **Factory** (simple factory) and **composition root** | `Intake.main` switch on `--mode`; `Assistant.liveFromEnvironment()` | object creation in one place; the rest of the code never calls `new HttpModel` |
| per-report flow | **Pipeline** (orchestrator) | `Pipeline` | fixed sequence of steps, each step a separate class |
| model I/O for tests, review and audit | **Record and replay** | `HttpModel.exchange` writes, `Recording` reads | one recording serves tests, offline review and the audit trail |
| the Check step | **Strategy list / plugin registry** | `Checks.ALL`, `Checks.Check` | add a check by adding one function to a list; nothing else changes |
| provider reply format | **Anti-corruption layer** | `Recording.keyedFields`, `Canonicalization` | the provider's shape (fields array, "M.K.") is translated at the edge, so the domain never sees it |
| small immutable values | **Value object** (Java records) | `Evidence.Span`, `Prediction`, `Selector`, `Checks.Result`, `SourceText` | immutable, equal by value, safe to share and de-duplicate |
| desk's document request | **Facade** (one aggregated response) | `ReviewApi.detail` | one call returns text, extraction, revision, decisions, passages, checks and sign-offs |
| saving decisions | **Optimistic offline lock** | `ReviewApi.review` with `revision` + `previous`; 409 on mismatch | no locks or sessions, yet no silent overwrite |
| calling the provider | **Retry with backoff**, honoring `Retry-After` | `HttpModel.exchange`, `retryDelay` | free-tier 429s are normal; bounded, recorded retries |
| re-running a batch | **Idempotent operation** (keyed by request + digest) | `HttpModel.exchange` skips a fixture whose last attempt is 200 | safe to repeat; a crashed run resumes |
| assistant recordings | **Content-addressed cache** | key = first 24 hex of SHA-256 of the messages | the same question in the same context finds its answer; any change misses |
| review state versioning | **Content hash as version** | revision = SHA-256 of text + extraction + catalog | decisions belong to exactly what was reviewed |
| streaming answer | **Observer** (callback) and **producer-consumer** | `HttpModel.streamed(..., Consumer<String> onDelta)` -> `SseEmitter` | each token is pushed to the listener as it arrives |
| hiding refusals and follow-ups | **State machine** | `Assistant.VisibleText` (`started`, `closed`, a held-back buffer) | decides per chunk what may be shown, with look-ahead |
| writing files | **Atomic write** (write temp, then rename) | `Json.write` with `ATOMIC_MOVE` | a reader never sees half a file |
| broken input | **Fail fast** | `CatalogCheck.verified`, `Recording` digest and passage checks | stop at the first read with the field or file named |
| React screen | **Container / presentational components** | `App` holds state and calls the API; `Source`, `Fields`, `Connector`... render props | data down, events up; components testable alone |
| arrows | **Observer** | `Connector`: scroll listeners, `ResizeObserver` | redraw when layout changes |
| editor control | **Strategy by type** (a lookup on `spec.type`) | `FieldEditor` | the catalog type picks the control; no field ID |
| fast navigation | **Cancellation token** | `AbortController` in `App`, `AskPanel`, `Comparison` | a slow, stale response can't overwrite a newer one |
| chat text | **Tokenizer** (a tiny parser) instead of a Markdown library | `AskPanel` `INLINE` regex | only bold, highlight and citations are recognised, so model output can't inject HTML |

### The five to explain in depth

**1. Adapter + Strategy: the model boundary.** The pipeline needs "give me a proposal for this report"; it must not care whether that comes from Groq, a local server or a file.

```java
interface LanguageModel {                                   // the port
  Prediction predict(Path fixture, String digest, JsonNode catalog, String text, Selector selector) throws Exception;
  default String transcribe(Path fixture, String digest, List<byte[]> pages) throws Exception {
    throw new IOException("This provider cannot read scanned pages.");
  }
}
final class HttpModel implements LanguageModel { ... }       // adapter: OpenAI-compatible HTTP, records every attempt
final class Recording implements LanguageModel { ... }       // adapter: reads a fixture file

LanguageModel provider = switch (mode) {                     // Intake: the factory / composition root
  case "replay" -> new Recording();
  case "live" -> new HttpModel(endpoint, provider, model, key, interval, timeout, maxTokens);
  default -> throw new IllegalArgumentException("Use --mode=live or --mode=replay.");
};
new Pipeline(...).run(mode, provider, only);                 // the strategy is injected
```

*Why:* switching provider is configuration (the brief's rule); a provider with another protocol is one new adapter class; tests run on `Recording` with no network. *Interview line:* "It's ports and adapters: `LanguageModel` is the port, live and replay are adapters, and `Intake` picks the strategy at the edge."

**2. Record and replay.** `HttpModel` writes every attempt to `fixtures/<ID>.json`, then returns `new Recording().predict(...)` on that same file. *Why:* one parser for live and replay (they can't drift), reviewers need no key, and the file is the audit trail. It is the same idea as "VCR" testing libraries, used here in production, not only in tests.

**3. Strategy list (plugin registry): the checks.**

```java
@FunctionalInterface interface Check { Optional<Result> run(Case c); }
static final List<Check> ALL = List.of(Checks::caseElements, Checks::catalogRules, Checks::exactQuotes,
                                       Checks::duplicateSearch, Checks::instructions, Checks::transcription);
```

*Why:* a new rule is one function and one list entry; the API, the strip and the sign-off summary pick it up. A check returns `Optional.empty()` when it doesn't apply. *Close relative:* it looks like Chain of Responsibility, but every check runs (no short-circuit), so "list of strategies" is the accurate name.

**4. Optimistic offline lock: saving a decision.** The client sends the version it saw (`revision`) and the decision it last saw (`previous`); the server compares and answers 409 if either changed.

```java
if (!detail.get("revision").asText().equals(body.path("revision").asText()))
  throw new ResponseStatusException(HttpStatus.CONFLICT, "Source or catalog changed; reload the document.");
if (!Objects.equals(state.get(key), body.get("previous")) && !(state.get(key) == null && body.path("previous").isNull()))
  throw new ResponseStatusException(HttpStatus.CONFLICT, "Another reviewer changed this field; reload.");
```

*Why:* no locks, no sessions, and two tabs can't silently overwrite each other. In a database it becomes `UPDATE ... WHERE version = ?`.

**5. Observer + state machine: the streaming chat.** `HttpModel.streamed` reads the provider's event stream line by line and pushes each piece of text to a callback (`Consumer<String> onDelta`); `AssistantApi` turns each one into a server-sent event. In between, `VisibleText` is a small state machine (not started / started / closed, plus a held-back buffer) that never shows an `OUT_OF_SCOPE` refusal token or the follow-up block. *Why:* the reviewer sees text as it arrives, but only text that is allowed.

### Patterns deliberately not used

| Pattern | Why not |
|---|---|
| Repository / ORM | the brief said no database; files written atomically are enough for one process. With Postgres, a repository per aggregate would be the next step |
| Builder classes of our own | requests are built with Jackson's fluent `ObjectNode` API and the JDK's `HttpRequest.newBuilder()`, which are builders already |
| Singleton (hand-written) | Spring already makes `ReviewApi` and `AssistantApi` single beans; nothing else needs global state |
| Visitor / typed domain classes per field | the catalog defines fields at run time, so code works on JSON trees and switches on `type` instead |

**In the LLD round:** "The core is ports and adapters: `LanguageModel` is the port with live and replay adapters, picked by a factory in `Intake` and injected as a strategy into `Pipeline`. Recordings make replay a first-class mode. Checks are a plugin list. Saves use an optimistic lock. Streaming is an observer callback guarded by a small state machine. On the frontend it's container/presentational components, cancellation on navigation, and a type-driven editor."

**Check.** They ask: "Add Gemini, which isn't OpenAI-compatible." Which pattern makes this easy, and what exactly do you write?
<details><summary>Answer</summary>

The Adapter (ports and adapters) plus the factory in `Intake`. Write one `GeminiModel implements LanguageModel` that builds Gemini's request, records every attempt in the same fixture format, and returns the reply through `Recording` (or an equivalent reader), then add a `case` in `Intake`'s switch (or a `MODEL_PROVIDER` value). `Pipeline`, validation and the UI don't change.
</details>

**Check.** Is the Check step a Chain of Responsibility?
<details><summary>Answer</summary>

No. In a chain, a handler can stop the request from reaching the next one. Here every check in `Checks.ALL` always runs and each adds its own result, so it is a list of strategies (a plugin registry).
</details>

## 15. The whole journey on one page

| Problem | Decision | Where it lives | Evidence |
|---|---|---|---|
| fields change | catalog is the contract; fail loudly | `CatalogCheck`, every loop over `catalog.fields` | a new field appears everywhere |
| models miscount | numbered passages; Java assigns positions | `Evidence`, `Prompt` | 245 exact spans |
| model output untrusted | per-field validation; unknown with a reason | `Extraction`, `Rules` | every failure explained |
| everything is "high" | lexical gate, lower only | `Confidence` | 1 wrong at high |
| injected instructions | mask in the model's view | `Evidence` | D07 before / after recordings |
| variable answers, no key for review | record, then replay; digest and passage checks | `HttpModel`, `Recording` | golden replay test |
| rate limits | spacing, Retry-After, resume | `HttpModel` | D01: 429, 429, 200 |
| several or no patients | cases list; scoped repair | `Extraction`, `CaseRepair` | D04 two cases, D06 none |
| which model | local 7B, then Groq 27B by configuration | `.env` | 54 -> 61 of 64 |
| review | REST + React desk, optimistic concurrency, sign-off | `ReviewApi`, `ui/` | 409s, locked cases |

**Check.** Why ask the model for passage numbers instead of exact quotes?
<details><summary>Answer</summary>

An exact quote can appear more than once, and a model may alter it slightly, so searching for it is ambiguous or fails. A passage number maps to exactly one place, and Java computes the positions, so every highlight is exact.
</details>

**Check.** The model proposes route "oral" at high confidence; the passage says "orally". What is written, and why?
<details><summary>Answer</summary>

`oral` at **medium**, with the note "The cited wording needs interpretation." The value is valid for the catalog, but the word "oral" doesn't literally appear as a whole word, so the gate won't let it claim high.
</details>

**Check.** Why must even a live run read its answer back from the recording?
<details><summary>Answer</summary>

So there is only one way to interpret model output. If live parsed the network response and replay parsed the file, the two could drift apart; reading back from the file guarantees a live run's output equals its own replay.
</details>
