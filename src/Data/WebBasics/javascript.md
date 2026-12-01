## Send a question from the browser

When someone clicks **Ask**, JavaScript sends the question to the API. The handbook example sends one string in a JSON object and reads the answer from the response.

### js13 | Read the values in a request

`const body = { question: "Can I carry leave over?" }` creates an object. `const` keeps the variable pointing at that object. Its properties can still change. Use `let` when the variable itself needs a new value. Both declarations respect block boundaries. In older code, a `var` declared inside an `if` block remains visible in the enclosing function.

A missing property such as `body.answer` reads as `undefined`. An API can send `null` to mean “no answer yet”. Use `===` for comparisons that keep types distinct, so `"5" === 5` is false. For lists, `hits.filter(hit => hit.score >= 0.8)` keeps matches and `hits.map(hit => hit.text)` returns their text. [JavaScript declarations and types](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Grammar_and_types)

### js69 | Wait for an HTTP response

```js
// handbook.js
export async function askHandbook(question) {
  const response = await fetch("/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!response.ok) throw new Error("The handbook request failed.");
  const data = await response.json();
  return data.answer;
}
```

An `async` function returns a Promise, a result that can arrive later or fail. The first `await` pauses this function until the response headers arrive. The second reads the body and parses the JSON. The browser can still respond to clicks while the function waits.

**Explain it aloud.** “A network failure rejects the fetch. A 500 is a response the server successfully sent, so I check `response.ok` before treating it as an answer.” [MDN on using Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
