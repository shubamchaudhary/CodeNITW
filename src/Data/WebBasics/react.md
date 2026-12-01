## Show the answer in React

Think of the screen as the output of a function. The user has typed a question, the server may be working, and the last successful answer may still be visible. A React component describes the markup that belongs to each situation. Rendering computes that description. The event handler starts the HTTP request.

The Ask button below uses the `askHandbook` helper from the JavaScript guide. Follow the question into the component and the answer back out of the promise. This gives you a concrete example for explaining props, state and one-way data flow in an interview.

### re01 | Components and declarative rendering

React is a **JavaScript library for building user interfaces** out of **components**. It handles the view layer only; routing, data fetching and so on come from other libraries or a framework like Next.js.

Core ideas:
- **Declarative**: you describe *what* the UI should look like for a given state, `UI = f(state)`. React works out the DOM changes. No manual `appendChild`/`classList` bookkeeping.
- **Component-based**: small, reusable, composable pieces (`<Button>`, `<Cart>`), each with its own logic and markup.
- **One-way data flow**: data goes down through props; changes go up through callbacks. That makes the data flow predictable.
- **Efficient updates**: React re-renders components to a lightweight description (elements), **diffs** it against the previous one, and applies only the minimal real DOM changes.

```jsx
function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>;
}
```

Downsides worth admitting: it's only a library (you choose the rest of the stack), JSX and the build tooling, and performance work (memoisation) is sometimes needed for large trees.

### re02 | JSX and JavaScript expressions

**JSX** is a syntax extension that lets you write HTML-like markup inside JavaScript. Browsers don't understand it; a compiler (Babel, SWC, esbuild) turns it into function calls that create **React elements** (plain objects).

```jsx
const el = <h1 className="title">Hello {name}</h1>;

// compiles to (new JSX transform, React 17+):
import { jsx as _jsx } from "react/jsx-runtime";
const el = _jsx("h1", { className: "title", children: ["Hello ", name] });

// which produces a plain object, roughly:
// { type: "h1", props: { className: "title", children: [...] }, key: null }
```

JSX rules:
- Return **one root** element (or a fragment `<>...</>`).
- **Close every tag**: `<img />`, `<br />`.
- **camelCase** attributes: `className`, `htmlFor`, `onClick`, `tabIndex`; `style` takes an object: `style={{ fontSize: 14 }}`.
- `{}` embeds any JS **expression** (not statements like `if`/`for`).
- Component names must start with a **capital letter**: `<MyCard />`. Lowercase means an HTML tag.
- Values in `{}` are **escaped**, which protects against XSS.

### re04 | Inputs from props and memory in state

A component is a function that returns JSX, the HTML-like markup below. **Props** are inputs from a parent. **State** is the component's memory across renders. Here the parent supplies `question` and the button remembers whether it is waiting and what text to show.

```jsx
import { useState } from "react";
import { askHandbook } from "./handbook.js";

export function AskButton({ question }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleClick() {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await askHandbook(question));
    } catch {
      setMessage("Couldn’t load the answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button disabled={busy} onClick={handleClick}>
      {busy ? "Asking…" : "Ask"}
    </button>
    <p aria-live="polite">{message}</p>
  </>;
}
```

`handleClick` is a closure. It can read `question` from the render that created it. A state setter schedules another render. React calls the component again, compares its output with the previous render and updates the parts of the DOM that changed. For a list of chat messages, give each row a stable key such as `message.id` so React can match rows across updates. [React Quick Start](https://react.dev/learn)

### re05 | Lifting shared state to a parent

**One-way data flow**: data moves **down** the tree through props. A child can't change a parent's data directly. It calls a **callback** the parent passed down, and the parent updates its own state. Data changes happen in a predictable place.

**Lifting state up**: when two siblings need the same data, move the state to their **closest common parent** and pass it down.

```jsx
function TemperatureApp() {
  const [celsius, setCelsius] = useState(0);   // lifted to the parent
  return (
    <>
      <CelsiusInput value={celsius} onChange={setCelsius} />
      <Fahrenheit value={celsius * 9 / 5 + 32} />
    </>
  );
}
function CelsiusInput({ value, onChange }) {
  return <input type="number" value={value} onChange={(e) => onChange(+e.target.value)} />;
}
```

There's then a **single source of truth**, so the siblings can never disagree. When lifting gets too deep (prop drilling), consider composition or Context.

### re08 | Stable keys in a list

Keys tell React **which item is which** between renders, so it can match old and new children correctly when a list **changes** (insert, delete, reorder).

```jsx
<ul>
  {todos.map((todo) => (
    <TodoItem key={todo.id} todo={todo} />
  ))}
</ul>
```

Without stable keys, React matches children **by position**. Insert an item at the top and every item "becomes" the next one, so React re-renders (or worse, reuses the wrong state) for all of them.

Rules:
- Unique **among siblings** (not globally).
- **Stable**: the same item keeps the same key across renders. Use the database ID.
- Never generate keys during render (`Math.random()`, `crypto.randomUUID()` inside map): every render would remount every item.
- `key` isn't passed to the component as a prop.

#### Place state where the behavior belongs

Imagine a `QuestionForm` and an `AnswerPanel` rendered side by side. The input draft can live in the form if nobody else needs each keystroke. Once the answer is ready, a common parent can own the answer and pass it to the panel. A callback prop lets the form report success to that parent. Duplicating the answer in both children forces you to keep two copies synchronized.

For a chat transcript, choose the server message ID or a stable client-generated ID as the row key. If you insert a new message at the beginning, every index shifts. React may then reuse a row's local “expanded sources” state for a different message. That bug gives you a concrete explanation for keys beyond “React needs them for performance.”

[React Quick Start](https://react.dev/learn) · [Sharing state between components](https://react.dev/learn/sharing-state-between-components)

## State updates, forms and the render cycle

React gives a running event handler the state values from the render that created it. A setter queues a future update. The difference matters when several token chunks arrive, when the user submits twice, or when two state updates are batched. You can predict the visible result by tracing the queued updates in order.

### re11 | Storing a value with useState

`useState` adds a piece of state to a function component. It returns the **current value** and a **setter**.

```jsx
const [count, setCount] = useState(0);              // initial value
const [user, setUser] = useState(() => loadUser()); // lazy init: runs only on the first render

setCount(5);                    // replace the value
setCount((prev) => prev + 1);   // updater function: based on the latest value
```

How it works:
- React stores state **outside** your function, attached to the component's fiber, in a list ordered by the **call order of the hooks**. That's why hooks can't be called conditionally.
- Calling the setter **schedules** a re-render. It doesn't change the variable in the current render.
- If the new value is the **same** (`Object.is`) as the current one, React skips the re-render.
- The initial value only matters on the first render. Changing it later does nothing; use a `key` to reset.

For complex state with many related fields or transitions, use `useReducer`.

### re12 | State as a render snapshot

Because **state is a snapshot**. Each render has its own fixed `count`. Calling `setCount` asks React to render **again** with a new value; it doesn't change the `count` variable in the render that's already running.

![Three state updates inside a handler all read the state snapshot from that render](/docs-img/re-01/snapshot.jpg)

```jsx
const [count, setCount] = useState(0);

function handleClick() {
  setCount(count + 1);
  console.log(count);        // 0, still this render's snapshot
  setCount(count + 1);
  setCount(count + 1);       // all three compute 0 + 1, so the result is 1, not 3
}

function handleClickFixed() {
  setCount((c) => c + 1);    // updater functions queue up and use the latest value
  setCount((c) => c + 1);
  setCount((c) => c + 1);    // result: 3
}
```

The same snapshot rule explains **stale closures**: a timeout or async callback created during render N sees render N's state, even if it runs later.

To act on the new value, compute it first (`const next = count + 1; setCount(next); use(next);`), or react to it in an effect.

### re13 | Batching updates from one interaction

**Batching**: React groups several state updates into **one re-render** instead of rendering after each one.

```jsx
function handleClick() {
  setCount((c) => c + 1);
  setFlag((f) => !f);
  setName("A");
  // ONE re-render, not three
}
```

- **Before React 18**: batching happened only inside React event handlers. Updates in `setTimeout`, promises or native listeners caused **one render each**.
- **React 18+ (automatic batching)**: updates are batched **everywhere**: timeouts, promises, `fetch().then`, native events.

```jsx
fetch("/api").then(() => {
  setData(d);
  setLoading(false);   // React 18: one render
});
```

To force an immediate synchronous render (rarely needed, e.g. to measure the DOM right after an update): `flushSync(() => setX(1))` from `react-dom`.

### re14 | Immutable changes to arrays and objects

React decides whether to re-render by comparing the old and new state **by reference** (`Object.is`). If you mutate the same object, the reference doesn't change, so React may **skip the update**, and anything that relies on reference changes (memo, effects with deps) breaks.

```jsx
// WRONG
const [user, setUser] = useState({ name: "A", tags: [] });
user.name = "B";
setUser(user);                 // same reference -> no re-render

// RIGHT: create new objects and arrays
setUser({ ...user, name: "B" });
setUser((u) => ({ ...u, tags: [...u.tags, "new"] }));         // add
setItems((items) => items.filter((i) => i.id !== id));        // remove
setItems((items) => items.map((i) => (i.id === id ? { ...i, done: true } : i))); // update one
setUser((u) => ({ ...u, address: { ...u.address, city: "Pune" } }));  // nested update
```

Immutability also gives you cheap change detection, time-travel debugging and predictable renders. For deeply nested updates, **Immer** (built into Redux Toolkit) lets you write "mutating" code that produces immutable copies.

### re16 | Controlled and uncontrolled inputs

**Controlled**: React state is the **single source of truth** for the input's value.

```jsx
function NameForm() {
  const [name, setName] = useState("");
  return <input value={name} onChange={(e) => setName(e.target.value)} />;
}
```

You can validate, format or disable on every keystroke, and the value is always in state.

**Uncontrolled**: the **DOM** keeps the value; you read it when needed through a `ref` or the form data.

```jsx
function QuickForm() {
  const inputRef = useRef(null);
  const submit = (e) => {
    e.preventDefault();
    console.log(inputRef.current.value);
    // or: new FormData(e.currentTarget).get("email")
  };
  return (
    <form onSubmit={submit}>
      <input name="email" ref={inputRef} defaultValue="" />
    </form>
  );
}
```

| | Controlled | Uncontrolled |
|---|---|---|
| Value lives in | React state | DOM |
| Re-renders per keystroke | yes | no |
| Live validation | easy | harder |
| Good for | most forms, dependent fields | simple forms, file inputs (always uncontrolled), big forms (React Hook Form) |

Don't switch an input from uncontrolled to controlled: `value={undefined}` becoming a string triggers a warning. Initialise with `""`.

### re17 | Handling a form submission

```jsx
function SignupForm() {
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});

  // one handler for every field, using the input's name
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((f) => ({ ...f, [name]: type === "checkbox" ? checked : value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();                       // stop the page reload
    const errs = validate(form);
    if (Object.keys(errs).length) return setErrors(errs);
    await api.signup(form);
  };

  return (
    <form onSubmit={handleSubmit}>
      <input name="email" value={form.email} onChange={handleChange} />
      {errors.email && <span>{errors.email}</span>}
      <input name="password" type="password" value={form.password} onChange={handleChange} />
      <button type="submit">Sign up</button>
    </form>
  );
}
```

For larger forms, use **React Hook Form** (uncontrolled inputs, few re-renders) with a schema validator like **Zod**. React 19 adds **form Actions**: `<form action={fn}>` with `useActionState` and `useFormStatus` for pending and error state.

### re18 | What triggers another render

A component re-renders when:
1. **Its state changes** (`setState` with a different value).
2. **Its parent re-renders**. By default **all children re-render**, whether or not their props changed.
3. **A context it consumes** (`useContext`) changes value.
4. (A custom hook it uses changes state; that's really case 1.)

**Props changing is not itself the trigger**: props only change because the parent re-rendered.

```jsx
function Parent() {
  const [n, setN] = useState(0);
  return (
    <>
      <button onClick={() => setN(n + 1)}>+</button>
      <ExpensiveChild />   {/* re-renders on every click, even with no props */}
    </>
  );
}
```

Ways to avoid unnecessary re-renders: move the state down into a smaller component; pass the child as `children` from above (it's then created by a component that didn't re-render); or `React.memo` the child.

"Re-render" means React **calls your function again** and diffs the result. It doesn't necessarily touch the DOM: if nothing changed, the DOM is untouched.

### re19 | Rendering and committing DOM changes

Every update goes through two phases:

1. **Render phase**: React **calls your components** to get new elements, then **diffs** them against the previous tree (reconciliation) to work out the changes.
   - Must be **pure**: no side effects, no DOM mutation, no subscriptions.
   - Can be **paused, interrupted, restarted or thrown away** (concurrent rendering), and runs twice in StrictMode during development.

2. **Commit phase**: React **applies the changes to the real DOM** in one go, then runs effects:
   - DOM mutations
   - Refs are attached
   - `useLayoutEffect` runs (synchronously, **before** the browser paints)
   - The browser paints
   - `useEffect` runs (after the paint)

The commit phase is **synchronous and can't be interrupted**, so users never see a half-updated UI.

That's why side effects go in **effects or event handlers**, never in the component body: the render phase may run more times than you expect.

### re22 | Resetting component state with a key

React keeps a component's state while the **same type stays in the same position with the same key**. Changing the `key` makes React treat it as a **different component**: the old one unmounts (state discarded) and a fresh one mounts.

```jsx
function ChatPage({ contactId }) {
  // Without the key, switching contacts would keep the previous draft message in state.
  return <ChatBox key={contactId} contactId={contactId} />;
}

function ChatBox({ contactId }) {
  const [draft, setDraft] = useState("");   // reset for every new contact
  return <textarea value={draft} onChange={(e) => setDraft(e.target.value)} />;
}
```

This is cleaner than an effect that calls `setDraft("")` when `contactId` changes (an extra render, and a flash of stale state).

Also use it for: resetting a form after submit (`key={submissionCount}`), or restarting an animation.

#### Trace two streamed chunks

Suppose the answer starts as an empty string and a callback registered by the initial render receives `"five"` and then `" days"`. If it twice calls `setAnswer(answer + chunk)` it reads the same captured empty string each time. The last replacement may leave only `" days"`. A functional update, `setAnswer(previous => previous + chunk)`, processes each chunk against the latest queued value. The final text is `"five days"`.

Switching conversations adds a separate concern. A functional update gives you the newest state for that component. It does not know whether the chunk belongs to that conversation. Track the run ID or close the previous stream when switching rooms. Test using two rooms whose chunks arrive in the opposite order to the clicks. That exposes an ownership mistake that a single successful demo will miss.

[State as a snapshot](https://react.dev/learn/state-as-a-snapshot) · [Queueing state updates](https://react.dev/learn/queueing-a-series-of-state-updates)

## Effects, requests and cleanup

A click has a clear cause. It belongs in an event handler. A subscription has a lifetime. It should exist while a room is displayed and close when the room changes or disappears. That is a useful test for deciding when to use an Effect. It also explains dependencies, stale closures and why React asks for cleanup.

### re27 | Consistent hook order

1. **Only call hooks at the top level**: not inside loops, conditions, nested functions, or after an early `return`.
2. **Only call hooks from React function components or custom hooks**, not from regular functions or classes.

Why: React doesn't know hooks by name. It stores each component's hook state in a **list** and matches the calls **by order**: the 1st `useState` call gets slot 1, the 2nd gets slot 2, and so on. If a condition skips a hook on some renders, every later hook reads **another hook's state**.

```jsx
// WRONG
function Profile({ user }) {
  if (!user) return null;                 // early return BEFORE hooks
  const [tab, setTab] = useState("info"); // called on some renders only
}

// RIGHT
function Profile({ user }) {
  const [tab, setTab] = useState("info");
  if (!user) return null;
  // ...
}

// conditional logic goes INSIDE the hook
useEffect(() => {
  if (!user) return;
  track(user.id);
}, [user]);
```

The `eslint-plugin-react-hooks` lint rules (`rules-of-hooks`, `exhaustive-deps`) catch these. The new `use()` API is the one exception that may be called conditionally.

### re28 | Synchronizing with an external system

`useEffect` **synchronises a component with something outside React**: network requests, subscriptions, timers, browser APIs, third-party widgets, the document title.

```jsx
useEffect(() => {
  // runs AFTER React commits and the browser paints
  const conn = createConnection(roomId);
  conn.connect();
  return () => conn.disconnect();      // cleanup
}, [roomId]);                          // re-run when roomId changes
```

The mental model: don't think in lifecycles ("on mount"); think "**keep X in sync with these values**". React runs the effect after a render whose deps changed, and runs the **cleanup** before the next run and on unmount.

What it's **not** for:
- Computing values from props or state: calculate them during render.
- Handling user events (a click → API call belongs in the event handler).
- Resetting state when a prop changes: use `key`.

Effects run **only on the client** (not during SSR), and twice on mount in StrictMode (development) to check your cleanup.

### re29 | Effect dependencies and captured values

```jsx
useEffect(() => { /* ... */ });            // no array: runs after EVERY render
useEffect(() => { /* ... */ }, []);        // empty: runs once after mount (+ cleanup on unmount)
useEffect(() => { /* ... */ }, [a, b]);    // runs after mount and whenever a or b changed
```

- React compares each dependency with its previous value using **`Object.is`** (reference equality for objects and functions).
- **Every reactive value used inside the effect** (props, state, and functions or values derived from them during render) must be listed. Leaving one out causes **stale values**; the `exhaustive-deps` lint rule warns you.
- Objects or functions created during render are **new every render**, so they make the effect run every time:

```jsx
const options = { roomId };                // new object every render
useEffect(() => connect(options), [options]); // runs on every render!

// fix: depend on primitives, or create the object inside the effect
useEffect(() => {
  const options = { roomId };
  connect(options);
}, [roomId]);
```

Don't silence the lint rule to "run it once"; restructure the code instead (move values inside the effect, use updater functions, or `useCallback`/`useMemo`).

### re30 | Cleaning up a subscription

The function you **return** from an effect is the **cleanup**. React calls it:
- **before re-running** the effect (when deps change), and
- when the component **unmounts**.

It undoes whatever the effect set up, so you don't get leaks, duplicate subscriptions or updates after unmount.

```jsx
useEffect(() => {
  const id = setInterval(tick, 1000);
  window.addEventListener("resize", onResize);
  const unsubscribe = store.subscribe(onChange);
  return () => {
    clearInterval(id);
    window.removeEventListener("resize", onResize);
    unsubscribe();
  };
}, []);
```

Order when `roomId` changes from "a" to "b": render with "b" → commit → **cleanup with "a"** (the old closure) → effect with "b".

Without cleanup: intervals pile up, listeners multiply, sockets stay open, and `setState` gets called on unmounted components. StrictMode's double-mount exists to catch exactly this.

### re32 | Recognizing a stale closure

Every render creates **new functions that close over that render's props and state**. If a function from an **old render** runs later (in a timer, a subscription, or an effect with missing deps), it sees **old values**.

```jsx
function Counter() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setCount(count + 1);      // `count` is always 0 here (from the first render)
    }, 1000);
    return () => clearInterval(id);
  }, []);                        // count is missing from the deps -> stale

  return <h1>{count}</h1>;       // stuck at 1
}
```

Fixes:
1. **Updater function**, so you don't need to read the state at all:
   ```jsx
   setCount((c) => c + 1);
   ```
2. **Add the dependency**: `[count]`. Correct, but it re-creates the interval every tick.
3. **A ref for the latest value**, when a long-lived callback must read current state without re-subscribing:
   ```jsx
   const latest = useRef(count);
   latest.current = count;           // update after each render (or in an effect)
   // inside the long-lived callback: read latest.current
   ```
4. `useReducer`: `dispatch` is stable, and the reducer always gets the current state.

Stale closures are the most common hooks bug in interviews. Explain it as "each render's functions see that render's snapshot".

### re33 | Aborting obsolete data requests

```jsx
function UserProfile({ userId }) {
  const [user, setUser] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(`/api/users/${userId}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((nextUser) => { if (!controller.signal.aborted) setUser(nextUser); })
      .catch((e) => { if (!controller.signal.aborted) setError(e); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();   // cancel when userId changes or on unmount
  }, [userId]);
  // render the loading / error / user states...
}
```

The **race condition**: `userId` changes 1 → 2 quickly. Request 1 is slow, request 2 is fast. Without cleanup, request 1 finishes **last** and overwrites the screen with the **wrong user**. Aborting (or an `ignore = true` flag set in the cleanup) discards stale responses.

Other pitfalls: no loading or error states, request waterfalls, no caching, double fetch in StrictMode. In real apps, prefer **TanStack Query** / SWR or your framework's data loading, which handle caching, deduplication, retries, cancellation and refetching.

### re34 | Deriving values during render

Many effects are unnecessary. They add an extra render and bugs. The common anti-patterns:

```jsx
// 1. Derived state: calculate during render instead
const [fullName, setFullName] = useState("");
useEffect(() => setFullName(first + " " + last), [first, last]); // BAD
const fullName = first + " " + last;                             // GOOD

// 2. Expensive derived value: useMemo, not effect + state
const visible = useMemo(() => filterTodos(todos, tab), [todos, tab]);

// 3. Reacting to a user action: do it in the event handler
useEffect(() => { if (submitted) api.post(form); }, [submitted]); // BAD
const handleSubmit = () => api.post(form);                         // GOOD

// 4. Resetting state when a prop changes: use key
<Profile key={userId} userId={userId} />

// 5. Telling the parent about a change: call its callback in the same handler
const toggle = () => { const next = !on; setOn(next); onChange(next); };
```

Rule of thumb: you need an effect only to **synchronise with an external system** (network, DOM APIs, subscriptions, timers). If the logic is "when X changes, update state Y", it almost certainly belongs in render or in an event handler.

### re24 | Development checks in Strict Mode

`<StrictMode>` is a **development-only** tool that surfaces bugs early. It renders nothing visible and has no effect in production.

In development it:
- **Renders components twice** to expose impure render logic (side effects in render, mutations).
- **Runs effects twice on mount** (mount → unmount → mount) to expose **missing cleanup**. If your subscription doubles or a connection isn't closed, your effect has no proper cleanup.
- Warns about deprecated APIs (legacy lifecycles, string refs, `findDOMNode`).

```jsx
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
```

An extra development setup can expose a missing cleanup. In production an Effect can still run again when dependencies change or a component remounts. Pair each setup with the cleanup its resource requires.

#### Explain what happens when the room changes

Start with an open connection to room A. A render for room B commits. For an Effect that depends on `roomId`, React runs the cleanup from the previous setup, which closes A, and runs the new setup for B. On unmount it closes B. An empty dependency array would leave a subscription tied to the first room if the same component instance stayed mounted.

If the server recorded two paid generations on initial load, look for a POST triggered by mounting. In development Strict Mode can run an extra setup-and-cleanup cycle. A user's explicit Ask action belongs in its click or submit handler. A stream subscription opened by an Effect should tolerate being set up and cleaned up again. For an irreversible server operation, the backend may also need an idempotency key because network retries can occur outside React.

[Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects) · [Separating events from Effects](https://react.dev/learn/separating-events-from-effects)

## State ownership, performance and testing

A backend engineer reviewing a chat screen can ask four practical things. Who owns the input? Who owns the fetched history? Which part of the screen really needs to render for each new chunk? Which user-visible behavior would catch a regression? The tools below each solve one of those problems.

### re35 | Refs for values outside the visible state

`useRef(initial)` returns a **mutable object `{ current }` that persists across renders**. **Changing `.current` does NOT trigger a re-render.**

Two main uses:

```jsx
// 1. Accessing DOM elements
function SearchBox() {
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current.focus(); }, []);
  return <input ref={inputRef} />;
}

// 2. Keeping mutable values that aren't for display
function Stopwatch() {
  const intervalRef = useRef(null);            // timer id
  const renders = useRef(0);
  renders.current++;                           // counts renders without causing one

  const start = () => { intervalRef.current = setInterval(tick, 100); };
  const stop = () => clearInterval(intervalRef.current);
}
```

Other uses: the previous value of a prop, the latest callback for long-lived listeners (avoiding stale closures), and flags like "is mounted".

**ref vs state**: use state if the value appears in the UI; use a ref if it's only used in handlers or effects. Don't read or write `ref.current` **during render** (except lazy initialisation): it makes rendering impure.

### re41 | Sharing a value through context

Context passes data **through the tree without threading props through every level** (prop drilling).

```jsx
const ThemeContext = createContext("light");             // default when no provider exists

function App() {
  const [theme, setTheme] = useState("dark");
  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>  {/* React 19: <ThemeContext value={...}> */}
      <Layout />
    </ThemeContext.Provider>
  );
}

function ThemeToggle() {                                 // any depth
  const { theme, setTheme } = useContext(ThemeContext);
  return <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme}</button>;
}
```

Good for **global, rarely changing** data: theme, the logged-in user, locale, feature flags, and dependency injection (an API client).

Not ideal for **frequently changing** state used by many components (every consumer re-renders on every change), or as a replacement for all props. Try **composition** first: pass components as children so the middle layers don't need the data.

Context is a **transport mechanism**, not a state manager. The state still lives in `useState`/`useReducer` in the provider.

### re43 | Local state, context and external stores

Pick by **who needs the data** and **what kind of data** it is:

| Kind of state | Where it goes |
|---|---|
| UI state for one component (open/closed, input text) | `useState` locally |
| Shared by a few nearby components | lift it to the common parent |
| App-wide, rarely changing (theme, auth user, locale) | **Context** |
| Complex, frequently updated, global client state, many consumers | **Zustand / Redux Toolkit / Jotai** (selectors, devtools, middleware) |
| **Server data** (API responses: caching, refetching) | **TanStack Query / SWR / RTK Query**, not Redux by hand |
| URL-shareable state (filters, page, tab) | the **URL** (search params) |
| Form state | React Hook Form / local state |

Key insight: most "global state" in old Redux apps was **server cache**. Moving that to TanStack Query usually leaves very little real client state.

Redux Toolkit is worth it for large teams and complex client-side logic (predictable updates, time-travel debugging, middleware). Zustand is minimal: a hook-based store with no providers.

### re64 | Server state and cached responses

- **Client state**: owned by the browser and fully under your control: UI toggles, form inputs, the selected tab, theme.
- **Server state**: data that **lives on a server** and is just *cached* in the UI. It can go **stale**, be changed by other users, needs loading and error handling, refetching, deduplication and pagination.

Managing server state with `useEffect` + `useState` (or Redux) by hand means re-implementing caching, request dedupe, retries, cancellation, background refresh, stale-while-revalidate and garbage collection.

**TanStack Query** (React Query) handles all of that:

```jsx
function Todos() {
  const { data, isPending, error } = useQuery({
    queryKey: ["todos"],                       // cache key
    queryFn: () => fetch("/api/todos").then((r) => r.json()),
    staleTime: 60_000,                         // fresh for 1 min, no refetch
  });

  const queryClient = useQueryClient();
  const addTodo = useMutation({
    mutationFn: (t) => fetch("/api/todos", { method: "POST", body: JSON.stringify(t) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["todos"] }), // refetch
  });

  if (isPending) return <Spinner />;
  if (error) return <p>{error.message}</p>;
  return data.map((t) => <p key={t.id}>{t.title}</p>);
}
```

Components using the same `queryKey` share **one request and one cache**. Alternatives: SWR, RTK Query, Apollo (GraphQL), or framework loaders and RSC.

### re37 | Memoizing an expensive derived value

Both **cache something between renders** until a dependency changes.

- **`useMemo(fn, deps)`** caches a **computed value** (the result of calling `fn`).
- **`useCallback(fn, deps)`** caches a **function** itself. It's `useMemo(() => fn, deps)`.

```jsx
function ProductPage({ products, query, onBuy }) {
  // skip an expensive recalculation when unrelated state changes
  const filtered = useMemo(
    () => products.filter((p) => p.name.includes(query)),
    [products, query]
  );

  // keep the same function reference so the memoised child doesn't re-render
  const handleBuy = useCallback((id) => onBuy(id), [onBuy]);

  return <ProductList items={filtered} onBuy={handleBuy} />; // ProductList is React.memo
}
```

Why reference stability matters: `React.memo` children, effect dependencies and custom hook deps compare **by reference**. A new object or function every render defeats them.

They're a **performance optimisation**, not a guarantee: React may throw the cache away. Your code must still be correct without them.

### re61 | Testing user-visible behavior

Testing levels:
- **Unit**: pure functions, reducers, custom hooks (Jest/Vitest; `renderHook`).
- **Component/integration**: render components and interact like a user (**React Testing Library**).
- **End-to-end**: a real browser against the running app (**Playwright**, Cypress).

React Testing Library's philosophy is to **test behaviour, not implementation**: query elements the way users find them (role, label, text), not by class names or internal state.

```jsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

test("adds a todo", async () => {
  const user = userEvent.setup();
  render(<TodoApp />);

  await user.type(screen.getByRole("textbox", { name: /new todo/i }), "Buy milk");
  await user.click(screen.getByRole("button", { name: /add/i }));

  expect(screen.getByText("Buy milk")).toBeInTheDocument();
});

// async UI: findBy* waits for the element
expect(await screen.findByText(/loaded/i)).toBeInTheDocument();
```

**Mock network calls** with MSW (Mock Service Worker) rather than mocking `fetch` by hand. Avoid snapshot tests for anything big: they break on every change and catch little.

#### Explain a loading bug using a test

A user submits a question. The UI should disable repeat submission, show that it is working, then display the answer. Use a fake request whose promise you can resolve on demand. Click Ask while the promise is pending and assert the button is disabled. Resolve it with a fixed answer and assert the answer is visible and the button becomes available again. Repeat with a rejected promise and verify a helpful error and an enabled retry action.

This test survives a refactor from several state variables to a reducer because it observes what a person can do. It also catches a common real bug: resetting the loading flag only in the success branch. A screen reader needs access to the result too. A visible label for the input and a polite status region for a completed answer are small changes with a clear purpose. Avoid announcing every individual token as the answer streams.

[Choosing state structure](https://react.dev/learn/choosing-the-state-structure) · [React Testing Library principles](https://testing-library.com/docs/guiding-principles/)

#### A one-minute interview answer

“I’d keep the prompt draft in state and pass the submitted question to the API from the form handler. Props carry information down to the button and answer panel. A state update schedules a render, and React commits the necessary DOM changes. For a stream, I’d append each chunk with a functional update so two arrivals don't overwrite one another. A subscription tied to a conversation belongs in an Effect with the conversation ID as a dependency and a cleanup that closes the old connection. I’d test the waiting, success and error states, then switch conversations mid-request to check that an old answer can’t appear in the new room.”
