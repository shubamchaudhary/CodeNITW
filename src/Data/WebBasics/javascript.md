## Send a question from the browser

A browser often receives data in a shape a Java backend engineer recognizes immediately. An HTTP request arrives as JSON, gets parsed into objects and arrays, and eventually becomes a screen. The unfamiliar part is what happens between those steps. A missing field can be `undefined`, a value from a form may still be a string, and copying an object can leave nested arrays shared.

Follow the handbook assistant from a form submission to a list of passages. These are the JavaScript concepts that explain real UI bugs and show up again when writing React or Node.

### js01 | Primitive values and objects

JavaScript has **8 types**: seven **primitives** and one **object** type. JavaScript is **dynamically typed**: the type belongs to the value, not the variable, so one variable can hold a number now and a string later.

| Type | Example | `typeof` | What it is |
|---|---|---|---|
| `string` | `"hi"` | `"string"` | text, immutable |
| `number` | `42`, `3.14`, `NaN`, `Infinity` | `"number"` | one 64-bit float type for all numbers |
| `bigint` | `9007199254740993n` | `"bigint"` | integers beyond 2^53 − 1 |
| `boolean` | `true`, `false` | `"boolean"` | |
| `undefined` | `let x;` | `"undefined"` | declared but no value yet |
| `null` | `null` | `"object"` (a historical bug) | an intentional "no value" |
| `symbol` | `Symbol("id")` | `"symbol"` | a guaranteed-unique value |
| **object** | `{}`, `[]`, `() => {}`, `new Date()`, `Map` | `"object"` / `"function"` | everything that isn't a primitive |

**Primitives vs objects**, the part interviewers follow up on:
- Primitives are **immutable**: `str.toUpperCase()` returns a new string and never changes `str`.
- Primitives are compared **by value**; objects **by reference** (are they the same object in memory?).

```js
"a" === "a";               // true: same value
({}) === ({});             // false: two different objects
const a = [1]; const b = a;
a === b;                   // true: same reference
b.push(2); a;              // [1, 2]: one array, two names
```

### js13 | Declaring variables with let, const and var

| | `var` | `let` | `const` |
|---|---|---|---|
| Scope | function | block `{}` | block `{}` |
| Hoisted | yes, initialised to `undefined` | yes, but uninitialised (TDZ) | yes, but uninitialised (TDZ) |
| Redeclare in the same scope | allowed | error | error |
| Reassign | allowed | allowed | **not allowed** |
| Creates a property on `window` at top level | yes | no | no |

```js
if (true) { var a = 1; let b = 2; }
console.log(a); // 1  (var leaks out of the block)
console.log(b); // ReferenceError

console.log(c); // undefined (hoisted var)
var c = 3;

const d = 1;
d = 2;          // TypeError: Assignment to constant variable
```

Modern style: **`const` by default, `let` when you need to reassign, never `var`.**

### js02 | Copying a value and sharing an object

JavaScript always **passes by value**. For objects, though, the value being copied *is a reference*, often called "pass by sharing".

```js
function change(n, obj) {
  n = 100;           // changes the local copy only
  obj.name = "B";    // mutates the shared object -> visible outside
  obj = { name: "C" }; // rebinds the local variable only -> NOT visible outside
}
let x = 1, o = { name: "A" };
change(x, o);
console.log(x, o.name); // 1 "B"
```

- Primitives: the function gets a copy, so the caller never sees a change.
- Objects: the function gets a copy of the **reference**. Mutating through it is visible to the caller; reassigning the parameter is not.

The same applies to assignment: `const b = a` (where `a` is an object) shares one object, it doesn't copy it.

### js03 | Missing values in an API response

- **undefined**: declared but not assigned; also what a function returns with no `return`, a missing argument, or a missing property.
- **null**: assigned on purpose to mean "no value / empty".
- **undeclared**: never declared at all. Reading it throws `ReferenceError`.

```js
let a;            // undefined
let b = null;     // null
console.log(c);   // ReferenceError: c is not defined

typeof a;         // "undefined"
typeof b;         // "object"  (a historical bug)
typeof c;         // "undefined" (typeof does not throw for undeclared names)

null == undefined;  // true  (loose equality treats them as equal)
null === undefined; // false
```

Rule of thumb: let the engine produce `undefined`, use `null` yourself when you mean "empty".

### js05 | Strict equality and type conversion

- `===` (**strict equality**): true only if the type and value match. No conversion.
- `==` (**loose equality**): converts the operands to a common type first (**type coercion**), then compares.

```js
0 == "0";            // true   (string -> number)
0 == "";             // true   ("" -> 0)
"0" == "";           // false  (both strings, compared as strings)
false == "0";        // true   (false -> 0, "0" -> 0)
null == undefined;   // true   (special rule)
null == 0;           // false  (null only loosely equals undefined)
NaN == NaN;          // false  (NaN equals nothing)
[1] == 1;            // true   ([1] -> "1" -> 1)
```

Coercion rules for `==`, roughly: `null`/`undefined` only equal each other; a boolean becomes a number; when a string meets a number, the string becomes a number; an object becomes a primitive (via `valueOf` / `toString`).

Use `===` for predictable comparisons. A deliberate exception is `x == null`, which checks for both `null` and `undefined` at once.

### js06 | Truthiness in conditional rendering

In a boolean context (`if`, `&&`, `||`, `!`) every value converts to `true` or `false`.

There are exactly **8 falsy values**:
`false`, `0`, `-0`, `0n`, `""`, `null`, `undefined`, `NaN`.

**Everything else is truthy**, including some surprises:

```js
Boolean("0");     // true  (non-empty string)
Boolean("false"); // true
Boolean([]);      // true  (empty array is an object)
Boolean({});      // true
```

`!!value` is a common shorthand for converting to a boolean: `!!"hi" === true`.

Gotcha: `if (count)` is false for `0`. When `0` is a valid value, check explicitly: `if (count !== undefined)`, or use `??`.

### js10 | Optional fields and fallback values

**`??`** returns the right side only when the left is `null` or `undefined`. `||` falls back on **any** falsy value, which is often a bug:

```js
const count = 0;
count || 10;   // 10  <- wrong if 0 is a valid value
count ?? 10;   // 0   <- correct
```

**`?.`** stops and returns `undefined` if the value before it is `null`/`undefined`, instead of throwing:

```js
const user = { profile: null };
user.profile.name;        // TypeError
user.profile?.name;       // undefined
user.getName?.();         // calls only if getName exists
arr?.[0];                 // safe index access
```

Together: `const city = user?.address?.city ?? "Unknown";`

Logical assignment operators combine these: `a ||= b`, `a &&= b`, `a ??= b` (assign only if `a` is falsy / truthy / nullish).

### js48 | Shallow copies of nested state

First, **assignment is not a copy**: `const b = a` makes both names point at the same object.

- **Shallow copy**: a new top-level object, but nested objects are still **shared**.
- **Deep copy**: everything is copied recursively, so nothing is shared.

```js
const original = { name: "A", address: { city: "Pune" } };

// shallow copies
const s1 = { ...original };
const s2 = Object.assign({}, original);
s1.name = "B";              // original.name stays "A"
s1.address.city = "Delhi";  // original.address.city is now "Delhi"! (shared)

// deep copy
const d = structuredClone(original);
d.address.city = "Mumbai";  // original is unaffected
```

Deep copy options:
- **`structuredClone(obj)`**: built in; handles Dates, Maps, Sets and circular references. It can't copy functions or DOM nodes.
- `JSON.parse(JSON.stringify(obj))`: loses `undefined`, functions and Symbols, turns Dates into strings, and throws on circular references.
- A recursive function, or lodash's `cloneDeep`.

Array shallow copies: `[...arr]`, `arr.slice()`, `Array.from(arr)`.

#### Diagnose a setting that changes itself

```js
const saved = { limit: 0, filters: { team: "all" } };
const draft = { ...saved };
draft.filters.team = "hr";
const limit = draft.limit ?? 5;
```

The limit remains zero. Using `|| 5` would replace a deliberate zero with five. The surprising change is `saved.filters.team`, which now contains `"hr"`. Spread creates a new outer object while keeping the nested reference. To edit one filter, build `{ ...saved, filters: { ...saved.filters, team: "hr" } }`. That copies precisely the path being changed. For a React state update the new references also tell the UI that relevant data changed.

When a numeric HTML input supplies the string `"0"`, strict comparison with the number `0` is false. Parse and validate where the input enters the application. Relying on coercion throughout the UI makes a bad request harder to diagnose.

[MDN on grammar and types](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Grammar_and_types)

## Functions, scope and transforming API data

The server returned ten passages. The UI needs titles for the three visible hits, a click handler for each row, and a callback that still knows which document was clicked. The first problem is an array transformation. The second and third depend on function values and closures. These ideas connect small language exercises to ordinary frontend work.

### js15 | Lexical and block scope

**Scope** decides where a variable can be accessed.

- **Global scope**: declared outside every function or block. Visible everywhere.
- **Function scope**: declared inside a function (`var`, `let`, `const`). Visible only in that function.
- **Block scope**: `let`/`const` inside `{ }` (if, for, plain blocks). Visible only in that block. `var` ignores blocks.
- **Module scope**: top-level variables in an ES module are private to that module.

```js
const g = "global";
function f() {
  const fn = "function";
  if (true) {
    const blk = "block";
    var v = "var";       // function-scoped despite being inside the if
  }
  console.log(v);        // "var"
  console.log(blk);      // ReferenceError
}
```

JavaScript uses **lexical (static) scoping**: what a function can see is decided by **where it is written** in the code, not where it is called from.

### js17 | Hoisting and initialization

Before code runs, the engine sets up memory for every declaration in a scope. This makes declarations behave as if they were "moved to the top". Only the **declaration** is hoisted, not the initialisation.

```js
console.log(a);   // undefined   (var: hoisted and initialised to undefined)
var a = 5;

sayHi();          // "hi"        (function declaration: fully hoisted with its body)
function sayHi() { console.log("hi"); }

console.log(b);   // ReferenceError (let/const: hoisted but not initialised, TDZ)
let b = 1;

greet();          // TypeError: greet is not a function
var greet = function () {};  // only `var greet` is hoisted (as undefined)

new Foo();        // ReferenceError: classes are in the TDZ too
class Foo {}
```

Summary: `var` → `undefined`; function declarations → usable before their line; `let`/`const`/`class` → TDZ error.

### js25 | Arrow functions and their surrounding scope

```js
const add = (a, b) => a + b;          // implicit return
const toObj = (id) => ({ id });       // wrap an object literal in ()
```

| | Regular function | Arrow function |
|---|---|---|
| `this` | set by **how it's called** | **inherited** from the surrounding scope (lexical) |
| `arguments` | yes | no (use `...rest`) |
| Usable with `new` | yes | no (TypeError) |
| `prototype` property | yes | no |
| Good as an object method | yes | usually no |

The key difference is `this`:

```js
const timer = {
  seconds: 0,
  start() {
    setInterval(() => {
      this.seconds++;     // arrow: `this` is timer
    }, 1000);
  },
};

const obj = {
  name: "A",
  hi: () => console.log(this.name),  // `this` is NOT obj (it's outer this)
};
```

Use arrows for callbacks; use regular functions or method shorthand for object methods and constructors.

### js35 | Closures and captured variables

A **closure** is a function **together with the variables from the scope it was created in**. The function keeps access to those variables even after the outer function has returned.

```js
function makeCounter() {
  let count = 0;               // lives on after makeCounter returns
  return function () {
    count++;
    return count;
  };
}
const c1 = makeCounter();
c1(); // 1
c1(); // 2
const c2 = makeCounter();
c2(); // 1, a separate closure with its own `count`
```

How it works: every function stores a hidden reference to its **lexical environment** (the variables around it when it was created). As long as the function is reachable, that environment can't be garbage collected.

Closures capture **variables, not values**. If the variable changes later, the closure sees the new value.

Every JS function is technically a closure. The word matters when a function **outlives** the scope it was defined in.

### js36 | Loop bindings in delayed callbacks

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 0);
}
// 3 3 3

for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log(j), 0);
}
// 0 1 2
```

- With `var`, there is **one** `i` shared by the whole function. The callbacks run after the loop ends, when `i` is already 3, and all three closures point at that same variable.
- With `let`, the loop creates a **new binding of `j` for every iteration**, so each callback closes over its own copy.

Pre-ES6 fix with an IIFE:

```js
for (var i = 0; i < 3; i++) {
  (function (k) { setTimeout(() => console.log(k), 0); })(i);
}
```

This tests closures, scope and the event loop at once.

### js47 | Destructuring a payload

Destructuring unpacks values from arrays, or properties from objects, into variables.

```js
// Arrays: by position
const [first, , third = 0, ...rest] = [10, 20, 30, 40, 50];
// first=10, third=30, rest=[40, 50]

// swap without a temp variable
let a = 1, b = 2;
[a, b] = [b, a];

// Objects: by name, with rename, default and nesting
const user = { id: 1, name: "A", address: { city: "Pune" } };
const { name: userName, role = "user", address: { city } } = user;
// userName="A", role="user", city="Pune"

// in function parameters (very common in React props)
function Card({ title, onClick = () => {} }) {}

// remove a key without mutating
const { id, ...withoutId } = user;
```

Destructuring `null`/`undefined` throws. Guard with defaults: `function f({ a } = {}) {}`.

### js62 | Mapping, filtering and reducing arrays

| Method | Returns | Use for |
|---|---|---|
| `forEach` | `undefined` | side effects (logging, pushing elsewhere) |
| `map` | a **new array**, same length | transforming every item |
| `filter` | a **new array**, a subset | keeping the items that pass a test |
| `reduce` | **one value** (any type) | summing, grouping, building objects |
| `find` / `findIndex` | the first match / its index | lookup |
| `some` / `every` | boolean | "any?" / "all?" checks (they short-circuit) |

```js
const orders = [{ amt: 100, paid: true }, { amt: 50, paid: false }];

orders.map((o) => o.amt);                       // [100, 50]
orders.filter((o) => o.paid);                   // [{ amt: 100, ... }]
orders.reduce((sum, o) => sum + o.amt, 0);      // 150
orders.some((o) => !o.paid);                    // true

// group by with reduce
const byStatus = orders.reduce((acc, o) => {
  const k = o.paid ? "paid" : "due";
  (acc[k] ||= []).push(o);
  return acc;
}, {});
```

None of these mutate the array. You **can't `break` out of `forEach`**; use `for...of`, `some` or `find` when you need to stop early. Always pass an initial value to `reduce`; without one, an empty array throws.

### js64 | Mutation when changing a list

- **`slice(start, end)`**: returns a **copy** of a portion. The original is **untouched**. `end` is exclusive.
- **`splice(start, deleteCount, ...items)`**: **changes the original**: removes and/or inserts items in place, and returns the removed items.

```js
const a = [1, 2, 3, 4, 5];
a.slice(1, 3);        // [2, 3]          a unchanged
a.slice(-2);          // [4, 5]

const b = [1, 2, 3, 4, 5];
b.splice(1, 2);       // returns [2, 3]; b is now [1, 4, 5]
b.splice(1, 0, 9);    // inserts 9; b is now [1, 9, 4, 5]
```

**Mutating** methods: `push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill`, `copyWithin`.
**Non-mutating**: `map`, `filter`, `reduce`, `slice`, `concat`, `flat`, plus ES2023's `toSorted`, `toReversed`, `toSpliced` and `with(index, value)`.

This matters in React: never call `sort()` or `push()` directly on state. Copy first, or use the non-mutating versions.

#### Trace a callback after the loop finishes

```js
function buildRows(hits, openDocument) {
  return hits.filter(hit => hit.visible).map(({ id, title }) => ({
    title,
    open: () => openDocument(id),
  }));
}
```

`filter` decides which hits survive. `map` produces one row object per surviving hit. Each call to the mapping function has its own `id` binding. When a user clicks a row later, its callback can still read that binding. Storing `openDocument(id)` directly in the object would call it while building the rows and store the return value. Passing a function postpones that action until the click.

That explains a common React symptom too. If navigation happens during rendering, inspect whether a handler prop contains a function or the result of calling one. Then check which variable the callback captured. A closure can preserve exactly the value the user clicked even after the array has been reordered.

[MDN on closures](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures) · [Array methods](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array)

## Promises, the event loop and cancellation

A user types a second search before the first search returns. Both calls can succeed, yet the UI can display an older answer. To explain this, separate three moments. JavaScript starts a request, the host handles I/O, and a continuation later runs on the JavaScript thread. Starting first says nothing about which response will finish first.

### js78 | The event loop and the call stack

The event loop decides **what runs next** on the single JS thread.

![The call stack, host APIs, microtask queue and task queue](/docs-img/js-01/event-loop.jpg)

The pieces:
- **Call stack**: the code running now.
- **Host APIs** (browser Web APIs or Node's libuv): timers, network, I/O, running outside the stack.
- **Task (macrotask) queue**: callbacks from `setTimeout`, `setInterval`, I/O, UI events, `MessageChannel`.
- **Microtask queue**: promise callbacks (`then`/`catch`/`finally`, the code after `await`), `queueMicrotask`, `MutationObserver`.

The loop:
1. Run one task until the call stack is empty (the first task is the script itself).
2. Run **all** microtasks, including any that are added while draining.
3. The browser may **render** (style, layout, paint; `requestAnimationFrame` runs just before).
4. Take the next task and repeat.

```js
console.log("A");
setTimeout(() => console.log("B"), 0);
Promise.resolve().then(() => console.log("C"));
console.log("D");
// A D C B: sync first, then microtasks, then the next task
```

Consequences: long synchronous code freezes the page; an endless chain of microtasks can **starve** rendering and timers; `setTimeout(fn, 0)` means "after the current task and all its microtasks".

### js79 | Promise microtasks and timer tasks

- **Macrotasks (tasks)**: `setTimeout`, `setInterval`, I/O, UI events, `setImmediate` (Node). **One** runs per loop turn.
- **Microtasks**: promise reactions, `await` continuations, `queueMicrotask`, `MutationObserver`. **All** of them run after each task, before the next task or a render.

```js
console.log("1");

setTimeout(() => console.log("2"), 0);

Promise.resolve()
  .then(() => console.log("3"))
  .then(() => console.log("4"));

queueMicrotask(() => console.log("5"));

(async () => {
  console.log("6");               // sync until the first await
  await null;
  console.log("7");               // microtask
})();

console.log("8");
```

Output: **1 6 8 3 5 7 4 2**

Why:
- Synchronous code first: 1, 6 (an async function runs synchronously until its first `await`), 8.
- Microtasks in the order they were queued: 3, 5, 7. Then 4, because it was only queued when 3's callback finished.
- Then the next task: 2.

### js69 | The three states of a promise

A **Promise** is an object representing the **future result** of an async operation.

States:
- **pending**: not finished yet
- **fulfilled**: succeeded, with a value
- **rejected**: failed, with a reason (an error)

Once fulfilled or rejected, it's **settled**, and it never changes again. Calling `resolve` or `reject` a second time is ignored.

```js
const p = new Promise((resolve, reject) => {
  // the executor runs IMMEDIATELY (synchronously)
  setTimeout(() => {
    Math.random() > 0.5 ? resolve("ok") : reject(new Error("fail"));
  }, 1000);
});

p.then((v) => console.log(v))
 .catch((e) => console.error(e.message))
 .finally(() => console.log("done either way"));
```

Key facts:
- `.then`/`.catch` callbacks always run **asynchronously**, as **microtasks**, even if the promise is already settled.
- If the executor throws, the promise is rejected.
- `Promise.resolve(5)` creates a fulfilled promise. If given a promise or a thenable, it adopts its eventual outcome. `Promise.reject(error)` creates a rejected promise.

### js70 | Returning values through a promise chain

`.then()` **always returns a new promise**, which settles with whatever the callback returns:
- a **value** → the next `then` receives it;
- a **promise** → the chain **waits** for it, then passes its result on;
- a **throw** → the chain skips to the next `catch`.

```js
fetch("/user")
  .then((res) => res.json())             // returns a promise, so it's awaited
  .then((user) => user.id)               // returns a value
  .then((id) => fetch(`/orders/${id}`))
  .then((res) => {
    if (!res.ok) throw new Error(res.status); // jump to catch
    return res.json();
  })
  .catch((err) => {
    console.error(err);
    return [];                           // recover: the chain continues fulfilled
  })
  .then((orders) => render(orders))
  .finally(() => hideSpinner());          // runs regardless; passes the value through
```

Common bug: **forgetting to `return`** inside `then`. The next step then runs immediately with `undefined` instead of waiting.

### js73 | Awaiting a promise and propagating errors

`async/await` is syntax built **on top of promises** that makes async code read like synchronous code.

- An `async` function **always returns a promise**. Returning `x` resolves it with `x`; throwing rejects it.
- `await p` **pauses that function** (not the whole thread) until `p` settles, then gives back the value or **throws** the rejection reason.

```js
async function loadDashboard(id) {
  try {
    const user = await getUser(id);          // pause here
    const orders = await getOrders(user.id);
    return { user, orders };                 // resolves the returned promise
  } catch (err) {
    console.error("failed", err);            // catches rejections from either await
    throw err;
  }
}
```

Under the hood, everything after an `await` is scheduled as a **microtask continuation**, much like `.then`. While the function is paused, the event loop runs other work.

`return await` vs `return`: inside a `try`, you need `return await p` for the `catch` to catch `p`'s rejection. Outside a try they behave the same.

Top-level `await` works in ES modules.

### js71 | Combining independent promises

All take an iterable of promises:

| Method | Resolves when | Rejects when |
|---|---|---|
| `Promise.all` | **all** fulfil → array of values (in input order) | **any one** rejects (fail-fast) |
| `Promise.allSettled` | **all** settle → array of `{status, value \| reason}` | never |
| `Promise.race` | the **first to settle** (fulfil or reject) wins | if the first to settle rejects |
| `Promise.any` | the **first to fulfil** | **all** reject → `AggregateError` |

```js
const [user, posts] = await Promise.all([getUser(), getPosts()]); // parallel, needs both

const results = await Promise.allSettled(urls.map((u) => fetch(u)));
const ok = results.filter((r) => r.status === "fulfilled");      // partial success is fine

const data = await Promise.race([
  fetch(url),
  new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000)),
]);                                                             // a timeout pattern

const fastest = await Promise.any([mirror1(), mirror2()]);      // first success wins
```

### js72 | Cancelling an in-flight request

**No.** `Promise.all` rejects as soon as one input rejects, but the other operations **keep running**: promises have no built-in cancellation. Their results are simply ignored.

To actually cancel work, use **`AbortController`**:

```js
const controller = new AbortController();

fetch("/api/search?q=re", { signal: controller.signal })
  .then((r) => r.json())
  .catch((err) => {
    if (err.name === "AbortError") return;  // cancelled on purpose
    throw err;
  });

controller.abort();   // cancels the request; the fetch promise rejects with AbortError

// timeout helper
fetch(url, { signal: AbortSignal.timeout(5000) });
```

Typical uses: cancelling stale search requests while the user types, aborting fetches when a React component unmounts, and pairing with `Promise.all` to cancel siblings once one fails (share one controller across them).

#### Walk through an out-of-order search

At 0 ms the user searches for “leave”. At 20 ms they refine it to “parental leave”. The second request finishes at 100 ms and the first at 300 ms. If both continuations write to the same results panel, the first query wins by finishing last. Promise scheduling is working exactly as designed.

Give each search an `AbortController` and abort the previous search when a replacement starts. Where the operation cannot be cancelled, compare a request ID against the current ID before updating the screen. Apply that check to loading and error state too. Otherwise the old request's `finally` can hide the new request's spinner. A click that submits a write is a different case. Cancelling the browser wait does not prove the server cancelled an action it already received.

An interview follow-up often changes the dependency graph. If two panels need independent results, start both requests together. If one call needs an ID returned by the other, preserve their order. Promise combinators express the application's success policy; they cannot remove a data dependency.

[MDN on using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises) · [AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)

## Browser events and the HTTP contract

Follow a submit event from the form to the network inspector. Identify what the browser would normally do, what your handler changes, which origin receives the request and how JavaScript reads the response. This is enough to distinguish a frontend event bug, a browser access rule and a real error from the backend.

### js83 | The DOM and the browser environment

The **DOM** (Document Object Model) is the browser's **tree of objects** representing the HTML page. JS reads and changes the page through it.

```js
const list = document.querySelector("#list");
const item = document.createElement("li");
item.textContent = "New";
list.appendChild(item);
```

- **`window`**: the global object of the browser tab. It holds global variables and the browser APIs: `setTimeout`, `fetch`, `localStorage`, `location`, `history`, `innerWidth`, and `document`.
- **`document`**: a property of window. It's the root of the DOM, used for finding and changing elements.

`window.document === document`. The rest of `window` (location, history, navigator, screen) is called the **BOM** (Browser Object Model).

Also know: `querySelector` (first match, any CSS selector) vs `getElementById`; `querySelectorAll` returns a **static** NodeList, while `getElementsByClassName` returns a **live** HTMLCollection.

### js84 | Event propagation through the document

When you click an element, the event travels in **three phases**:

1. **Capturing**: from `window` **down** through the ancestors to the target.
2. **Target**: at the element that was clicked.
3. **Bubbling**: back **up** from the target through its ancestors to `window`.

Listeners run in the **bubbling** phase by default. Pass `{ capture: true }` to run in the capturing phase.

```html
<div id="outer"><button id="btn">Click</button></div>
```
```js
outer.addEventListener("click", () => console.log("outer capture"), { capture: true });
outer.addEventListener("click", () => console.log("outer bubble"));
btn.addEventListener("click", () => console.log("button"));
// Click: outer capture -> button -> outer bubble
```

- `event.target`: the element that started the event.
- `event.currentTarget`: the element whose listener is running now.
- A few events don't bubble (`focus`, `blur`, `mouseenter`); use `focusin`/`focusout` instead.

### js86 | Preventing a default action

- **`event.preventDefault()`**: stops the **browser's default action** (submitting a form, following a link, a checkbox toggling). The event **still propagates**.
- **`event.stopPropagation()`**: stops the event **travelling further** up or down the DOM. Parent listeners won't run, but the default action still happens.
- **`stopImmediatePropagation()`** also stops the other listeners on the same element.

```js
form.addEventListener("submit", (e) => {
  e.preventDefault();         // handle with JS instead of reloading the page
  submitViaFetch(new FormData(form));
});

modal.addEventListener("click", (e) => {
  e.stopPropagation();        // a click inside the modal shouldn't reach the backdrop's close handler
});
```

`return false` in an inline/jQuery handler did both. In `addEventListener` it does neither, so call them explicitly.

### js91 | Fetch, status codes and response bodies

```js
async function getUser(id) {
  const res = await fetch(`/api/users/${id}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {                          // res.ok is true only for status 200-299
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();                      // reading the body is a second async step
}

await fetch("/api/users", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "A" }),
  credentials: "include",                 // send cookies cross-origin
});
```

- `fetch` returns a promise that **only rejects on network failures** (offline, DNS, CORS blocked, aborted). An HTTP **404 or 500 still fulfils**, so you have to check `res.ok` / `res.status` yourself.
- The body is a stream and can be read once: `res.json()`, `res.text()`, `res.blob()`.
- Compared with `XMLHttpRequest`, fetch is promise-based and cleaner. Axios adds automatic JSON parsing, rejection on non-2xx, interceptors and timeouts.

### js90 | Origins and CORS

The **same-origin policy** stops a page from **reading responses** from a different origin. The origin is **protocol + host + port**: `https://a.com` and `https://api.a.com` are different origins. It prevents a malicious site from reading your bank's data using your logged-in cookies.

**CORS** (Cross-Origin Resource Sharing) lets the **server** opt in to cross-origin access with response headers:

```
Access-Control-Allow-Origin: https://app.example.com
Access-Control-Allow-Methods: GET, POST, PUT
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Allow-Credentials: true
```

- **Simple requests** (GET or POST with basic headers) go straight out; the browser blocks reading the response if the headers don't allow it.
- **Preflight**: for other methods (PUT, DELETE), custom headers or a JSON content-type, the browser first sends an **`OPTIONS`** request to ask permission.
- With credentials (cookies), `Allow-Origin` can't be `*`.

Key point: CORS is **enforced by the browser**. Server-to-server calls (or curl) aren't affected. The fix for a CORS error belongs on the **server**, not in frontend code.

### js89 | Cookies and browser storage

| | Cookie | localStorage | sessionStorage |
|---|---|---|---|
| Capacity | ~4 KB | ~5–10 MB | ~5 MB |
| Expiry | set by `Expires`/`Max-Age` (or the session) | **never** (until cleared) | when the **tab closes** |
| Sent to the server | **automatically, with every request** to that domain | no | no |
| Scope | domain + path | origin, shared by every tab | origin + **that tab only** |
| Readable from JS | yes, unless `HttpOnly` | yes | yes |

```js
localStorage.setItem("theme", "dark");
JSON.parse(localStorage.getItem("cart") ?? "[]");   // stores strings only
sessionStorage.setItem("step", "2");
document.cookie = "lang=en; Max-Age=86400; Path=/; Secure; SameSite=Lax";
```

Security:
- Store **auth tokens in `HttpOnly; Secure; SameSite` cookies**: JS can't read them, so XSS can't steal them.
- Anything in localStorage is readable by any script on the page, including injected ones.
- Cookies are sent automatically, which is why CSRF protection (`SameSite`, CSRF tokens) is needed.

#### The function behind an Ask button

```js
// handbook.js
export async function askHandbook(question, signal) {
  const response = await fetch("/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (!response.ok) throw new Error("Handbook request failed: " + response.status);
  const data = await response.json();
  return data.answer;
}
```

A form can call this helper after `event.preventDefault()`. A valid JSON response with status 200 returns an answer string. An invalid request that receives 422 reaches the explicit status check. A network interruption rejects the fetch. A successful connection that returns malformed JSON can still fail while reading the body.

If the browser reports a CORS problem, inspect the frontend origin and API origin, the preflight if one was sent, and the server's allowed origins. A request that works in a command-line client can fail in the browser because the browser enforces origin rules. Authentication and authorization still belong on the server.

[MDN on Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch) · [Cross-origin resource sharing](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)

#### A one-minute interview answer

“When the user submits a question, the handler serializes it to JSON and starts a fetch. It gets a promise back, so the browser can handle other events while it waits. When the response arrives, I check the HTTP status before parsing its body. Network errors reject the promise, while a 422 is still an HTTP response. If this is a search box, the user can start a newer query before the older one finishes. I’d cancel the obsolete request or check a request ID before updating the screen. That prevents an old response from replacing a newer answer, even when both requests succeed.”
