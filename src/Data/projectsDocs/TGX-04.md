**Stage 4 of 5: the low-level design, and everything else.** Stage 2 walked the main path through the code. This page goes inside the boxes for the low-level design (LLD) round, then collects the pieces stage 2 didn't stop for: the classes our example skipped, the frontend's tricky parts, every control on the reviewer's screen, the tests, and a reference to look things up. Read sections 1-2 carefully; use the rest as a lookup. About 45 minutes for 1-2, then as needed.

> **Term: low-level design (LLD).** How the inside of each box is built: classes, their jobs, the interfaces between them, the data types, and the design patterns used.

## 1. Who does what: the class map

The Java code is 22 files (about 2,500 lines) in `src/main/java/dev/caseintake/`. Each file has one job.

| Group | Classes | Job, in one line |
|---|---|---|
| start | `Intake`, `OfflineReplay` | read the command, build the right objects, start |
| order of steps | `Pipeline` | for each report: read, ask, check, write. No rules of its own |
| reading | `Sources`, `Scans` | find and read reports; get text out of a scanned PDF |
| passages | `Evidence` | numbered passages, exact positions, hide orders to software |
| talking to the model | `LanguageModel` (the port), `HttpModel`, `Recording`, `Prompt` | build the question, ask (or replay), save every attempt |
| deciding | `Extraction`, `Rules`, `Confidence`, `Canonicalization`, `CaseRepair` | turn the model's reply into checked fields |
| guarding the field list | `CatalogCheck` | refuse a broken catalog, naming the field |
| across reports | `Duplicates`, `Checks` | find the same case twice; the automatic checks |
| files | `Json` | strict reading, safe writing |
| web | `ReviewApi`, `AssistantApi`, `Assistant` | the REST API, sign-off, the chat |

The web page is 10 components in `ui/`:

| Component | Job |
|---|---|
| `App.tsx` | holds all the screen's state; the only one that calls the review API |
| `ReviewFlow.tsx`, `SignDialog.tsx` | the Draft / Check / Review-and-sign strip; the sign-off summary |
| `Source.tsx` | the report with highlights and passage numbers |
| `Connector.tsx` | the arrows from a sentence to its fields |
| `Fields.tsx`, `FieldEditor.tsx` | the field rows; the edit control chosen by type |
| `AskPanel.tsx` | the chat |
| `WorkspaceDialog.tsx`, `Comparison.tsx` | the library, shortcuts, and the duplicate side-by-side |
| `types.ts` | the data shapes (matching the API) and small shared helpers |

**Two small interfaces carry the design:**

```java
interface LanguageModel {                       // "give me the model's answer for this report"
  Prediction predict(Path fixture, String digest, JsonNode catalog, String text, Selector selector) throws Exception;
  default String transcribe(Path fixture, String digest, List<byte[]> pages) throws Exception { throw ...; }
}
@FunctionalInterface interface Check {          // "one automatic check on one case"
  Optional<Result> run(Case c);
}
```

**Small values are Java records** (immutable data holders): `Evidence.Span(quote, start, end)`, `Prediction(model, reply)`, `Selector(index, label)`, `Checks.Result(id, status, label, detail)`, `Sources.SourceText(text, digest)`.

> **Term: interface.** A promise of what something can do, without saying how. Anything that keeps the promise can be plugged in.

> **Term: record.** A Java class that only holds data, can't be changed after creation, and compares by value.

**Coding rules used everywhere:**
- No field name appears in the code: everything loops over the catalog and switches on the field's **type**.
- Positions are counted in code points.
- Every failure stops with a message naming the file or field.
- Domain logic is plain static functions over JSON, with no web framework inside.

## 2. Design patterns, part by part

A **design pattern** is a named, reusable solution to a common design problem (for example "swap one algorithm for another at run time" is the **Strategy** pattern). In a low-level design (LLD) round they will ask "which patterns did you use, where, and why?". This section answers that part by part, with the file to open and the reason. Nothing here was added to show off a pattern; each one is the plain solution to one of the problems you met in stage 2.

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

## 3. The classes our example skipped

Stage 2 showed the main path. These classes handle the other paths (scans, broken patients, dotted initials, a broken catalog, duplicates, the checks list, file writing, the chat rules).

### `Scans`: an image-only PDF without a PDF library

```java
static List<byte[]> jpegPages(byte[] pdf) {
  String raw = new String(pdf, StandardCharsets.ISO_8859_1);   // one byte = one char: indexes are byte offsets
  var images = IMAGE.matcher(raw);                             // << ... /Subtype /Image ... >> stream
  while (images.find()) {
    if (!images.group().contains("/DCTDecode")) continue;      // JPEG streams only
    int start = images.end(), end = raw.indexOf("endstream", start);
    while (end > start && (pdf[end - 1] == '\n' || pdf[end - 1] == '\r')) end--;
    var jpeg = Arrays.copyOfRange(pdf, start, end);
    if (jpeg.length > 3 && (jpeg[0] & 0xff) == 0xff && (jpeg[1] & 0xff) == 0xd8) pages.add(jpeg);   // JPEG magic
  }
  return pages;
}
```

- The vision request: a text part plus one `image_url` data URL per page, **plain-text** reply (JSON mode ran out of tokens; the failed attempt is kept), recorded in `fixtures/transcripts/S03.json` against the **PDF's** SHA-256.
- In replay without a recording, `transcribe` returns empty (`unsupported_format`) instead of crashing.
- `recorded(fixtures, id, pdf)` is how the desk shows the transcript, after checking the digest.
- The transcript's own SHA-256 is the source digest of `fixtures/S03.json`, so a corrected transcript would invalidate the extraction recording, as it should.

### `Canonicalization`: `M.K.` -> `MK`, only when proven

```java
private static final Pattern DOTTED = Pattern.compile("(?:\\p{L}\\.)+\\p{L}\\.?");   // M.K. or J.T.O
// for each case, for each string spec with a validation pattern:
//   if the value is DOTTED, fails the pattern, passes it without dots,
//   and one of the field's cited passages contains it:
//     value = without dots; note = "Removed full stops from the source abbreviation " + raw
```

Deliberately narrow. It runs under the catalog **originally sent to the model**, and `Extraction` then validates against today's catalog. (Groq wrote `MK` directly; the local model wrote `M.K.`, which this turned into `MK` with the note.)

### `CaseRepair`: one scoped retry for a malformed patient

```java
boolean malformed = stream(fields).anyMatch(f -> !f.isObject() && !f.isNull());   // a bare value somewhere
if (!malformed) continue;
var selector = new LanguageModel.Selector(i, patient.path("label").asText("Patient " + (i + 1)));
var file = fixtures.resolve("repairs").resolve(id).resolve("case-" + i + ".json");
var repaired = model.predict(file, digest, catalog, text, selector).reply().path("cases");
if (repaired.size() != 1 || !repaired.path(0).path("label").asText().equalsIgnoreCase(selector.label())) {
  System.err.println("Repair did not identify the requested case in " + id + ". Uncited values will be unknown.");
  continue;
}
for (var entry : repaired.path(0).path("fields").properties()) {
  var original = fields.path(entry.getKey());
  if (original.isMissingNode() || original.isNull() || original.isObject()) continue;   // only bare values
  if (entry.getValue() instanceof ObjectNode grounded) fields.set(entry.getKey(), reconcile(original, grounded, source));
}
```

- The story is from the **local baseline**: D04's infant came back with bare values (`"suspect_drug_route": "oral"`). The follow-up is the same conversation plus one message ("Re-extract only the selected patient ... Data about another patient must not be transferred"), with **its own recording**; that one now lives in `fixtures/history/qwen2.5-7b/repairs/D04/case-1.json`.
- **Only bare values are repaired.** A field missing or `null` in the first reading **stays withheld**, which is what stopped the mother's regimen being given to the infant. `reconcile` merges the two readings as in the table below.
- **Two kinds of retry:** a 429 retries the **same request** inside `HttpModel`; a malformed patient gets a **new, scoped request** with its own recording.

| First (bare) value vs the second, cited reading | Result |
|---|---|
| equal | the cited field |
| different, but the original wording is literally in the cited passages | the original value at **low**, "The readings differ. The original term is present in the cited passage." |
| different otherwise | `unknown`, "The two model readings disagree about this value." |
| the repair returned 0 or several cases, or another label | logged; the bare values become `unknown` |

### `CatalogCheck`: refuse a broken catalog, by name

```java
static final Set<String> TYPES = Set.of("string", "integer", "number", "date", "coded", "coded_multi", "string_list");
private static final Map<String, Set<String>> RULES_BY_TYPE = Map.of(
    "pattern", Set.of("string"), "min", Set.of("integer", "number"), "max", Set.of("integer", "number"));

static JsonNode verified(JsonNode catalog) {
  var problems = problems(catalog);
  if (!problems.isEmpty()) throw new IllegalArgumentException("Catalog is invalid: " + String.join(" ", problems));
  return catalog;
}
```

`problems()` collects **every** mistake: missing `catalog_version`; sections without id or label, or repeated; field IDs not `[A-Za-z0-9_-]+` (they become URL segments and JSON keys) or repeated; a blank label; a section not listed; an unknown type (the message lists the seven); options missing on coded types or present on others, or repeated codes; an unknown validation key, `pattern` on a non-string, `min`/`max` on a non-number, a pattern that doesn't compile, bounds that aren't numbers, `min > max`. Each message starts with `Field '<id>'`. The pipeline, `ReviewApi.catalog()` and `AssistantApi` all call it. Rehearsing the catalog change found the two **silent** failures this exists for: a field in an unlisted section was never drawn, and a field missing from old outputs was hidden.

### `Duplicates`: candidate pairs, by type and section

`reason(catalog, left, right)` first collects a match for every catalog field where both outputs are `extracted` and share a value (equal scalars, or one common member of two lists, case-insensitive), then looks for the identity + age + drug + event pattern **by type and section only**:

```java
return Optional.of("Shared " + identity.label() + " (" + identity.value().asText() + "), age, "
    + drug.label() + " (" + drug.value().asText() + ") and " + event.label() + " (" + event.value().asText() + ").");
```

Why the event must be in a **third** section: concomitant drugs is also a `string_list`, but it lives in the drug section, so a shared co-medication can never stand in for a shared reaction. `find` loops over pairs `i < j` of single-case outputs; nothing is merged transitively.

### `Checks`: the Check step, and the open/closed extension point

```java
record Case(String documentId, JsonNode catalog, JsonNode patient, String text, JsonNode flags, JsonNode duplicates) {
  JsonNode field(JsonNode spec) { return fields().path(spec.path("id").asText()); }
  boolean extracted(JsonNode spec) { return field(spec).path("status").asText().equals("extracted"); }
}
record Result(String id, String status, String label, String detail) {}
@FunctionalInterface interface Check { Optional<Result> run(Case c); }

/** The checks, in the order the reviewer reads them. */
static final List<Check> ALL = List.of(Checks::caseElements, Checks::catalogRules, Checks::exactQuotes,
                                       Checks::duplicateSearch, Checks::instructions, Checks::transcription);

static ArrayNode forCase(...) {
  var c = new Case(documentId, catalog, patient, text, flags, duplicates);
  for (var check : ALL) check.run(c).ifPresent(r -> out.addObject().put("id", r.id()) ...);
}
```

**To add a check:** write one `static Optional<Result> name(Case c)` and add `Checks::name` to `ALL`. The API, the strip and the sign-off summary show it with no other change. A check returns `Optional.empty()` when it doesn't apply (`transcription` for typed reports).

| Check | Reads | Result |
|---|---|---|
| `caseElements` | each catalog **section** has at least one extracted field (the four minimum elements, approximated without naming a field) | pass, or fail "Nothing was found for X" |
| `catalogRules` | `Rules.violation` on every extracted value; every catalog field present | pass, or fail "X is not in an allowed form" / "X has not been read yet" |
| `exactQuotes` | provenance exists and each span's code-point slice equals its quote (`exact`) | pass "N quotes matched word for word", or fail "No matching quote for X" |
| `duplicateSearch` | `duplicates.json` groups containing this document | pass, or warn "May be the same case as report X" |
| `instructions` | the `embedded_instruction_ignored` flag | pass, or warn |
| `transcription` | the `machine_transcribed` flag | absent, or warn |

### `Json`: strict reading, atomic writing

```java
static final ObjectMapper MAPPER = new ObjectMapper()
    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)        // "{...} extra" is an error
    .enable(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY);  // {"a":1,"a":2} is an error
static void write(Path file, JsonNode json) throws IOException {
  var tmp = Files.createTempFile(parent, ".writing-", ".tmp");
  FILE_WRITER.writeValue(tmp.toFile(), json);                      // two-space indent, "\n" line ends
  Files.move(tmp, file, REPLACE_EXISTING, ATOMIC_MOVE);
}
```

**The CRLF story:** a cold replay on Windows passed a JSON comparison, yet Git showed every output as modified, because Jackson's default printer used CRLF. `write` now always uses `\n`, and `.gitattributes` pins `eol=lf` (and marks the report `.txt` files `-text`, so Git never rewrites their bytes and every offset stays valid). Two valid success criteria (equal JSON vs identical bytes) disagreed; reviewers would see the second.

### `Assistant`: grounded answers with guardrails

The request (`temperature 0`, `max_tokens 350`, `stream: true`) has `Assistant.INSTRUCTIONS` as the system message and one JSON user message: `conversation` (earlier turns), `question`, compact `cases`, a `focus` (the case label, the field's catalog spec and its proposal with cited **passage IDs**), and the masked numbered `report`. The instructions: answer only about this report or reply exactly `OUT_OF_SCOPE`; use only the passages and extraction; say "The report does not say." when silent; no medical advice; one direct sentence with the key value in bold, at most three evidence lines ending in `[n]`, `==highlight==` at most once, under 70 words, then "Follow-ups:" and two questions.

```java
String key = Sources.digest(messages.toString().getBytes(UTF_8)).substring(0, 24);
Path file = recordings.resolve(documentId).resolve(key + ".json");
```

The key hashes the **messages only**, not the model name, so the offline desk (whose request says `"model": "recorded"`) finds an answer recorded live; history is inside the messages, so a follow-up replays only after the same earlier turns. After reading, it checks the source digest and that the recorded messages are **identical**. Replay feeds the recorded deltas through the same `VisibleText`, 12 ms apart. `ask` is `synchronized`: one question at a time per desk.

`VisibleText`, what may be shown while streaming:

```java
void accept(String delta) {
  if (closed) return;
  pending.append(delta);
  if (!started) {
    String head = pending.toString().stripLeading();
    if (head.startsWith(OUT_OF_SCOPE)) { closed = true; return; }   // a refusal never streams
    if (OUT_OF_SCOPE.startsWith(head)) return;                     // "OUT_O" might still become it: wait
    started = true;
  }
  int at = markerAt();                                             // "Follow-up" at the start of a line
  if (at >= 0) { emit(pending.substring(0, at)); closed = true; return; }
  int keep = heldBack();                                           // a line tail that could become the marker
  emit(pending.substring(0, pending.length() - keep));
  pending.delete(0, pending.length() - keep);
}
```

A small state machine with a look-ahead buffer: show text as soon as it can't be the start of something that must be hidden. The marker only counts at the start of a line, so "follow-up appointment" mid-answer isn't cut.

`answer()`, the guardrails on the complete reply:

```java
if (content.strip().startsWith(OUT_OF_SCOPE)) -> answer = REFUSAL, guard = "out_of_scope"
var resolved = resolve(content, evidence, result);   // split follow-ups, expandRanges, resolve each [n]
if (resolved.isEmpty() && !NOT_STATED.matcher(answer).find()) -> answer = UNGROUNDED, guard = "uncited"
for each NUMBER (2+ digits) in the answer without its citations:
  if it occurs nowhere in (report text + extraction JSON + question) -> unverified += number
```

`ground` deliberately excludes earlier answers, so a number can't become "verified" because the model said it before. `expandRanges` turns `[21-23]` into 21, 22, 23 and a range of six or more into its two ends; `resolve` keeps first-seen order without repeats and lists bad IDs in `unresolved`.

## 4. Frontend details

### Stack, build and serving

| Piece | Choice | Notes |
|---|---|---|
| UI | React 19, function components and hooks | no state library, no router |
| Language | TypeScript 5.9, `strict` | `tsc --noEmit` runs in `npm run build` and `npm run verify` |
| Bundler | Vite 7 | root `index.html` loads `/ui/main.tsx`; `vite build` writes `dist/` |
| Icons | `lucide-react` | tree-shaken SVG |
| Tests | Vitest, jsdom, Testing Library | `ui/**/*.test.tsx` |
| Fonts | `local("Inter")` | no web-font download, so it works offline |

Spring serves `file:./dist/`, the bundle calls `/api/...` on the same origin, so there is **no CORS**. `npm run build` plus a refresh shows UI changes without rebuilding the jar. `npm run dev` runs Vite with hot reload and proxies `/api` to 8080.

### Component tree, and the one rule

```text
App ---------------------------- state, loading, saving, signing, keyboard
|- header.top                     Ask the report - Compare reports - Document library - keys
|- .heading                       title + navigator (< ID / N reports >)
|- ReviewFlow                     Draft -> Check -> Review and sign
|  `- SignDialog                  summary + agreement (modal <dialog>)
|- .workbench (CSS grid)
|  |- Connector                   SVG overlay: arrows from a passage to its fields
|  |- section.source-panel
|  |  `- Source                   report text, highlights, passage superscripts
|  |- section.fields-panel
|  |  `- Fields                   rows grouped by section
|  |     `- FieldEditor           typed editor for the selected row
|  `- AskPanel                    chat column (only while open)
`- WorkspaceDialog                library - shortcuts - compare (modal <dialog>)
   `- Comparison                  duplicate side by side
```

**Data flows down as props, events flow up as callbacks.** Only `App` talks to the review endpoints; `AskPanel` and `Comparison` fetch their own data because nothing else needs it.

### `types.ts`: shapes that mirror the API, and pure helpers

```ts
/** The 1-based passage containing a span's start, or undefined when none does. */
export function passageOf(passages: [number, number][] | undefined, span: { start: number }) {
  const i = (passages ?? []).findIndex(([start, end]) => start <= span.start && span.start < end);
  return i < 0 ? undefined : i + 1;
}
export const needsAttention = (f: Field) => f.status !== "extracted" || f.confidence !== "high";
/** A catalog field missing from the extraction is shown, never hidden. */
export const fieldFor = (patient: Patient, spec: FieldSpec): Field =>
  patient.fields[spec.id] ?? { status: "unknown", notEvaluated: true, note: "This field is in the active catalog but not in this extraction. ..." };
export function displayValue(spec: FieldSpec, value?: Value): string {
  const name = (v: string | number) => spec.options?.find((o) => o.code === v)?.label ?? String(v);
  return Array.isArray(value) ? value.map(name).join(", ") || "None reported" : value === undefined ? "-" : name(value);
}
```

- `fieldFor` is how a catalog change is visible **before** any replay: the new field renders "Not evaluated" instead of disappearing.
- `displayValue` turns codes into catalog labels (`oral` -> "Oral") and `[]` into "None reported"; the only place values are formatted.
- `passageOf` uses the server's `passages` bounds, so the UI never reimplements segmentation.

### `App.tsx`: the state of the screen

| State | Meaning |
|---|---|
| `catalog`, `docs`, `pairs` | loaded once per `retry` |
| `id`, `data` | the open report and its detail |
| `patientNo`, `selected` | the selected case and field |
| `attention` | the Needs attention filter |
| `busy` | a save or sign is in flight; disables actions, navigation and keys |
| `error`, `saveError` | load error; save or sign error |
| `ready`, `retry` | start-up done; bumping `retry` reloads everything |
| `dialog` | `"library" / "keys" / "compare" / null` |
| `asking`, `cited` | the chat column is open; the span a chat chip pointed at |
| `passageIndex` | which of the field's passages is in focus |
| `highlights` | on/off, in `localStorage["folio.highlights"]` |

Everything else is **derived on each render**, so it can't go stale: `patient`, the `visible` fields (filter applied), the risk count, the catalog-drift set, totals, the `signoff`, and the per-case decisions:

```ts
const decisions = Object.fromEntries(                     // "0/patient_age_years" -> { patient_age_years: "accepted" }
  Object.entries(data?.reviews ?? {})
    .filter(([key]) => patient && key.startsWith(patient.case_index + "/"))
    .map(([key, review]) => [key.slice(key.indexOf("/") + 1), review.action]));
```

**Loading.** One effect loads the workspace (`/api/catalog`, `/api/documents`, `/api/duplicates` in `Promise.all` with one `AbortController`); another loads the report when `id` or `retry` changes:

```ts
useEffect(() => {
  if (!id) return;
  const controller = new AbortController();
  setData(undefined);
  request<Detail>("/api/documents/" + encodeURIComponent(id), { signal: controller.signal })
    .then((d) => {
      if (!controller.signal.aborted) {
        setData(d);
        const entries = Object.entries(d.extraction.cases[0]?.fields ?? {});
        select((entries.find(([, field]) => field.provenance?.length) ?? entries[0])?.[0] ?? "");
      }
    })
    .catch((e) => { if (!controller.signal.aborted) setError(describe(e)); });
  return () => controller.abort();
}, [id, retry]);
```

Moving between reports aborts the previous request, so a slow response can never overwrite the report you moved to. `request<T>()` throws an error carrying the server's `message`, so every failure shows its real reason. **Reload** and **Try again** both bump `retry`.

**Saving.**

```ts
async function save(action: Review["action"], value?: Value) {
  if (!data || !patient || !selected || busy) return false;
  if (signoff) { setSaveError("This case is signed, so its decisions are locked."); return false; }
  const key = patient.case_index + "/" + selected;
  const sourceId = data.id;
  setBusy(true);
  try {
    const reviews = await request(`/api/documents/${sourceId}/cases/${patient.case_index}/fields/${selected}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, value, revision: data.revision, previous: data.reviews[key] ?? null }),
    });
    setData((d) => (d?.id === sourceId ? { ...d, reviews } : d));     // ignore if the reviewer moved on
    return true;
  } catch (e) { setSaveError(describe(e)); return false; }
  finally { setBusy(false); }
}
```

- `revision` and `previous` are the server's optimistic concurrency.
- **Nothing is updated optimistically:** the server's answer replaces the local decisions, so the screen always shows what is stored.
- `d?.id === sourceId` drops a response that arrives after the reviewer opened another report.
- It returns true/false so `FieldEditor` closes only after a successful save. `sign(reviewer)` follows the same pattern with `POST .../sign`.

**Selection and keys.** `pickField(key, fromPaper)` turns the filter off if it would hide the chosen field, and scrolls the row into view only when the selection came from the report or a shortcut (never when you clicked the row itself). The key handler re-subscribes on every render so it always sees the current `visible`, `selected` and `busy`; J/K wrap around the visible list.

**Rendering.** The workbench is a CSS grid whose class carries layout state; `key` props reset local state per document and case; `redraw` is a string of everything that can move the arrows:

```tsx
<div className={"workbench" + (asking ? " asking" : "") + (highlights ? "" : " quiet")} ref={bench}>
  {highlights && <Connector root={bench} selected={selected}
     redraw={[id, patientNo, passageIndex, attention, asking, cited?.start, Object.keys(data.reviews).length].join("|")} />}
  <Source ... passages={data.passages} decisions={decisions} onSelect={(k) => pickField(k, true)} />
  <Fields key={id + "-" + patientNo} ... passages={data.passages} locked={!!signoff} />
  {asking && <AskPanel key={data.id} ... />}
</div>
```

### Tricky part 1: `Source.tsx`, how the highlights are built

Highlights overlap: one sentence can be cited by five fields. Nested `<mark>`s would be fragile, so the text is cut at **every** boundary of every span, and each piece records which fields cover it.

```ts
const pieces = useMemo(() => {
  const chars = Array.from(text);                                     // code points, like the server
  const spans = Object.entries(fields).flatMap(([id, f]) => (f.provenance ?? []).map((p) => ({ ...p, id })));
  const bounds = cited ? [cited.start, cited.end] : [];               // a passage the chat cited
  const edges = [...new Set([0, chars.length, ...bounds, ...spans.flatMap((s) => [s.start, s.end])])]
    .filter((n) => n >= 0 && n <= chars.length).sort((a, b) => a - b);
  return edges.slice(0, -1).map((start, i) => ({
    start,
    text: chars.slice(start, edges[i + 1]).join(""),
    ids: spans.filter((s) => s.start <= start && s.end >= edges[i + 1]).map((s) => s.id),
    cited: !!cited && cited.start <= start && cited.end >= edges[i + 1],
    ends: [...spans.filter((s) => s.end === edges[i + 1]).reduce(byPassageNumber, new Map())],   // superscripts
  }));
}, [text, fields, cited, passages]);
```

Example: D02's passage 4 ("Age: 67 years ... Sex: Male", code points 72-104) is cited by age and sex and nothing else, so it is one piece with `ids = [patient_age_years, patient_sex]` and `ends = [[4, [both]]]`, which renders superscript 4. If the chat outlined a sub-range, the edges would split it into three pieces, the middle one `cited`.

**`Array.from(text)` is essential.** JavaScript strings index UTF-16 code units; Java's offsets are code points. One emoji would shift every later highlight by one. `Source.test.tsx` checks a non-BMP character.

A covered piece renders as:

```tsx
<mark role="button" tabIndex={0}
      data-active={active} data-decision={decisionOf(p.ids)} data-fields={p.ids.join(" ")}
      data-cited={p.cited} data-focus={focused}
      onClick={() => onSelect(active ? selected : p.ids[0])}>{p.text}</mark>
```

The `data-*` attributes are both the **styling** hooks (CSS colours by `data-decision`, `data-active`) and the **measuring** hooks (`Connector` looks for `[data-active="true"][data-focus="true"]` and reads `data-fields`). Each `ends` entry renders `<sup class="src-num">` with its own `data-decision`.

```ts
const decisionOf = (ids: string[]) => {
  const actions = ids.map((id) => decisions[id]);
  if (!ids.length || actions.some((a) => !a)) return undefined;   // any field still to judge -> yellow
  if (actions.includes("rejected")) return "rejected";
  return actions.includes("edited") ? "edited" : "accepted";
};
```

**Scrolling.** The focused piece is the chat-cited span, else the selected field's `passageIndex`-th span. An effect scrolls **only the source pane** (`pane.scrollTo`, never `scrollIntoView`, which would also move the page or the fields pane), and only when the piece is near an edge (24 px from the top, 85 px from the bottom).

### Tricky part 2: `Connector.tsx`, how the arrows are measured and drawn

An absolutely positioned `<svg>` over the whole workbench (`pointer-events: none`). It knows nothing about fields or decisions: it **measures the DOM** that `Source` and `Fields` rendered.

```ts
const measure = (): Fan | null => {
  const paper = box.querySelector(".paper-scroll"), list = box.querySelector(".fields-scroll");
  const mark = box.querySelector('.paper-text mark[data-active="true"][data-focus="true"]')
            ?? box.querySelector('.paper-text mark[data-active="true"]');
  if (!paper || !list || !mark) return null;
  if (l.left < p.right) return null;                            // panes stacked on a narrow screen
  const rects = mark.getClientRects();
  const end = rects[rects.length - 1] ?? mark.getBoundingClientRect();   // the LAST line of a wrapped sentence
  const y1 = end.bottom - 1.5;                                  // leave along the underline
  if (y1 < p.top || y1 > p.bottom) return null;                 // sentence scrolled out of view
  const x = Math.min(end.right, p.right - 4) - outer.left + 3, y = y1 - outer.top;
  for (const id of (mark.dataset.fields ?? "").split(" ").filter(Boolean)) {   // every field citing it
    const field = document.getElementById("field-" + id), row = field?.querySelector(".field-row");
    const r = row.getBoundingClientRect();
    const y2 = r.top + Math.min(r.height, 34) / 2;              // middle of the row's first line
    if (y2 < l.top || y2 > l.bottom) continue;                  // that row is scrolled out of view
    const x2 = r.left - outer.left + 1, bend = Math.max(40, (x2 - x) / 2);
    arrows.push({ id, primary: id === selected, state: field.getAttribute("data-decision") ?? "pending",
                  d: `M ${x} ${y} C ${x + bend} ${y}, ${x2 - bend} ${y2r}, ${x2} ${y2r}` });
  }
  arrows.sort((a, b) => Number(a.primary) - Number(b.primary));  // the selected arrow drawn last, on top
  return arrows.length ? { x, y, arrows } : null;
};
```

- **Geometry:** a cubic Bezier that leaves the sentence horizontally and arrives at the row horizontally, control points at least 40 px out: a soft S-curve. `getClientRects()` gives one rectangle per wrapped line; the last one is where the sentence ends.
- **When it re-measures:** at once (synchronously) when `selected` or `redraw` changes (an earlier frame-delayed version could leave an arrow in its old colour); again after 120 ms, because `Source` scrolls the evidence into view after rendering; and on any scroll inside the workbench (a capturing listener catches both panes), window resize and a `ResizeObserver`, throttled to one measurement per animation frame.
- **Colours:** one `<marker>` arrowhead per state (`arrow-pending`, `arrow-accepted`, `arrow-edited`, `arrow-rejected`); each path gets `class="line <state> [primary]"`; CSS makes others dashed and the primary solid.

### Tricky part 3: `AskPanel.tsx`, how the chat reads its live stream

```ts
const history = thread.filter((t) => t.answer && !t.answer.guard).slice(-MAX_HISTORY)   // <= 3, refusals excluded
                      .map((t) => ({ question: t.question, answer: t.answer!.answer }));
const response = await fetch(`/api/documents/${documentId}/ask/stream`,
  { method: "POST", body: JSON.stringify({ question: text, ...scope, history }), signal: abort.signal });
if (!response.ok || !response.body) { /* the server's message: an HTTP error before the stream */ return; }
const reader = response.body.getReader(), decoder = new TextDecoder();
let buffer = "", finished = false;
while (!finished) {
  const { value, done } = await reader.read();
  buffer += decoder.decode(value, { stream: !done });
  const parsed = parseEvents(done ? buffer + "\n\n" : buffer);   // flush a final event without a blank line
  buffer = parsed.rest;
  for (const event of parsed.events) {
    const data = JSON.parse(event.data);
    if (event.name === "delta") update((t) => ({ ...t, live: t.live + data.text }));
    if (event.name === "done")  update((t) => ({ ...t, answer: data }));
    if (event.name === "error") update((t) => ({ ...t, error: data.message }));
  }
  finished = done;
}
```

- **Why `fetch` and not `EventSource`?** `EventSource` can only send a GET without a body; the question, scope and history need a POST.
- `parseEvents` splits on blank lines and returns complete events **plus the unfinished tail**, because a network chunk can end mid-event (a test covers the partial tail). `TextDecoder` with `stream: true` keeps a multi-byte character split across chunks intact.
- `update` always patches the last turn. An abort marks it `stopped`; a network failure shows "The desk could not reach the server."; a stream ending without `done` or `error` says so.

**Rendering an answer** is deliberately not a Markdown library. Lines starting `-`, `*` or a bullet become a list; then one regular expression recognises exactly three constructs, and everything else stays plain text, so no HTML from the model can ever render:

```ts
const INLINE = /(\*\*[^*\n]+\*\*|==[^=\n]+==|\[\d+(?:\s*,\s*\d+)*\])/g;
// "**54**"  -> <strong>54</strong>
// "==...==" -> <span class="ask-hl">...</span>
// "[8, 22]" -> a chip per citation: a button when resolved, "8?" when not, a pending chip while streaming
```

Clicking a chip calls `onCite(span)`; `App` passes it to `Source` as `cited`, which outlines and scrolls to it. Guarded answers render as a plain grey bubble and are excluded from later history. `suggestions(spec, field)` builds questions from the catalog **label** and status only, never a field ID.

### `Fields.tsx` and `FieldEditor.tsx`

```tsx
const f = fieldFor(patient, s);
const review = reviews[patient.case_index + "/" + s.id];
const label = f.notEvaluated ? "Not evaluated" : f.status === "extracted" ? displayValue(s, f.value)
            : f.status === "conflict" ? "Conflicting values" : "Unknown";
<div className={"field" + (active ? " active" : "")} id={"field-" + s.id} data-decision={review?.action}>
  <button className="field-row" aria-expanded={active} ...>label - value - src-pill - signal - chevron</button>
  {active && <div className="field-detail"> lock note | (not evaluated: nothing) | FieldEditor | actions </div>}
</div>
```

`id="field-<fieldId>"` and `data-decision` are what `Connector` and `pickField` use to find and colour a row. The pill shows the unique passage numbers (`sources(f)`): the first, then "+n". The only local state is `editing`.

`FieldEditor` is a `<form>` whose control follows `spec.type`, with HTML constraints from the catalog (`min`, `max`, `pattern`, `step={1}` for integers). On submit it converts to the right JSON type: `coded_multi` -> selected codes; `string_list` -> lines, trimmed, blanks removed; `integer`/`number` -> `Number(draft)`; else `draft.trim()`. The initial value is the reviewer's earlier edit, else the model's. The browser constraints are a convenience; the server's `Rules.violation` is the guarantee.

### `ReviewFlow.tsx` and `SignDialog.tsx`

`ReviewFlow` is a three-item `<ol>`; each `<li class="flow-step">` has a `data-state` (Draft `done`; Check `fail` / `warn` / `pass`; Review and sign `done` if signed, `ready` if every reviewable field is decided, else `active`) that sets a CSS custom property colouring its border and number disc. "Reviewable" = the catalog fields present in this case's extraction, the same set the server requires.

`SignDialog` is a native `<dialog>` opened with `showModal()` (falling back to the `open` attribute where unsupported, e.g. jsdom). It closes on Escape, a backdrop click, or the X. Everything is **computed from props**:

```ts
const rows = catalog.fields.filter((s) => patient.fields[s.id]).map((spec) => {
  const field = patient.fields[spec.id], review = reviews[patient.case_index + "/" + spec.id];
  const model = field.status === "extracted" ? displayValue(spec, field.value)
              : field.status === "conflict" ? "Conflicting values" : "Not stated";
  const final = review?.action === "edited" ? displayValue(spec, review.value) : model;
  return { spec, review, model, final };
});
```

The form needs the checkbox **and** a trimmed name (`maxLength 80`); the name is saved in `localStorage["folio.reviewer"]`; the dialog closes only if `sign()` resolves true. Without `sign` (already signed) the same component is the read-only record.

### `WorkspaceDialog.tsx` and `Comparison.tsx`

One native `<dialog>` with three faces: the **library** (filter by ID or title; cases, reviewed and signed counts; duplicate pairs), the **shortcuts**, and **compare**. `Comparison` fetches both details in parallel, refuses if either no longer has exactly one case, and compares a normalized form of each field (`JSON.stringify([status, sorted value, conflict note])`), so list order never makes a false "Differs".

### Styling: layout, colour values, breakpoints

One stylesheet, one class prefix per component (`.flow-*`, `.field-*`, `.ask-*`, `.sign-*`, `.connector`, `.paper-*`, `.source-*`); states are **attributes** (`data-decision`, `data-active`, `data-state`, `aria-pressed`), so the tests query the same attributes the CSS styles.

```css
#root { height: 100dvh; display: flex; flex-direction: column; }        /* the page never scrolls */
.workbench { flex: 1; min-height: 0; position: relative; display: grid;
             grid-template-columns: minmax(0, 1.03fr) minmax(0, 1fr); gap: 20px; }
.workbench.asking { grid-template-columns: minmax(0, 1.03fr) minmax(0, 1fr) minmax(300px, 0.82fr); }
.paper-scroll, .fields-scroll { overflow: auto; flex: 1; min-height: 0; overscroll-behavior: contain; }
```

`min-height: 0` lets the panes scroll instead of stretching the page; `position: relative` is the coordinate origin for the arrows.

| State | Sentence background, underline | Selected sentence | Row edge | Arrow stroke |
|---|---|---|---|---|
| to judge | `#fdf9e8`, `#efe3b6` | `#faf0cd`, `#d8bd68` | - | `#dcc27a` |
| accepted | `#f1f8f3`, `#c3e0cc` | `#e3f1e7`, `#7db590` | green inset | `#94c7a3` |
| edited | `#f5f3fc`, `#d2cbef` | `#ebe7f8`, `#9d91d6` | `#c2b9ea` inset | `#b2a8e2` |
| rejected | `#fcf2f0`, `#efcbc4` | `#f8e5e1`, `#d69085` | red inset | `#e0a99f` |

The underline is an inset `box-shadow` (1 px, 1.5 px when selected) with `box-decoration-break: clone`, so it repeats on every line of a wrapped sentence. "Selected" is the same colour one step stronger, never a different hue. **Quiet mode** (`.workbench.quiet`, Highlights off) clears every sentence except the selected field's, fades other superscripts to 35%, and `App` stops rendering `Connector`.

| Width | Change |
|---|---|
| 1,250 px or less | with the assistant open, back to two columns; the assistant spans the width below |
| 900 px or less | tighter padding; rows drop the chevron column |
| 700 px or less | one column; panes take natural height and the page scrolls; arrows hide |

Accessibility: `prefers-reduced-motion` stops the caret blinking; marks are `role="button"` with `tabIndex={0}` and Enter/Space; toggles carry `aria-pressed` / `aria-expanded`; live regions announce loading, streaming and passage navigation.

### Adding a UI feature, the right way

1. `ui/Name.tsx` exporting one component with typed props; read data through `types.ts` helpers; take field knowledge from the `catalog` prop, never a hard-coded ID.
2. `ui/Name.test.tsx` beside it (render, act, assert on roles and text).
3. Render it from `App.tsx`; don't change other components' props.
4. Style under a new class prefix at the end of `style.css`, with `data-*` for states.
5. `npm test`, `npx tsc --noEmit`, `npm run build`, refresh, then `npm run verify`.

**Check.** Why does `Connector` measure the DOM instead of computing positions from the data?
<details><summary>Answer</summary>

Positions depend on fonts, wrapping, window size and both panes' scroll offsets, which only the browser knows. Reading `data-fields`, `data-decision` and the rendered rectangles keeps `Connector` independent of `Source` and `Fields`: they only promise the attributes and the `field-<id>` IDs.
</details>

**Check.** A network chunk ends in the middle of an SSE event. What does the panel do?
<details><summary>Answer</summary>

`parseEvents` returns only complete events (separated by a blank line) and hands the unfinished tail back as `rest`, which is prepended to the next chunk. On the final read it appends a blank line to flush the last event.
</details>

## 5. The reviewer's screen, control by control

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

## 6. The tests

### The 63 Java tests

| Test class | Tests | Proves |
|---|---|---|
| `CatalogTest` | 32 | `Rules` for all seven types and bounds (18 table rows); the committed catalog is valid; 13 kinds of broken catalog refused with the right message |
| `ExtractionTest` | 4 | code-point offsets with an emoji; new fields become unknown; changed ranges and invalid dates become unknown; ungrounded values can't survive; conflicts keep both alternatives |
| `ConfidenceTest` | 2 | direct numbers and explicit dates stay high; interpretation and unsupported list members don't |
| `CanonicalizationTest` | 2 | `M.K.` -> `MK` only when cited and valid; the result still meets today's catalog |
| `CaseRepairTest` | 1 | only malformed cases are re-asked, once; structured ones untouched |
| `ReplyFormatTest` | 2 | array replies reach extraction keyed by ID; a missing or repeated ID fails visibly |
| `EvidenceBoundaryTest` | 2 | processor-directed paragraphs excluded with positions kept; ordinary medical instructions remain data |
| `ProviderTest` | 1 | a loopback HTTP server: attempts recorded, key and headers redacted, a resumed run sends nothing |
| `ScanTest` | 2 | only JPEG pages found; transcribe once, then extract, replay and serve the transcript |
| `DuplicateTest` | 1 | a pair needs identity, exposure and event evidence; a shared drug and reaction alone are not enough |
| `ChecksTest` | 3 | all pass on a clean case; every entry in `ALL` has a unique ID, a status and a plain label; each problem named in plain words |
| `ReviewApiTest` | 5 | read contracts and 404; edits persisted per revision, stale writes refused; signing rules and the lock; a broken catalog fails loudly; an invalid edit leaves no decision |
| `AssistantTest` | 4 | streaming, inline citations and offline replay; the offline state and bad questions; all three guardrails; the follow-up marker only at a line start |
| `ReplayTest` | 1 | a changed catalog and a new document through the normal entry point |
| `CorpusReplayTest` | 1 | **golden:** `--mode=replay` into a temp folder equals every committed file in `out/` (as JSON, and no `\r`) |
| **Total** | **63** | |

**The attack: "The model returns perfect JSON with a wrong value. What stops it?"** Only what is checkable. A range or option check catches an impossible value; a plausible wrong value passes. D05 says 54 in the header and 45 in the narrative; the model chose 54 at high, the number really is in the cited passage, and it cost -2. Catching that needs a check across the whole report, and the reviewer.

**The attack: "Temperature 0, so why record?"** Sampling settings don't freeze the runtime, quantization, provider or version. The recording freezes the model's output; everything after it is deterministic Java, and the golden test proves replay is byte-identical.

**The attack: "Where is a field ID hard-coded?"** Nowhere in the Java or `ui/`. `Prompt` sends `catalog.fields`, `Extraction` loops over them, `Rules` switches on `type`, `Duplicates` and `Checks` reason by type and section, the desk groups by `catalog.sections`. The only literal IDs are in test catalogs.

**Check.** The model proposes `{"value": 130, "confidence": "high", "quotes": [8]}` for age. What is in the output?
<details><summary>Answer</summary>

`{"status": "unknown", "note": "Value is outside the catalog range."}`. The catalog says 0 to 120, and an unknown scores better than a wrong value.
</details>

**Check.** Why must masking keep passage IDs stable instead of deleting the paragraph?
<details><summary>Answer</summary>

IDs map to offsets in the original file. Deleting passages would renumber everything after them, and replay compares the recorded numbered passages with today's index. The placeholder keeps every ID and offset in place.
</details>

**Check.** You add a field with type `integer` and `validation: {"pattern": "..."}`. What happens on the next replay?
<details><summary>Answer</summary>

Replay stops before reading any recording: `CatalogCheck` reports the field can't use `pattern` with type integer, naming it. `/api/catalog` returns 500 with the same message, and the desk shows "Couldn't load the workspace" with the reason.
</details>

### The 29 UI tests

| File | Checks |
|---|---|
| `App.test.tsx` | loading and empty states; the reason for a case-free report; retry after a failed load; saving updates progress; the catalog-drift banner; a transcribed scan and its link; a signed case is locked and names the signer; the highlights switch is remembered |
| `Source.test.tsx` | every cited passage highlighted while a later one is targeted; code-point addressing; clicking a quote selects its field |
| `Fields.test.tsx` | conflicts and unknowns under Needs attention keep their alternatives; a catalog field missing from the extraction is shown |
| `FieldEditor.test.tsx` | a typed number is submitted for an added catalog field |
| `ReviewFlow.test.tsx` | the strip with plain-language checks and progress; the summary and the agreement; superscripts select their field; evidence colours once all its fields are decided; the strongest decision wins |
| `AskPanel.test.tsx` | live writing, then linked chips and follow-ups; a refusal inside the stream and an HTTP error before it; event parsing with a partial tail; outlining a passage outside any field's evidence; a guarded refusal excluded from history |
| `Comparison.test.tsx` | both reports compared; the table filters to differences |

Tests stub `fetch` with small fake responses and render real components in jsdom; `localStorage` is stubbed with `vi.stubGlobal`, and `<dialog>` falls back to the `open` attribute.

## 7. Reference: file formats, with real examples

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

## 8. Reference: the REST API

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

## 9. Reference: configuration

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

## 10. Reference: flags, notes and the messages that stop a run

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

## 11. Reference: tools, results and glossary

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

## 12. Reference: scripts, tools and config

| File | What it does |
|---|---|
| `scripts/start.mjs` | `npm start` / `npm run live`: checks JDK 21, `npm ci` if needed, builds the UI and the jar, prints whether the assistant is live, starts the desk |
| `scripts/verify.mjs` | `npm run verify`: deletes `MODEL_ENDPOINT`, then runs backend tests, type check, UI tests, a cold `javac` replay into `.local/verify/out` with `verify.py --compare`, and the scorer; never touches `out/` |
| `scripts/model.mjs` | `npm run model`: starts the local llama.cpp server for the 7B baseline |
| `replay.sh` | compiles `OfflineReplay` with `javac` against `tools/replay-lib/*.jar` and rebuilds `out/` |
| `tools/verify.py` | independent check: every span exact in code points (S03's transcript too), every field present, two folders equal |
| `tools/metrics.py` | tokens, attempts, 429s and latency from the recordings, offline |
| `tools/catalog_drill.py` | writes a changed scratch catalog to `.local/drill/` for rehearsing the catalog task |
| `tools/record_assistant.py` | asks a running live desk the suggested questions so their answers are recorded |
| `tools/browser_smoke.py` | optional Playwright smoke test of the built app |
| `application.properties` | binds 127.0.0.1:8080, serves `file:./dist/`, includes error messages, default `intake.*` paths |
| `.gitattributes` | `eol=lf` everywhere, report `.txt` files `-text` so Git never rewrites their bytes |
| `.github/workflows/verify.yml` | CI on every push: tests, type check, build, replay with a byte-identical `out/`, verifier, scorer, no key |
