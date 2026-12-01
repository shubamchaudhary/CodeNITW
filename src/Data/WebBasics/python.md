## Python inside an agent

Suppose someone asks, “Can I carry leave into next year?” The model can ask your application to search the employee handbook. Your Python code checks the proposed search terms, calls the search tool and sends the matching passages back to the model. The model uses those passages to answer.

### py14 | Turn tool results into model input

A Python `dict` is close to a Java `Map`. One handbook search result might contain a title, a passage and a relevance score. Put several results in a `list` when their order matters. Use a `set` for a different job, such as remembering which document IDs you have already seen.

```python
def passages(hits: list[dict]) -> list[str]:
    return [hit["text"] for hit in hits if hit["score"] >= 0.8]

hits = [
    {"text": "Up to five days carry over.", "score": 0.94},
    {"text": "Lunch is at noon.", "score": 0.31},
]
print(passages(hits))  # ['Up to five days carry over.']
```

Read the comprehension from the middle. For each hit, keep it if the score passes, then take its text. `def` defines a function and indentation groups its statements. The annotations describe the expected input and output to a reader or type checker. Python itself will still let a caller pass the wrong type. [Python data structures](https://docs.python.org/3/tutorial/datastructures.html)

### py06 | Keep each conversation's history separate

A list is mutable. If `history` and `messages` refer to the same list, `history.append(...)` changes what both names see. A subtle way to share a list across users is to declare `def reply(question, history=[])`. Python creates that default list once, when it defines the function. Use `history=None` and create a fresh list inside the function when `history is None`. [Python default arguments](https://docs.python.org/3/tutorial/controlflow.html#default-argument-values)

### py64 | Check what the model wants the tool to do

A model might propose `search_handbook` with arguments `{"query": "leave carryover"}`. Valid JSON can still have the wrong fields. Give the tool a Pydantic model and validate the arguments before using them.

```python
from pydantic import BaseModel, Field

class SearchArgs(BaseModel):
    query: str = Field(min_length=1)

args = SearchArgs.model_validate_json('{"query": "leave carryover"}')
print(args.query)  # leave carryover
```

If the model sends `{"topic": "leave"}`, Pydantic raises `ValidationError` because `query` is missing. The application can tell the model which field to correct before trying the tool. A valid query can still refer to a private document. The search function must enforce the signed-in user's access. [Pydantic model validation](https://docs.pydantic.dev/latest/concepts/models/#validating-data)

### py46 | Wait for a tool and stream an answer

Calling an `async def` function creates a coroutine. `await` runs it and lets other work proceed when it pauses for I/O. In `hits = await search(query)`, the next model call needs those hits, so it must wait. If a question needs two *independent* lookups, `await asyncio.gather(search_handbook(query), search_faq(query))` lets their waits overlap. A slow calculation still occupies the event loop.

For streaming, a generator uses `yield` to hand back one piece and pause. An async generator can also wait for the next piece to arrive. Here `chunks` is the text stream from a model client.

```python
async def answer_parts(chunks):
    async for text in chunks:
        if text:
            yield text
```

**Explain it aloud.** “I await the search because the model needs its result. When the model starts answering, I can forward each chunk while the rest is still being generated.” [Python coroutines and tasks](https://docs.python.org/3/library/asyncio-task.html)

### pe03 | Fix the shared default list | fix

Each request should start with fresh tags unless the caller supplies a list. Try two calls to `add_tag` and fix the leak.

```python starter
def add_tag(tag, tags=[]):
    tags.append(tag)
    return tags
```

```python tests
assert add_tag("a") == ["a"]
assert add_tag("b") == ["b"], "a new request starts fresh"
mine = ["x"]
assert add_tag("c", mine) == ["x", "c"]
assert mine == ["x", "c"], "an explicitly supplied list is updated"
```

#### Hint

Use `None` for the default. Create the list when the function runs.

```python solution
def add_tag(tag, tags=None):
    if tags is None:
        tags = []
    tags.append(tag)
    return tags
```

### pe26 | Let two tool calls run together | fix

The two lookups are independent. Change `fetch_all` so their waits overlap. Keep results in the order the caller requested. The supplied `fetch` simulates a network call.

```python starter
import asyncio

async def fetch(name, delay):
    await asyncio.sleep(delay)
    return name.upper()

async def fetch_all(jobs):
    results = []
    for name, delay in jobs:
        results.append(await fetch(name, delay))
    return results
```

```python tests
active = 0
peak = 0
async def fetch(name, delay):
    global active, peak
    active += 1
    peak = max(peak, active)
    await asyncio.sleep(delay)
    active -= 1
    return name.upper()
assert await fetch_all([("handbook", 0.02), ("faq", 0)]) == ["HANDBOOK", "FAQ"]
assert peak == 2, "both lookups were in flight together"
assert await fetch_all([]) == []
```

#### Hint

Build a list of calls, then pass them into `asyncio.gather`. The `*` in `gather(*calls)` passes each element as a separate argument.

```python solution
import asyncio

async def fetch(name, delay):
    await asyncio.sleep(delay)
    return name.upper()

async def fetch_all(jobs):
    calls = [fetch(name, delay) for name, delay in jobs]
    return await asyncio.gather(*calls)
```
