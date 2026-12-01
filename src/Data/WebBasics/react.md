## Show the answer in React

The API returns `{"answer": "Up to five days carry over."}`. React's job is to show a button, keep track of the request and update the screen when that answer arrives.

### re04 | Let props and state describe the screen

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

### re28 | Put clicks in handlers and subscriptions in effects

Clicking **Ask** is the reason to send one request, so the POST belongs in `handleClick`. A live chat subscription has a different lifetime. Use `useEffect` to connect when the room appears and return a cleanup function that disconnects. With `[roomId]` as a dependency, React cleans up the old connection and starts the new one when the room changes. It also cleans up when the component leaves the screen.

**Explain it aloud.** “The parent gives the button its question. Clicking it starts the request. State drives the loading message, the answer and the error case.” [React on synchronizing with effects](https://react.dev/learn/synchronizing-with-effects)