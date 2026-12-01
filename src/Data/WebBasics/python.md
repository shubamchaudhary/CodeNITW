## Python inside an agent

Two people ask a handbook assistant about leave at the same time. Both requests can use the same search client. Each needs a separate conversation history. When you read Python coming from Java, trace the objects first. Which statement creates a new list? Which gives the old list another name? Which changes the object the other request can see?

This guide follows those requests through search, tool selection, model output and tests. The examples use modern Python and Pydantic v2.

### py01 | Moving from Java to Python

| | Python | Java |
|---|---|---|
| Typing | **dynamic** (types belong to values, checked at runtime); optional type hints | **static** (checked at compile time) |
| Execution | CPython compiles source to **bytecode** (`.pyc`) and **interprets** it in a VM; no JIT by default | compiled to bytecode, run on the JVM with a powerful **JIT** |
| Speed | slower for CPU-heavy pure-Python code; fast when the work is in C libraries (NumPy) | generally much faster for CPU work |
| Concurrency | the **GIL** stops threads running Python bytecode in parallel (free-threaded builds are optional from 3.13/3.14) | real parallel threads |
| Syntax | indentation defines blocks; very concise | braces, more ceremony |
| Everything is an object | yes: ints, functions, classes, modules | primitives (`int`) are not objects |
| Memory | reference counting + a cycle-detecting GC | tracing, generational GC |
| Interfaces | **duck typing** ("if it quacks..."); ABCs and Protocols optional | explicit interfaces |
| Packaging | pip / venv / pyproject | Maven / Gradle |

```python
# Java: List<Integer> nums = new ArrayList<>(); for (int n : nums) ...
nums = [3, 1, 2]
squares = [n * n for n in nums if n > 1]   # comprehension instead of a loop
```

Interview angle: Python trades raw speed for developer speed, a huge ecosystem (data, ML, scripting, web), and readability. CPU-heavy hot paths are pushed into C extensions, multiprocessing, or other services.

### py02 | Names, objects and function arguments

In Python, **variables are names bound to objects**, not boxes that hold values. Every value (int, string, list, function, class) is an object with an **identity** (`id()`), a **type** and a **value**.

```python
a = [1, 2, 3]
b = a            # b is another NAME for the same list object
b.append(4)
print(a)         # [1, 2, 3, 4]
print(a is b)    # True: same object

x = 10
y = x
y += 1           # ints are immutable: y is rebound to a NEW object 11
print(x)         # 10
```

**Argument passing is "pass by object reference"** (also called call by sharing): the function receives a reference to the same object.
- **Mutating** a mutable argument is visible to the caller.
- **Rebinding** the parameter name inside the function is not.

```python
def modify(lst):
    lst.append(99)    # visible outside
    lst = [0]         # rebinding: invisible outside

data = [1]
modify(data)
print(data)           # [1, 99]
```

This is the same mental model as Java object references, except that in Python **everything** (including ints) works this way.

### py03 | Mutable and immutable values

| Immutable | Mutable |
|---|---|
| `int`, `float`, `complex`, `bool` | `list` |
| `str`, `bytes` | `dict` |
| `tuple`, `frozenset` | `set` |
| `None` | `bytearray`, most user-defined objects |

Why it matters:
1. **Dict keys and set members must be hashable**, which in practice means immutable. `{(1, 2): "ok"}` works; `{[1, 2]: "x"}` raises `TypeError: unhashable type: 'list'`.
2. **Shared references**: mutating a list affects every name that points to it; "changing" an int or string always creates a new object.
3. **Thread safety and caching**: immutable objects can be shared freely.
4. **Augmented assignment differs**:
```python
t = (1, 2)
t += (3,)        # creates a new tuple, rebinds t
l = [1, 2]
l2 = l
l += [3]         # extends IN PLACE (list.__iadd__): l2 sees it too
print(l2)        # [1, 2, 3]
```

Subtle point: a tuple is immutable, but if it **contains** a list, that list can still change: `t = ([1],); t[0].append(2)` works. Such a tuple isn't hashable.

### py04 | Identity and equality

- `==` compares **values** (calls `__eq__`).
- `is` compares **identity**: are both names the same object (same `id()`)?

```python
a = [1, 2]
b = [1, 2]
a == b      # True: equal contents
a is b      # False: two different list objects

c = a
c is a      # True

x = None
x is None   # the correct way to check for None (None is a singleton)
```

**The small-integer and string interning trap**: CPython caches small ints (-5 to 256) and some strings, so `is` can *accidentally* be True:

```python
a = 256; b = 256
a is b      # True (cached)
a = 1000; b = 1000
a is b      # may be False: implementation detail, never rely on it
```

Rule: use `is` only for singletons (`None`, `True`, `False`, sentinel objects). Use `==` for everything else.

### py05 | Copying conversation state

- **Assignment** (`b = a`) copies nothing: both names point to the same object.
- **Shallow copy**: a new outer container, but the **elements are the same objects** (nested mutables are shared).
- **Deep copy**: recursively copies everything, so nothing is shared.

```python
import copy

original = [[1, 2], [3, 4]]

shallow = copy.copy(original)      # also: original[:], list(original), original.copy()
shallow[0].append(99)
print(original)                    # [[1, 2, 99], [3, 4]]  <- inner list shared!

deep = copy.deepcopy(original)
deep[0].append(100)
print(original)                    # unchanged
```

`deepcopy` handles circular references (it keeps a memo of copied objects) and can be customised with `__copy__` / `__deepcopy__`. It's slower and uses more memory, so use it only when you really need independent nested data.

Dicts: `d.copy()` and `{**d}` are shallow; sets: `s.copy()`.

### py06 | Keep each conversation's history separate

A list is mutable. If `history` and `messages` refer to the same list, `history.append(...)` changes what both names see. A subtle way to share a list across users is to declare `def reply(question, history=[])`. Python creates that default list once, when it defines the function. Use `history=None` and create a fresh list inside the function when `history is None`. [Python default arguments](https://docs.python.org/3/tutorial/controlflow.html#default-argument-values)

### py49 | Object lifetime and memory in a long-running service

In conventional CPython, objects keep track of references to them. When the last reference to an ordinary object goes away, CPython can usually reclaim it immediately. A cyclic collector also finds groups of unreachable objects that still point at each other. Code that needs a file, socket or client closed at a particular point should use a context manager.

```python
histories = {}
messages = ["hello"]
histories["run-17"] = messages
del messages
print(histories["run-17"])  # ['hello']
del histories["run-17"]
```

The first deletion removes a local name. The dictionary still owns a reference to the list and its message. The second deletion removes that reference. Launching the collector between those two lines would accomplish nothing for this list. An unbounded history cache can grow even when garbage collection works perfectly.

One subtle operational detail is that reclaimed Python memory can stay available in the process for future allocations. A high process-memory figure immediately after a long run does not by itself prove a leak. Track live data, cache size and allocation growth across many comparable requests.

#### Trace two requests

```python
template = {"messages": [], "model": "demo"}
first = template.copy()
second = template.copy()
first["messages"].append("When does leave expire?")
first["model"] = "small"
print(second["model"], second["messages"])
```

The output is `demo ['When does leave expire?']`. Assigning a new string changed one dictionary entry. Appending changed the single list that all three dictionaries reference. A factory such as `def new_state(): return {"messages": [], "model": "demo"}` builds a fresh list on every call. Deep copying the entire service would also try to copy unrelated objects such as its HTTP client.

If memory keeps growing after conversations finish, follow the references. A global dictionary keyed by session ID can keep every history alive after its handler returns. Define when a conversation expires, remove its entry, and cap the history you send upstream. For a file or HTTP client, use explicit cleanup so that closing it has a predictable lifetime.

[Python's data model](https://docs.python.org/3/reference/datamodel.html) · [Default argument values](https://docs.python.org/3/tutorial/controlflow.html#default-argument-values)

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

## Prepare retrieval results for the model

A retriever returns passages, scores and document IDs. The model needs an ordered collection of useful passages. A list preserves ranking. A dictionary gives fields names. A set remembers which IDs you already accepted. The following sections build toward a rule you might implement in a real tool: keep the highest-scoring passage for each document and stop after three documents.

### py08 | Ordered lists and fixed tuples

| | `list` | `tuple` |
|---|---|---|
| Mutability | mutable | **immutable** |
| Syntax | `[1, 2]` | `(1, 2)` or `1, 2` (the comma makes it; `(1,)` for one element) |
| Hashable (dict key / set member) | no | yes (if its contents are hashable) |
| Memory / speed | a little more memory (over-allocates for growth) | smaller, slightly faster to create |
| Typical meaning | a **homogeneous, variable-length** collection | a **fixed record** of positions: `(lat, lng)`, function returning several values |

```python
point = (12.97, 77.59)
lat, lng = point                 # tuple unpacking
def min_max(nums): return min(nums), max(nums)   # returns a tuple

from typing import NamedTuple
class Point(NamedTuple):         # a tuple with named fields
    x: float
    y: float
p = Point(1, 2); p.x
```

Use a tuple when the data shouldn't change or must be a dict key; use a list when you'll add, remove or sort items.

### py10 | Dictionary keys and lookup costs

A `dict` is a **hash table**:
1. `hash(key)` gives an integer; it picks a slot in an internal array.
2. If the slot is taken by a different key (a **collision**), CPython uses **open addressing**: it probes other slots in a pseudo-random sequence until it finds the key or an empty slot.
3. Equality (`__eq__`) confirms a match when the hashes are equal.
4. When the table is about two-thirds full, it's **resized** (rehashing every key).

Complexity: get, set, delete and `in` are **O(1) on average**, O(n) in the worst case (many collisions).

Since Python 3.7, dicts **preserve insertion order** (a language guarantee). CPython stores entries in a compact array in insertion order, with a separate sparse index table, which also saves memory.

```python
d = {"b": 1, "a": 2}
list(d)                 # ['b', 'a'] insertion order
d.get("x", 0)           # default instead of KeyError
d.setdefault("k", []).append(1)
{**d, "c": 3}           # merge (also d | {"c": 3} in 3.9+)
```

Keys must be **hashable**: immutable, with `__hash__` and `__eq__` that agree (equal objects must have equal hashes). That's why lists can't be keys.

### py11 | Sets and duplicate document IDs

A `set` is an **unordered collection of unique, hashable items**, implemented as a hash table without values. `frozenset` is its immutable (hashable) version.

```python
seen = set()
nums = [3, 1, 3, 2, 1]
unique = set(nums)                 # {1, 2, 3}
ordered_unique = list(dict.fromkeys(nums))  # [3, 1, 2]: dedupe and keep order

a, b = {1, 2, 3}, {2, 3, 4}
a | b    # union {1, 2, 3, 4}
a & b    # intersection {2, 3}
a - b    # difference {1}
a ^ b    # symmetric difference {1, 4}

2 in a   # O(1) average, vs O(n) for a list
```

Use it for: **fast membership tests**, deduplication, comparing groups (common followers, missing ids), and tracking visited nodes in BFS/DFS. Watch out: `{}` is an empty **dict**; an empty set is `set()`.

### py13 | Slicing lists and recent messages

`seq[start:stop:step]`: `start` is included, `stop` is **excluded**; negative indexes count from the end; any part can be omitted.

```python
s = [0, 1, 2, 3, 4, 5]
s[1:4]      # [1, 2, 3]
s[:3]       # [0, 1, 2]
s[3:]       # [3, 4, 5]
s[-2:]      # [4, 5]   last two
s[::2]      # [0, 2, 4]
s[::-1]     # [5, 4, 3, 2, 1, 0]  reversed copy
"hello"[::-1]   # "olleh"

s[1:3] = [9, 9, 9]   # slice assignment can change the length
del s[::2]           # delete every other element
```

Key facts:
- Slicing a list **creates a shallow copy**: `copy = s[:]`.
- Out-of-range slices don't raise: `s[10:20]` → `[]` (but `s[10]` raises `IndexError`).
- Objects support slicing through `__getitem__` receiving a `slice` object; NumPy arrays return **views** instead of copies.

### py14 | Filtering and transforming with comprehensions

A **comprehension** builds a collection from an iterable in one expression: faster and clearer than an append loop.

```python
nums = range(10)

squares = [n * n for n in nums]                     # list
evens = [n for n in nums if n % 2 == 0]             # with a filter
labels = ["even" if n % 2 == 0 else "odd" for n in nums]  # conditional expression
pairs = [(x, y) for x in range(3) for y in range(3) if x != y]  # nested loops

squares_map = {n: n * n for n in nums}              # dict
unique_lens = {len(w) for w in ["a", "bb", "cc"]}   # set

total = sum(n * n for n in nums)                    # GENERATOR expression: lazy, no list built
```

**Generator expression** `( ... )` produces items **lazily, one at a time**: constant memory, ideal for big or streaming data passed into `sum`, `any`, `max`, `"".join`.

Guidelines: keep them simple (one loop and one condition); if it needs several lines of logic, write a normal loop. Comprehension variables don't leak into the enclosing scope (Python 3).

### py16 | Sorting and pairing search results

```python
nums = [3, 1, 2]
sorted(nums)            # new list [1, 2, 3]; works on any iterable
nums.sort()             # in place, returns None (a classic bug: x = nums.sort())

users = [{"name": "B", "age": 30}, {"name": "A", "age": 30}, {"name": "C", "age": 25}]
sorted(users, key=lambda u: u["age"])                     # by one field
sorted(users, key=lambda u: (-u["age"], u["name"]))       # age desc, then name asc
from operator import itemgetter, attrgetter
sorted(users, key=itemgetter("age", "name"))
max(users, key=lambda u: u["age"])

for i, name in enumerate(["a", "b"], start=1):           # index + value
    print(i, name)

names, ages = ["A", "B"], [30, 25]
for n, a in zip(names, ages):                             # parallel iteration (stops at the shortest)
    print(n, a)
dict(zip(names, ages))                                    # {'A': 30, 'B': 25}
```

Python's sort is **Timsort**: O(n log n), very fast on partly sorted data, and **stable** (equal keys keep their order), so multi-key sorting can also be done in passes. `key=` is computed once per element, which is faster than old-style comparison functions (use `functools.cmp_to_key` if you need one).

### py12 | Building strings from passages

Strings (`str`) are immutable sequences of Unicode code points. Immutability makes them **hashable** (usable as dict keys), safe to share, and lets CPython intern and cache them.

Consequence: every "modification" creates a new string, so building a string with `+=` in a loop can be **O(n²)**:

```python
# slow pattern (copies the growing string each time)
s = ""
for word in words:
    s += word + ","

# fast: join a list once (O(n))
s = ",".join(words)

# formatting
name, n = "Shubam", 3
f"{name} has {n} items"          # f-strings: fastest and most readable
f"{price:.2f}", f"{n:05d}", f"{value!r}"
```

Useful methods: `split`, `strip`, `replace`, `startswith`, `find` vs `index` (returns -1 vs raises), `lower`/`casefold`, `isdigit`, `partition`, `zfill`.

`str` vs `bytes`: `str` is text, `bytes` is raw binary. Convert with `.encode("utf-8")` / `.decode("utf-8")`, at the boundaries of your program (files, sockets, HTTP).

### py15 | Counting and grouping results

```python
from collections import Counter, defaultdict, deque, OrderedDict, namedtuple, ChainMap

# Counter: counting hashable things
words = "a b a c b a".split()
c = Counter(words)                 # Counter({'a': 3, 'b': 2, 'c': 1})
c.most_common(2)                   # [('a', 3), ('b', 2)]

# defaultdict: no KeyError, creates a default value for missing keys
graph = defaultdict(list)
graph["a"].append("b")             # no need to check whether "a" exists
by_len = defaultdict(int)

# deque: O(1) appends and pops at BOTH ends; a bounded buffer with maxlen
recent = deque(maxlen=3)
for x in range(5): recent.append(x)   # deque([2, 3, 4])

# OrderedDict: move_to_end / popitem(last=False), handy for an LRU cache
lru = OrderedDict()
lru["k"] = 1; lru.move_to_end("k"); lru.popitem(last=False)

# namedtuple: lightweight immutable record
Point = namedtuple("Point", "x y")
```

Interview favourites: word frequency with `Counter`, grouping with `defaultdict(list)`, BFS queues with `deque`, and an **LRU cache** with `OrderedDict`.

#### Trace a retrieval step

```python
def context_for(hits, limit=3):
    seen = set()
    passages = []
    for hit in sorted(hits, key=lambda h: h["score"], reverse=True):
        if len(passages) >= limit:
            break
        if hit["doc_id"] in seen:
            continue
        seen.add(hit["doc_id"])
        passages.append(hit["text"])
    return "\n\n".join(passages)
```

For hits `(A, .91, "Leave")`, `(A, .86, "Leave again")` and `(B, .89, "Payroll")`, sorting puts B between the two A entries. With a limit of two, the prompt contains “Leave” followed by “Payroll”. Taking two rows before removing duplicates could discard B. If the retriever guarantees score order, skip the sort and stop as soon as enough distinct documents arrive.

A missing score raises `KeyError` here. At the retrieval boundary decide whether a malformed hit should fail the request or be skipped and counted. Giving missing scores a high default would quietly make bad records look authoritative.

[Python data structures](https://docs.python.org/3/tutorial/datastructures.html) · [Sorting techniques](https://docs.python.org/3/howto/sorting.html)

### pe10 | Three comprehensions | write

Fill in three one-liners, one of each kind of comprehension:

1. `squares_of_evens(nums)`: a **list** of the squares of the even numbers.
2. `lengths(words)`: a **dict** of word → its length.
3. `initials(names)`: a **set** of the first letters, uppercased.

**New here:** `[x for …]`, `{k: v for …}`, `{x for …}`, and the `if` filter inside a comprehension.

```python starter
def squares_of_evens(nums):
    pass


def lengths(words):
    pass


def initials(names):
    pass
```

```python tests
assert squares_of_evens([1, 2, 3, 4]) == [4, 16]
assert squares_of_evens([-2, 3]) == [4]
assert squares_of_evens([]) == []
assert lengths(["hi", "hello"]) == {"hi": 2, "hello": 5}
assert initials(["alice", "Bob", "anna"]) == {"A", "B"}
```

#### Hint

The shape is always *expression*, then `for`, then an optional `if`: `[n * n for n in nums if n % 2 == 0]`.

```python solution
def squares_of_evens(nums):
    return [n * n for n in nums if n % 2 == 0]


def lengths(words):
    return {w: len(w) for w in words}


def initials(names):
    return {name[0].upper() for name in names}
```

#### Why

Comprehensions replace most "make an empty list, loop, append" code, and the Java Stream `filter → map → collect`. The brackets say what you get back: `[]` a list, `{k: v}` a dict, `{x}` a set, and `()` a lazy generator.

## Functions, decorators and tool registration

A model returns a tool name and proposed arguments. Your application decides which function may actually run. Python functions are values, so a dictionary can map each allowed name to a callable. Keyword arguments make the call readable. A closure remembers configuration such as a client. A decorator can record timing around the call. These same features appear in agent SDKs and FastAPI.

### py17 | Passing tool arguments by name

- `*args` collects extra **positional** arguments into a **tuple**.
- `**kwargs` collects extra **keyword** arguments into a **dict**.

```python
def log(level, *args, **kwargs):
    print(level, args, kwargs)

log("INFO", "user", 42, retry=True)   # INFO ('user', 42) {'retry': True}

# unpacking when CALLING
def area(w, h): return w * h
dims = (3, 4)
area(*dims)                        # area(3, 4)
opts = {"w": 3, "h": 4}
area(**opts)                       # area(w=3, h=4)

# typical use: wrappers and decorators that forward everything
def wrapper(*args, **kwargs):
    return original(*args, **kwargs)
```

Parameter order in a definition: `def f(pos_only, /, normal, *args, kw_only, **kwargs)`.
- Parameters after `*` (or `*args`) are **keyword-only**: `def connect(host, *, timeout=5)` forces `connect("db", timeout=3)`.
- Parameters before `/` are **positional-only** (3.8+).

Keyword-only arguments make call sites self-documenting and safer for boolean flags.

### py18 | Local names and enclosing scope

When you use a name, Python looks it up in this order:
1. **L**ocal: inside the current function
2. **E**nclosing: in any enclosing function (for nested functions)
3. **G**lobal: the module's top level
4. **B**uilt-in: `len`, `print`, `range`...

```python
x = "global"
def outer():
    x = "enclosing"
    def inner():
        x = "local"
        print(x)       # local
    inner()
```

**Assignment makes a name local** to the function, for the *whole* function:

```python
count = 0
def increment():
    count += 1         # UnboundLocalError: count is local here but not yet assigned

def increment_ok():
    global count       # assign to the module-level name
    count += 1

def counter():
    n = 0
    def inc():
        nonlocal n     # assign to the ENCLOSING function's variable
        n += 1
        return n
    return inc
```

`global` / `nonlocal` are only needed for **assignment**; reading outer names works without them. Prefer returning values or using a class over `global`.

Note: Python has **no block scope**: a variable assigned inside an `if` or `for` is visible after it in the same function.

### py19 | Closures that remember configuration

A **closure** is a nested function that **remembers variables from its enclosing scope** even after that scope has finished.

```python
def make_multiplier(factor):
    def multiply(x):
        return x * factor      # `factor` is captured from the enclosing scope
    return multiply

double = make_multiplier(2)
double(5)                       # 10
double.__closure__[0].cell_contents   # 2
```

Uses: function factories, decorators, keeping state without a class, callbacks.

**Late binding**: closures capture **variables, not values**. The value is looked up when the inner function **runs**:

```python
funcs = [lambda: i for i in range(3)]
[f() for f in funcs]            # [2, 2, 2]  all see the final i

# fix: bind the current value as a default argument
funcs = [lambda i=i: i for i in range(3)]
[f() for f in funcs]            # [0, 1, 2]

# or use functools.partial
```

This is the Python version of JavaScript's `var`-in-a-loop closure question.

### py20 | Decorating a tool function

A **decorator** is a function that **takes a function and returns a new function** (usually a wrapper that adds behaviour before or after the original). `@decorator` is just syntax for `func = decorator(func)`.

![The decorated name points to a wrapper that remembers the original function](/docs-img/py-01/decorated.jpg)

```python
import functools, time

def timer(func):
    @functools.wraps(func)              # keep the original name, docstring, signature
    def wrapper(*args, **kwargs):
        start = time.perf_counter()
        try:
            return func(*args, **kwargs)
        finally:
            print(f"{func.__name__} took {time.perf_counter() - start:.3f}s")
    return wrapper

@timer
def slow_add(a, b):
    time.sleep(0.5)
    return a + b

slow_add(1, 2)        # prints: slow_add took 0.501s
```

How it works: functions are first-class objects and closures keep `func` alive inside `wrapper`.

Why `functools.wraps`: without it, `slow_add.__name__` would be `"wrapper"`, which breaks logging, debugging, documentation and frameworks that inspect signatures (FastAPI and pytest do).

Real uses: logging, timing, **retry**, caching (`@lru_cache`), authentication and permission checks, rate limiting, registering routes (`@app.get("/")` in FastAPI / Flask), `@property`, `@staticmethod`, `@dataclass`.

Stacking: `@a` above `@b` above `def f` means `f = a(b(f))`: `b` wraps first, `a` is outermost.

### py21 | Configuring a decorator

You need **one more level of nesting**: a function that takes the arguments and *returns a decorator*.

```python
import functools, time

def retry(times=3, delay=0.5, exceptions=(Exception,)):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            for attempt in range(1, times + 1):
                try:
                    return func(*args, **kwargs)
                except exceptions as e:
                    if attempt == times:
                        raise                       # out of attempts: re-raise
                    print(f"attempt {attempt} failed: {e}; retrying")
                    time.sleep(delay * 2 ** (attempt - 1))   # exponential backoff
        return wrapper
    return decorator

@retry(times=4, delay=0.2, exceptions=(ConnectionError,))
def fetch():
    ...
# equivalent to: fetch = retry(times=4, delay=0.2, ...)(fetch)
```

Other forms worth knowing:
- **Class-based decorators**: a class with `__call__`, useful when the decorator needs state.
- **Decorating classes**: `@dataclass` takes a class and returns it modified.
- **Async functions** need an `async def wrapper` that `await`s the original; check with `inspect.iscoroutinefunction(func)`.

Writing a timing, retry or caching decorator is one of the most common live-coding questions in Python interviews.

### py65 | Retry behavior around a provider call

A retry decorator gives a transient failure another chance. Decide which errors qualify, how long to wait, and when to return the failure to the caller.

```python
import functools, random, time

class RateLimitError(Exception): ...
class BadRequestError(Exception): ...

def retry(times=4, base=0.5, cap=8.0, on=(RateLimitError, TimeoutError, ConnectionError)):
    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            for attempt in range(times):
                try:
                    return fn(*args, **kwargs)
                except on:
                    if attempt == times - 1:
                        raise                                  # the caller sees the real error
                    delay = min(cap, base * 2 ** attempt)      # 0.5, 1, 2, 4 … capped
                    time.sleep(delay + random.uniform(0, delay / 4))   # jitter
        return wrapper
    return decorator

@retry(times=4)
def call_llm(prompt: str) -> str: ...
```

What to say:
- **Retry only transient errors**: rate limits (429), timeouts, dropped connections, 5xx from the provider. A 400 (bad request), 401 (bad key) or a context-length error fails the same way every time: retrying wastes money and latency.
- **Exponential backoff with a cap**, plus **jitter**, so a thousand clients that failed together don't retry in the same millisecond.
- If the provider sends **`Retry-After`**, wait that long instead.
- **Re-raise** after the last attempt; never return `None` silently.
- In **async** code, the same shape with `async def wrapper` and `await asyncio.sleep(...)`; never `time.sleep`.
- Retries multiply load: keep a **total time budget** (a deadline) and cap concurrency with a semaphore, or a provider outage turns into a retry storm.
- Libraries do this for you (`tenacity`, the OpenAI/Anthropic SDKs' `max_retries`); know them, and know what they do.

#### Trace registration and execution

```python
def search_handbook(*, query, limit=2):
    return {"query": query, "limit": limit}

tools = {"search_handbook": search_handbook}
args = {"query": "carryover"}
print(tools["search_handbook"](**args))
```

The registry stores the function itself. The last line expands the mapping into named arguments and calls the function. The output includes `limit=2` because the caller omitted it. The star in the signature makes both parameters keyword-only. An unexpected key raises `TypeError`. Validate proposed names and arguments before dispatch so a bad proposal becomes a clear tool error.

A synchronous timing decorator around an async function measures how long it takes to create a coroutine. The network call hasn't happened yet. Use an async wrapper and `await` the wrapped function inside its `try` block to measure the operation. Record duration and status without copying private prompts or tool output into logs.

[Python function definitions](https://docs.python.org/3/tutorial/controlflow.html#defining-functions) · [Wrapping functions](https://docs.python.org/3/library/functools.html#functools.wraps)

### pe16 | A memoize decorator | write

Write `memoize(fn)`: a decorator that remembers `fn`'s result for each set of arguments, so repeat calls skip the work. Keep the function's name with `functools.wraps`.

**New here:** a decorator is a function that takes a function and returns a new one, `@` is shorthand for `f = memoize(f)`, a cache dict inside a closure, `*args` as a dict key, and `functools.wraps`.

```python starter
import functools


def memoize(fn):
    # return a wrapper that remembers fn's result for each set of arguments
    return fn
```

```python tests
calls = []

@memoize
def square(n):
    calls.append(n)
    return n * n

assert square(4) == 16
assert square(4) == 16
assert calls == [4], "the second square(4) came from the cache"
assert square(5) == 25
fib_calls = []

@memoize
def fib(n):
    fib_calls.append(n)
    return n if n < 2 else fib(n - 1) + fib(n - 2)

assert fib(20) == 6765
assert len(fib_calls) == 21, "each n from 0 to 20 computed once (21,891 calls without the cache)"
assert fib.__name__ == "fib", "functools.wraps keeps the name"
```

#### Hint

```python
def memoize(fn):
    cache = {}
    @functools.wraps(fn)
    def wrapper(*args):
        ...           # look in cache, else call fn(*args) and store it
    return wrapper
```

```python solution
import functools


def memoize(fn):
    cache = {}

    @functools.wraps(fn)
    def wrapper(*args):
        if args not in cache:
            cache[args] = fn(*args)
        return cache[args]

    return wrapper
```

#### Why

`args` is a tuple, and tuples are hashable, so they work as dict keys (lists don't). Recursive calls to `fib` go through the decorated name, so they hit the cache too. That's what turns an exponential `fib` into a linear one. In real code use the built-in `@functools.cache` (or `lru_cache(maxsize=…)`), but interviewers like you to write this one by hand.

## Model tool inputs and validate structured output

A function signature describes what a developer should pass. An internal search hit has a predictable structure. A string returned by a model may contain malformed JSON or describe an action the service cannot perform. Coming from Spring, think of the difference between a Java interface, an internal record, and validating an incoming DTO. Trace which layer actually checks a value while the program runs.

### py28 | Instances, methods and per-client state

```python
class Account:
    interest_rate = 0.04            # CLASS attribute: shared by all instances

    def __init__(self, owner, balance=0):
        self.owner = owner          # INSTANCE attributes: per object
        self.balance = balance

    def deposit(self, amount):      # instance method: gets the instance as `self`
        self.balance += amount
        return self.balance

a = Account("Shubam")
a.deposit(100)                      # really Account.deposit(a, 100)
```

- `self` is just the **explicit first parameter**: the instance the method was called on. Unlike Java's `this`, it's not a keyword.
- **Attribute lookup** goes: instance `__dict__` → class → base classes (following the MRO).
- **Class attributes are shared**, which creates a classic bug when the class attribute is mutable:

```python
class Team:
    members = []                    # BUG: one list shared by every Team
    def add(self, m): self.members.append(m)

class TeamFixed:
    def __init__(self): self.members = []   # each instance gets its own list
```

- Assigning `a.interest_rate = 0.05` creates an **instance attribute** that shadows the class one, only for `a`.
- Python has no `private`: by convention, `_name` means internal, and `__name` triggers name mangling.

### py34 | Interchangeable tool clients and protocols

**Duck typing**: Python cares about **what an object can do**, not what class it is. "If it walks like a duck and quacks like a duck, it's a duck."

```python
def total_length(items):
    return sum(len(x) for x in items)   # works for anything with __len__: str, list, dict, custom classes
```

**Abstract Base Classes (`abc`)**: when you want to **enforce** an interface:

```python
from abc import ABC, abstractmethod

class PaymentGateway(ABC):
    @abstractmethod
    def charge(self, amount: int) -> str: ...

class Razorpay(PaymentGateway):
    def charge(self, amount): return "txn_123"

PaymentGateway()        # TypeError: can't instantiate an abstract class
```

**Protocols** (`typing.Protocol`, 3.8+): **structural typing** for static type checkers. A class matches if it has the right methods, with **no inheritance needed**. That's duck typing that mypy can check, similar to Go interfaces:

```python
from typing import Protocol

class Notifier(Protocol):
    def send(self, msg: str) -> None: ...

class EmailNotifier:                       # doesn't inherit from Notifier
    def send(self, msg: str) -> None: print("email:", msg)

def alert(n: Notifier): n.send("disk full")
alert(EmailNotifier())                     # OK for the type checker
```

Compared with Java: ABC ≈ an abstract class or interface (nominal, explicit); Protocol ≈ an interface you satisfy implicitly.

### py35 | Dataclasses for internal records

`@dataclass` generates `__init__`, `__repr__`, `__eq__` (and optionally ordering, hashing, immutability) from type-annotated fields, so plain data classes need no boilerplate.

```python
from dataclasses import dataclass, field

@dataclass
class Order:
    id: int
    items: list[str] = field(default_factory=list)   # safe mutable default
    total: float = 0.0
    paid: bool = False

o = Order(1, ["book"], 499.0)
print(o)                     # Order(id=1, items=['book'], total=499.0, paid=False)
o == Order(1, ["book"], 499.0)   # True (value equality)

@dataclass(frozen=True, slots=True)  # immutable + hashable; slots saves memory (3.10+)
class Point:
    x: float
    y: float
```

| | `namedtuple` / `NamedTuple` | `@dataclass` | Pydantic `BaseModel` |
|---|---|---|---|
| Mutable | no | yes (or `frozen=True`) | yes (configurable) |
| Validation | none | **none**: type hints aren't enforced | **validates and converts** at runtime |
| Speed | fastest | fast | slower (but pydantic-core is in Rust) |
| Best for | small immutable records | internal domain objects | **external data**: API requests, config, JSON |

Key interview point: dataclass type hints are **not checked** at runtime (`Order("x")` works). Use Pydantic at system boundaries (FastAPI request bodies, env config) and dataclasses inside your code.

### py54 | Type annotations and runtime behavior

Annotations let you describe the contract of a tool before you wire it into an agent. A type checker can flag a caller that passes a string where a list of strings is expected. Python still executes the call unless the function or a library checks the value.

```python
def first_passage(passages: list[str]) -> str | None:
    return passages[0] if passages else None

print(first_passage(["five days", "ten days"]))  # five days
print(first_passage("five days"))                # f
```

The second call illustrates why a successful run is weak evidence that the caller supplied the right type. A string also supports indexing, so the mistake produces the first character and can silently degrade a prompt. The return annotation says callers must handle an empty list, which yields `None`.

Use a hint for an internal function and runtime validation at the boundary where JSON, a model proposal or a client request arrives. FastAPI and Pydantic deliberately inspect annotations and build validation rules from them. An ordinary Python function does not acquire these rules simply by having annotations.

### py55 | Pydantic at a data boundary

**Pydantic** validates and parses data using type hints: you declare a model, and it **checks and converts** incoming data at runtime, raising clear errors. It's the backbone of FastAPI and widely used for configuration and parsing LLM output. Version 2's core is written in **Rust** (pydantic-core), so it's fast.

```python
from pydantic import BaseModel, Field, EmailStr, field_validator, ValidationError
from datetime import datetime

class User(BaseModel):
    id: int
    email: EmailStr
    name: str = Field(min_length=1, max_length=50)
    age: int | None = Field(default=None, ge=0, le=130)
    tags: list[str] = []
    created_at: datetime

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        return v.strip().title()

u = User(id="42", email="a@b.com", name=" asha ", created_at="2026-10-28T10:00:00")
u.id            # 42 (the string "42" was coerced to int)
u.name          # "Asha"
u.model_dump()  # to a dict;  u.model_dump_json() to JSON

try:
    User(id="x", email="bad", name="", created_at="nope")
except ValidationError as e:
    print(e.errors())   # every field error with its location and message
```

Key ideas:
- **Parsing, not just validation**: by default it converts compatible input (`"42"` → `42`); `strict=True` disables that.
- Nested models, lists of models, optional fields, defaults; mutable defaults are copied safely per instance.
- `model_validate(dict)` / `model_validate_json(text)` to parse; `model_dump(exclude=..., by_alias=True)` to serialise.
- **pydantic-settings** loads typed configuration from environment variables and `.env` files.

Pydantic vs dataclasses: **Pydantic for untrusted input** (API bodies, config, external APIs); dataclasses for internal objects.

### py64 | Validate model-proposed arguments

A model might propose `search_handbook` with arguments `{"query": "leave carryover"}`. Valid JSON can still have the wrong fields. Give the tool a Pydantic model and validate the arguments before using them.

```python
from pydantic import BaseModel, Field

class SearchArgs(BaseModel):
    query: str = Field(min_length=1)

args = SearchArgs.model_validate_json('{"query": "leave carryover"}')
print(args.query)  # leave carryover
```

If the model sends `{"topic": "leave"}`, Pydantic raises `ValidationError` because `query` is missing. The application can tell the model which field to correct before trying the tool. A valid query can still refer to a private document. The search function must enforce the signed-in user's access. [Pydantic model validation](https://docs.pydantic.dev/latest/concepts/models/#validating-data)

#### Separate parsing, permissions and evidence

The model proposes `{"query": "leave", "limit": 5000}`. The JSON parser accepts it. A schema with `limit: int = Field(ge=1, le=10)` rejects it. Configure `ConfigDict(extra="forbid")` when unexpected fields should be errors. Test one malformed JSON string, one object with an invalid field, and one valid proposal.

Now suppose it proposes a well-formed search for executive compensation. Validation establishes that the application can interpret the request. The signed-in user's permissions determine which documents the tool may retrieve. Take the tenant ID from authenticated request context. On the return trip, validating `sources: list[str]` only establishes that the citations are strings. Check that each ID belongs to the results returned in this run. If search found nothing, let the caller see that outcome.

[Python dataclasses](https://docs.python.org/3/library/dataclasses.html) · [Pydantic models](https://docs.pydantic.dev/latest/concepts/models/)

## Iterators, generators and streamed output

A generator lets the consumer ask for another item while the producer keeps its place. The same idea works for lines in a file, batches of documents, or chunks of a model reply. Trace an ordinary generator before the async version. Adding asynchronous iteration lets a producer wait for another chunk to arrive while other requests make progress.

### py24 | Iterables and one-pass iterators

- **Iterable**: anything you can loop over. It has `__iter__()` that returns an iterator. Lists, tuples, strings, dicts, sets, files, ranges.
- **Iterator**: an object that produces values one at a time with `__next__()`, and raises `StopIteration` when done. Iterators are also iterable (`__iter__` returns `self`), and they're **one-shot**: once exhausted, they stay empty.

```python
nums = [1, 2]           # iterable (can be looped over many times)
it = iter(nums)         # iterator
next(it)                # 1
next(it)                # 2
next(it)                # StopIteration

# what a for loop does under the hood
it = iter(nums)
while True:
    try:
        x = next(it)
    except StopIteration:
        break
```

A custom iterator class:

```python
class Countdown:
    def __init__(self, start): self.n = start
    def __iter__(self): return self
    def __next__(self):
        if self.n <= 0:
            raise StopIteration
        self.n -= 1
        return self.n + 1

list(Countdown(3))      # [3, 2, 1]
```

The classic gotcha: iterating a generator or `map` object twice gives nothing the second time.

### py25 | Suspending a function with yield

A **generator function** contains `yield`. Calling it doesn't run the body: it returns a **generator object** (an iterator). Each `next()` runs the body until the next `yield`, hands back that value, and **pauses with all local state saved**. The next call resumes right after the `yield`.

![A generator pauses at yield and resumes on the next request for an item](/docs-img/py-01/generator.jpg)

```python
def read_large_file(path):
    with open(path) as f:
        for line in f:          # the file itself is a lazy iterator
            yield line.rstrip()

def count_up_to(n):
    i = 1
    while i <= n:
        yield i                 # pause here
        i += 1                  # resume here on the next next()

gen = count_up_to(3)
next(gen), next(gen), next(gen)  # (1, 2, 3); then StopIteration

# pipeline of lazy steps: constant memory even for a 50GB file
errors = (l for l in read_large_file("app.log") if "ERROR" in l)
first_10 = [next(errors) for _ in range(10)]
```

Why use them:
- **Memory**: produce items on demand instead of building a full list (O(1) vs O(n) memory).
- **Infinite sequences**, streaming data, pipelines (read → filter → transform).
- Simpler than writing an iterator class.

`return` inside a generator ends it (raising `StopIteration`).

### py26 | Choosing a list or a generator

| | List | Generator |
|---|---|---|
| Evaluation | **eager**: everything computed up front | **lazy**: one item per `next()` |
| Memory | all items stored | only the current state |
| Reusable | yes, iterate many times | **one pass** only |
| Indexing / `len()` | yes | no |
| Good for | small data you'll reuse or index | huge or infinite data, pipelines, streaming |

```python
import sys
sys.getsizeof([x for x in range(1_000_000)])   # ~8 MB
sys.getsizeof((x for x in range(1_000_000)))   # ~200 bytes
```

`return` vs `yield`:
- `return` **ends** the function and gives back a single value.
- `yield` **pauses** it, gives back a value, and can be resumed for more.

Related: **`yield from iterable`** delegates to another iterable or generator (flattening nested generators):

```python
def flatten(nested):
    for item in nested:
        if isinstance(item, list):
            yield from flatten(item)
        else:
            yield item
list(flatten([1, [2, [3, 4]], 5]))   # [1, 2, 3, 4, 5]
```

### py63 | Consuming an asynchronous stream

An **async generator** is an `async def` function that uses `yield`. It produces values **lazily**, and it can `await` between them: ideal for streaming data that arrives over the network.

```python
import asyncio, httpx

async def paginate(client: httpx.AsyncClient, url: str):
    """Yield every item across all pages, fetching each page only when it's needed."""
    while url:
        r = await client.get(url)                  # await inside the generator
        data = r.json()
        for item in data["items"]:
            yield item                             # hand back one item at a time
        url = data.get("next")

async def main():
    async with httpx.AsyncClient() as client:
        async for item in paginate(client, "https://api.example.com/orders"):   # async for
            process(item)
            if done(item):
                break                              # stops fetching further pages

# async comprehension
names = [u["name"] async for u in paginate(client, url)]
```

The protocol underneath (the async version of the iterator protocol):
- an **async iterable** has `__aiter__()`, which returns an async iterator;
- an **async iterator** has `async __anext__()`, which raises `StopAsyncIteration` at the end.

Where you meet them:
- streaming LLM tokens (`async for chunk in client.messages.stream(...)`);
- reading a DB cursor or Kafka consumer without loading everything;
- FastAPI `StreamingResponse` and Server-Sent Events, which take an async generator;
- `async with` + `async for` in aiohttp, httpx and websockets.

Caveats: you can't use a plain `for` on them; closing early runs the generator's cleanup (`finally`) via `aclose()`; and `contextlib.aclosing()` guarantees that cleanup happens.

#### Trace the first visible text

```python
async def text_parts(events):
    async for event in events:
        if event.get("type") == "text":
            yield event["text"]
```

Suppose a provider sends a start event, a text event carrying “Five”, then another carrying “ days.”. Calling `text_parts(events)` creates an async generator. The first iteration skips the start event, waits if necessary, and yields “Five”. The consumer can send that text to the browser immediately. The next iteration resumes just after `yield`. Collecting the whole stream first produces the same final text, but the user waits longer for the first word.

Provider events and network chunks have different boundaries. A raw HTTP read can stop in the middle of a JSON event. Let the SDK or an event parser reconstruct complete events before reading their fields. If the user disconnects, stop consuming and close the provider stream using its documented cleanup mechanism.

[Python generators](https://docs.python.org/3/tutorial/classes.html#generators) · [Asynchronous iterators](https://docs.python.org/3/reference/datamodel.html#asynchronous-iterators)

### pe17 | Chunk a list with a generator | write

Write a **generator** `chunks(items, size)` that yields consecutive slices of `size` items (the last one may be shorter).

**New here:** `yield`, `range(start, stop, step)`, and laziness: nothing runs until someone asks for the next value.

```python starter
def chunks(items, size):
    pass
```

```python tests
import types
assert list(chunks([1, 2, 3, 4, 5], 2)) == [[1, 2], [3, 4], [5]]
assert list(chunks([1, 2, 3], 3)) == [[1, 2, 3]]
assert list(chunks([], 4)) == []
assert list(chunks("abcdefg", 3)) == ["abc", "def", "g"], "slices keep the type: a string gives strings"
assert isinstance(chunks([1], 1), types.GeneratorType), "uses yield"
```

```python solution
def chunks(items, size):
    for i in range(0, len(items), size):
        yield items[i:i + size]
```

#### Why

Any function containing `yield` returns a generator. Each `next()` runs the body up to the next `yield` and pauses there. `range(0, len(items), size)` steps through 0, size, 2·size… and the slice `items[i:i + size]` never runs off the end. Generators are how Python streams big files and pages through results using constant memory.

## Concurrency for model and tool calls

A user asks for a policy and their account balance. Both lookups can start immediately. The final model call needs both results. If the lookups take 400 ms and 700 ms, sequential calls cost about 1.1 seconds of waiting. Starting them together takes about 700 ms plus overhead. Draw those dependencies before adding concurrency.

### py46 | Coroutines and the event loop

`asyncio` runs **many tasks concurrently on one thread** using **cooperative multitasking**: a task runs until it hits `await` on something that isn't ready (a network response), then **yields control** to the event loop, which runs another task that is ready.

```python
import asyncio

async def fetch(name, delay):          # `async def` defines a COROUTINE function
    print(f"start {name}")
    await asyncio.sleep(delay)         # yield to the loop while "waiting on I/O"
    print(f"done {name}")
    return name

async def main():
    # run concurrently: total ≈ 2s, not 3s
    results = await asyncio.gather(fetch("a", 1), fetch("b", 2))
    print(results)                     # ['a', 'b']

asyncio.run(main())                    # create the event loop, run main, close the loop
```

The pieces:
- **Coroutine**: what calling an `async def` function returns. Calling it doesn't run anything until it's awaited or scheduled.
- **Event loop**: the scheduler. It keeps a queue of ready tasks and uses the OS's I/O notification (epoll/kqueue/IOCP) to know which sockets are ready.
- **Task**: a coroutine scheduled to run on the loop (`asyncio.create_task`).
- **`await`**: "pause me until this finishes; let others run meanwhile".

The golden rule: **never block the loop**. `time.sleep(2)`, `requests.get()`, or a heavy CPU loop inside a coroutine freezes **every** task. Use async libraries, `await asyncio.sleep`, or offload with `asyncio.to_thread()`.

Same model as Node's event loop; the difference is that Python makes it explicit (`async`/`await` everywhere, a separate async library ecosystem).

### py47 | Scheduling independent work

```python
async def main():
    # 1. Sequential: one after another (total = 1 + 2 = 3s)
    a = await fetch("a", 1)
    b = await fetch("b", 2)

    # 2. gather: run concurrently, results in INPUT order (total ≈ 2s)
    a, b = await asyncio.gather(fetch("a", 1), fetch("b", 2))
    results = await asyncio.gather(*coros, return_exceptions=True)  # errors returned as values

    # 3. create_task: start now, await later (do other work meanwhile)
    task = asyncio.create_task(fetch("c", 1))
    await do_something_else()
    c = await task

    # 4. TaskGroup (3.11+): structured concurrency, the modern default
    async with asyncio.TaskGroup() as tg:
        t1 = tg.create_task(fetch("x", 1))
        t2 = tg.create_task(fetch("y", 2))
    # here every task is finished; if one failed, the OTHERS ARE CANCELLED and
    # the errors are raised together as an ExceptionGroup
    print(t1.result(), t2.result())

    # timeouts
    async with asyncio.timeout(5):           # 3.11+ (or asyncio.wait_for(coro, 5))
        await slow_call()
```

Key differences:
- `gather` doesn't cancel the other tasks when one fails (unless you cancel them yourself). `TaskGroup` does: no orphaned tasks.
- Keep a reference to tasks created with `create_task`. The loop holds only weak references, so a fire-and-forget task can be garbage collected mid-run.
- `asyncio.as_completed(coros)` processes results **as they finish**.

### py48 | Bounded concurrency and blocking libraries

**Limiting concurrency** (rate limits, connection pools): use a `Semaphore`:

```python
import asyncio, httpx

async def fetch_all(urls, limit=10):
    sem = asyncio.Semaphore(limit)                 # at most 10 requests in flight
    async with httpx.AsyncClient(timeout=10) as client:
        async def fetch(url):
            async with sem:
                r = await client.get(url)
                r.raise_for_status()
                return r.json()
        return await asyncio.gather(*(fetch(u) for u in urls))
```

Without it, `gather` over 10,000 URLs opens 10,000 connections at once.

**Calling blocking code** without freezing the event loop:

```python
import asyncio

def blocking_resize(image): ...           # CPU or blocking I/O (a sync library)

async def handler(image):
    # I/O-bound or GIL-releasing blocking call -> a worker thread
    result = await asyncio.to_thread(blocking_resize, image)

    # CPU-bound pure-Python work -> a process pool
    loop = asyncio.get_running_loop()
    result = await loop.run_in_executor(process_pool, heavy_compute, data)
```

Other patterns: `asyncio.Queue` for producer–consumer pipelines with N worker coroutines, and `asyncio.wait_for` / `asyncio.timeout` around every network call.

FastAPI does the thread offloading automatically for routes declared with plain `def`.

### py43 | The GIL and Python bytecode

The **Global Interpreter Lock** is a mutex in CPython that lets **only one thread execute Python bytecode at a time** in a process.

Why it exists: CPython's memory management uses **reference counting**. The GIL makes refcount updates and the interpreter's internals thread-safe cheaply, without fine-grained locks everywhere, and makes single-threaded code and C extensions simple and fast.

Consequences:
- **CPU-bound** pure-Python code does **not** speed up with threads: two threads doing math take about as long as one (or longer, because of switching).
- **I/O-bound** code **does** benefit from threads: the GIL is **released** while waiting on I/O (network, disk, `time.sleep`), so other threads run.
- Many C extensions (NumPy, hashing, compression) **release the GIL** during heavy work, so they can run in parallel.
- The GIL does **not** make your code thread-safe: `count += 1` is several bytecodes, and a thread switch can happen between them. You still need locks.

```python
# CPU-bound: threads don't help; use processes
from concurrent.futures import ProcessPoolExecutor
with ProcessPoolExecutor() as pool:
    results = list(pool.map(heavy_compute, chunks))   # true parallelism, one GIL per process
```

What's changing: **PEP 703** added an optional **free-threaded build** (no GIL): experimental in 3.13 and officially supported (still optional, not the default) in 3.14. Single-threaded code is a bit slower, and C extensions need updates. The default CPython still has the GIL.

### py44 | Choosing threads, processes or asyncio

| | `threading` | `multiprocessing` | `asyncio` |
|---|---|---|---|
| Parallel CPU work | **no** (GIL) | **yes**: separate processes, one GIL each | no (single thread) |
| Good for | **I/O-bound** work with blocking libraries | **CPU-bound** work | **I/O-bound** work with **many** concurrent connections |
| Memory | shared (needs locks) | separate (data is pickled between processes) | shared on one loop; state may change across an `await` |
| Overhead | per-thread scheduling and stack memory | high (process start-up, pickling) | very low (thousands of coroutines are cheap) |
| Switching | **preemptive** (the OS decides) | OS processes | **cooperative**: only at `await` |
| Library requirement | any blocking library works | picklable functions and data | needs **async libraries** (httpx, asyncpg, aiokafka) |

```python
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
import asyncio, httpx

# threads: 50 blocking HTTP calls concurrently
with ThreadPoolExecutor(max_workers=20) as pool:
    pages = list(pool.map(requests_get, urls))

# processes: CPU-heavy image resizing on every core
with ProcessPoolExecutor() as pool:
    thumbs = list(pool.map(resize, images))

# asyncio: thousands of concurrent requests on one thread
async def main():
    async with httpx.AsyncClient() as client:
        pages = await asyncio.gather(*(client.get(u) for u in urls))
asyncio.run(main())
```

Rule of thumb: **CPU-bound → processes. I/O-bound with an async stack (FastAPI) → asyncio. I/O-bound with blocking libraries → threads.** `concurrent.futures` gives threads and processes the same simple API.

### py60 | Concurrent fetches with limits and timeouts

Two independent read-only lookups can run together. The next example accepts an async `lookup` function supplied by the caller, so the same code can run against a real client or a fast fake. A permit covers an actual attempt. Sleeping between attempts releases the permit so another lookup can use it.

```python
import asyncio

async def fetch_sources(names, lookup, slots):
    async def fetch_one(name):
        for attempt in range(2):
            try:
                async with slots:
                    return await asyncio.wait_for(lookup(name), timeout=2)
            except TimeoutError:
                if attempt == 1:
                    raise
                await asyncio.sleep(0.1)

    return await asyncio.gather(
        *(fetch_one(name) for name in names), return_exceptions=True
    )
```

On Python 3.11+, `wait_for` raises `TimeoutError` when an attempt expires. In this example a timeout gets one retry. A bad argument or invalid credential should surface immediately. Results keep their input order, even if the second lookup finishes first. With `return_exceptions=True`, inspect each result before building the prompt. Converting a failure object into a string would accidentally supply an error as evidence.

The two-second limit starts after acquiring a slot. Waiting for the permit and sleeping between attempts still consume the caller's time. Wrap the entire operation in `asyncio.timeout(...)` when the request also needs an overall deadline. For production retries, respect any provider retry interval, add jitter, and account for retries already performed by the SDK.

#### Follow a slow request through the service

If each user starts five independent searches, twenty users can trigger a hundred provider calls. A semaphore with eight permits shared by the application process allows at most eight inside the guarded operation. Creating a semaphore per request only limits that request. Four processes with eight permits each can still make thirty-two simultaneous calls.

Eight permits say nothing about requests per minute. Fast calls can start far more than eight times a second. Use a rate limiter for a time-based quota and a deadline for calls that stop making progress. Decide what should happen if one search fails. A public policy answer might still work without the FAQ results. An account-specific answer may require both sources.

A synchronous I/O client can run through `asyncio.to_thread`. Moving a long pure-Python calculation to a thread on a conventional GIL-enabled build leaves it competing for Python execution time. For substantial CPU work, consider a separate process or a native library that releases the GIL.

[Python coroutines, tasks and cancellation](https://docs.python.org/3/library/asyncio-task.html) · [Synchronization primitives](https://docs.python.org/3/library/asyncio-sync.html)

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

### pe54 | Limit concurrent API calls | fix

`run_all` fires every call at once. Allow at most `limit` calls running at the same time, still concurrent and still in prompt order.

**New here:** `asyncio.Semaphore`, `async with`, and a small async helper defined inside the function.

```python starter
import asyncio


async def call_llm(prompt, stats):
    stats["running"] += 1
    stats["peak"] = max(stats["peak"], stats["running"])
    await asyncio.sleep(0.05)       # pretend this is a slow API call
    stats["running"] -= 1
    return prompt.upper()


async def run_all(prompts, limit, stats):
    return await asyncio.gather(*(call_llm(p, stats) for p in prompts))
```

```python tests
stats = {"running": 0, "peak": 0}
results = await run_all([f"p{i}" for i in range(10)], 3, stats)
assert results == [f"P{i}" for i in range(10)], "results in prompt order"
assert stats["peak"] == 3, "never more than 3 at once, and all 3 slots used"
small = {"running": 0, "peak": 0}
assert await run_all(["a", "b"], 5, small) == ["A", "B"]
assert small["peak"] == 2
```

#### Hint

```python
sem = asyncio.Semaphore(limit)

async def limited(p):
    async with sem:
        return await call_llm(p, stats)
```

```python solution
import asyncio


async def call_llm(prompt, stats):
    stats["running"] += 1
    stats["peak"] = max(stats["peak"], stats["running"])
    await asyncio.sleep(0.05)
    stats["running"] -= 1
    return prompt.upper()


async def run_all(prompts, limit, stats):
    sem = asyncio.Semaphore(limit)

    async def limited(p):
        async with sem:
            return await call_llm(p, stats)

    return await asyncio.gather(*(limited(p) for p in prompts))
```

#### Why

LLM and HTTP APIs rate-limit you, and gathering 1,000 calls would open 1,000 connections. `Semaphore(n)` lets at most n coroutines inside `async with` at once while the rest wait their turn. For a **blocking** function (a sync SDK, file I/O) inside async code, use `await asyncio.to_thread(fn, *args)` so it doesn't freeze the loop.

## Failures, resource ownership and caching

An invalid tool argument and a provider timeout may both leave the user without an answer. They need different handling. Repeating the invalid argument wastes money. Retrying a read-only lookup after a brief outage can succeed. A stream still needs closing in either case. These sections explain where to catch errors, what to release, and which results are safe to reuse.

### py40 | Handling expected exceptions

```python
def read_config(path):
    try:
        f = open(path)
    except FileNotFoundError:
        return {}                        # handle a specific, expected error
    except (PermissionError, IsADirectoryError) as e:
        raise RuntimeError(f"cannot read {path}") from e   # wrap, keeping the cause
    else:
        with f:                          # runs ONLY if no exception happened in try
            return json.load(f)
    finally:
        print("done")                    # ALWAYS runs: success, error, or return
```

- `except` clauses are checked **top to bottom**: put specific exceptions before general ones.
- `else` keeps the "success path" out of the `try` so you don't accidentally catch errors from it.
- `finally` is for cleanup (prefer a `with` block for resources).
- `raise ... from e` chains exceptions (you see "The above exception was the direct cause of..."); `raise` alone re-raises the current one.

Anti-patterns:
- **Bare `except:`** also catches `KeyboardInterrupt` and `SystemExit`. Catch `Exception` at most, and only at boundaries (a request handler, a worker loop) where you log and recover.
- Silently swallowing errors (`except Exception: pass`).

The hierarchy: `BaseException` → `Exception` → `ValueError`, `KeyError`, `TypeError`, `OSError`... Python 3.11 added **exception groups** (`except*`), used with `asyncio.TaskGroup`.

### py41 | Translating errors at the tool boundary

```python
class AppError(Exception):
    """Base for this app's errors, so callers can catch them all."""

class NotFoundError(AppError):
    def __init__(self, resource, id):
        super().__init__(f"{resource} {id} not found")
        self.resource, self.id = resource, id

class PaymentDeclined(AppError):
    pass

try:
    raise NotFoundError("Order", 42)
except AppError as e:
    log.warning("app error: %s", e)
```

Good practice: one base exception per library or app, specific subclasses for specific failures, extra context as attributes. In FastAPI you map them to HTTP responses with an exception handler.

**EAFP vs LBYL**, two styles:
- **LBYL** ("Look Before You Leap"): check first, then act.
- **EAFP** ("Easier to Ask Forgiveness than Permission"): just try it, and handle the exception. This is the **Pythonic** style.

```python
# LBYL
if "port" in config and config["port"].isdigit():
    port = int(config["port"])

# EAFP
try:
    port = int(config["port"])
except (KeyError, ValueError):
    port = 8000
```

EAFP avoids race conditions (the file could be deleted between your check and your open) and double lookups. Exceptions in Python are relatively cheap, especially when they're rare.

### py42 | Resource cleanup with context managers

A **context manager** sets something up and **guarantees cleanup** with a `with` block, even if an exception happens: files, locks, DB transactions, connections, timers.

```python
with open("data.txt") as f:          # the file is closed automatically
    data = f.read()

with lock:                            # acquire, then always release
    counter += 1
```

**Class-based**: implement `__enter__` and `__exit__`:

```python
import time

class Timer:
    def __enter__(self):
        self.start = time.perf_counter()
        return self                               # bound to the `as` target
    def __exit__(self, exc_type, exc, tb):
        self.elapsed = time.perf_counter() - self.start
        print(f"took {self.elapsed:.3f}s")
        return False                              # False/None: don't swallow exceptions

with Timer() as t:
    work()
```

**Generator-based** with `contextlib`: shorter:

```python
from contextlib import contextmanager

@contextmanager
def transaction(conn):
    tx = conn.begin()
    try:
        yield conn            # the body of the with block runs here
        tx.commit()
    except Exception:
        tx.rollback()
        raise
```

`__exit__` receives the exception details; returning `True` suppresses the exception (use it carefully: `contextlib.suppress(FileNotFoundError)` does this deliberately). Async versions: `async with` and `__aenter__`/`__aexit__` (`@asynccontextmanager`), used for async DB sessions and FastAPI's lifespan.

Java equivalent: try-with-resources plus `AutoCloseable`.

### py58 | Least-recently-used caching

An **LRU (least recently used) cache** evicts the item that hasn't been used for the longest time once it's full. Both `get` and `put` must be **O(1)**.

```python
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.data: OrderedDict[int, int] = OrderedDict()

    def get(self, key: int) -> int:
        if key not in self.data:
            return -1
        self.data.move_to_end(key)          # mark as most recently used
        return self.data[key]

    def put(self, key: int, value: int) -> None:
        if key in self.data:
            self.data.move_to_end(key)
        self.data[key] = value
        if len(self.data) > self.capacity:
            self.data.popitem(last=False)   # evict the least recently used (the front)

cache = LRUCache(2)
cache.put(1, 1); cache.put(2, 2)
cache.get(1)        # 1  (1 is now most recent)
cache.put(3, 3)     # evicts 2
cache.get(2)        # -1
```

How it works: `OrderedDict` is a hash map **plus a doubly linked list**, giving O(1) lookup and O(1) move/evict. If the interviewer forbids `OrderedDict`, build it yourself: a `dict` mapping key → node, and a doubly linked list with dummy head and tail nodes.

For function results in real code: `@functools.lru_cache(maxsize=1000)`. For thread safety, guard with a lock. For multiple servers, use Redis with an `allkeys-lru` eviction policy.

### py67 | Cache keys for generated answers

Cache a generated answer only when you can identify which inputs make it safe to reuse. A public handbook summary might depend on the question, document version, prompt template, model version and generation settings. A user's balance also depends on their identity, current records and permission to see them.

```python
import hashlib
import json

def public_summary_key(question, handbook_version, model_version):
    key_fields = {
        "task": "public-handbook-summary-v1",
        "question": question,
        "handbook": handbook_version,
        "model": model_version,
    }
    encoded = json.dumps(key_fields, sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
```

Here the task version represents a fixed prompt and fixed generation settings. Change that version when either changes. Hashing produces a compact key; it cannot fix omitted inputs. A new document version can immediately select a different cache entry. A time-to-live limits how long abandoned entries remain. Bound the cache's size as well.

For private results, recheck the caller's access and scope the entry to the actual data and permission version, or leave the answer uncached. A similarity search for an old answer needs even more care. “How many days can I carry over?” and “How many days did I carry over?” have similar wording and quite different sources of truth.

#### Decide whether to repeat the operation

Two people ask “How many leave days do I have?” with the same model and temperature. A cache keyed by question would serve one person's answer to another. Cache public policy passages under a document-version key if appropriate, and look up each person's current balance inside their own authorized request.

The same distinction matters for retries. Repeating a handbook search is usually safe. Repeating a tool that submits a leave request after a timeout might submit it twice. The timeout only establishes that the caller didn't receive a reply. Use a durable operation ID for deduplication, look up the recorded outcome, or return an uncertain status the caller can resolve. A generic retry decorator cannot infer those semantics from an exception class.

[Python exceptions and cleanup](https://docs.python.org/3/tutorial/errors.html) · [Python caching](https://docs.python.org/3/library/functools.html#functools.lru_cache)

## Test and explain an agent run

A model can produce different wording on every run. A unit test can still establish something precise. Given a known tool proposal and a fixed search result, the application should validate the arguments, call the right tool once, return its result to the model and stop. Keep those rules in ordinary Python so the test can supply a small fake client. Use a separate integration test for the real SDK contract.

### py50 | Modules, packages and import-time behavior

- **Module**: a single `.py` file. Importing it runs it **once** and caches it in `sys.modules`.
- **Package**: a **directory** of modules, usually with an `__init__.py` (which runs on import and can expose a public API). Without one, it's a namespace package.

```
myapp/
  __init__.py
  services/
    __init__.py
    orders.py
  main.py
```
```python
from myapp.services.orders import create_order     # absolute import (preferred)
from .orders import create_order                   # relative import, inside the package
```

**`__name__ == "__main__"`**: every module has a `__name__`. When the file is **run directly** (`python script.py`), `__name__` is `"__main__"`; when it's **imported**, it's the module name. So this guard runs code only when the file is executed as a script, not when it's imported:

```python
def main():
    ...

if __name__ == "__main__":
    main()          # doesn't run during `import script` (e.g. in tests)
```

How imports find modules: `sys.path` (the script's directory, `PYTHONPATH`, site-packages). `python -m package.module` runs a module with the package context set correctly.

### py52 | Isolated environments and dependencies

A **virtual environment** is an isolated Python installation per project (its own `site-packages`), so projects can use different package versions without conflicts. It's like a per-project `node_modules`.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install fastapi uvicorn
pip freeze > requirements.txt    # pin exact versions
pip install -r requirements.txt
```

Modern project files:
- **`pyproject.toml`**: the standard project config (metadata, dependencies, tool settings for ruff, pytest, mypy). Like `package.json` or `pom.xml`.
- **Lockfiles** pin the exact versions of everything, including transitive dependencies, for reproducible builds.

Tools:
- **pip + venv**: built in, minimal (pip-tools adds lockfiles).
- **Poetry**: dependency resolution, lockfile, virtualenvs and publishing in one tool.
- **uv** (from Astral, written in Rust): a very fast replacement for pip, pip-tools, virtualenv and pyenv. `uv init`, `uv add fastapi`, `uv sync`, `uv run`. Quickly becoming the default in new projects.

```bash
uv init myapi && cd myapi
uv add fastapi "uvicorn[standard]"
uv run uvicorn app.main:app --reload
```

Best practices: one venv per project, never `sudo pip install` into the system Python, commit the lockfile, pin the Python version (`.python-version`), and separate dev dependencies (pytest, ruff) from runtime ones.

### py56 | Fixtures and parameterized tests

**pytest** is the standard test runner: plain `assert` statements, automatic test discovery (`test_*.py`, `test_*` functions) and powerful **fixtures**.

```python
# test_pricing.py
import pytest
from pricing import apply_discount

def test_ten_percent():
    assert apply_discount(100, 10) == 90       # readable failure diff on its own

def test_negative_discount_rejected():
    with pytest.raises(ValueError, match="discount"):
        apply_discount(100, -5)

@pytest.mark.parametrize("price, pct, expected", [
    (100, 0, 100),
    (100, 50, 50),
    (80, 25, 60),
])
def test_table(price, pct, expected):            # one test per row
    assert apply_discount(price, pct) == expected

# fixtures: reusable setup and teardown, injected by name
@pytest.fixture
def db():
    conn = create_test_db()
    yield conn                                   # the test runs here
    conn.close()                                 # teardown

def test_save_user(db):
    db.insert(User(name="A"))
    assert db.count() == 1
```

Know these:
- **Fixture scopes**: `function` (default), `module`, `session` (e.g. one DB container for the whole run).
- `conftest.py` shares fixtures across test files.
- Built-in fixtures: `tmp_path`, `monkeypatch`, `capsys`.
- Plugins: `pytest-asyncio` for async tests, `pytest-cov` for coverage, `pytest-xdist` for parallel runs.

### py57 | Fakes, mocks and assertions

`unittest.mock` replaces real dependencies (HTTP calls, the DB, time, email) with controllable fakes.

```python
from unittest.mock import patch, MagicMock, AsyncMock
import pytest

# services.py
import requests
def get_user_name(user_id):
    r = requests.get(f"https://api.example.com/users/{user_id}")
    r.raise_for_status()
    return r.json()["name"]

# test_services.py
@patch("services.requests.get")                 # patch WHERE IT IS LOOKED UP, not where it's defined
def test_get_user_name(mock_get):
    mock_get.return_value.json.return_value = {"name": "Asha"}
    assert get_user_name(1) == "Asha"
    mock_get.assert_called_once_with("https://api.example.com/users/1")

def test_handles_error():
    with patch("services.requests.get") as mock_get:
        mock_get.side_effect = ConnectionError("down")   # simulate a failure
        with pytest.raises(ConnectionError):
            get_user_name(1)

# async dependencies
mock_client = AsyncMock()
mock_client.fetch.return_value = {"ok": True}

# pytest's monkeypatch for env vars and attributes
def test_env(monkeypatch):
    monkeypatch.setenv("API_KEY", "test")
```

The classic mistake is patching the wrong path: if `services.py` does `from requests import get`, you must patch `services.get`, not `requests.get`.

Better design: **inject dependencies** (pass the client in, or use FastAPI's `dependency_overrides`) so tests can swap them without patching. Libraries like `respx` / `responses` mock HTTP at the transport level; **Testcontainers** gives a real Postgres in tests.

#### Trace a complete tool turn without a provider account

```python
def answer_once(question, choose_tool, search, finish):
    proposal = choose_tool(question)
    if proposal.get("name") != "search_handbook":
        raise ValueError("Unknown tool")
    args = SearchArgs.model_validate_json(proposal["arguments"])
    hits = search(args.query)
    return finish(question, hits)
```

Here `SearchArgs` is the model from the validation chapter. Supply a fake `choose_tool` returning `{"name": "search_handbook", "arguments": '{"query":"leave"}'}`. A fake search can record its query and return one passage. A fake final model can return the first passage. Assert both the answer and that the recorded calls equal `["leave"]`. A second test with a missing query should leave the recorded calls empty.

This function allows one tool turn. A multi-step agent repeats the decision with the previous tool result in message history. Give that loop a step limit and a total deadline. If it repeatedly asks for the same action, return a controlled outcome. You can now explain what the model proposes, what Python validates, where work happens, what the next model call sees, and how the run stops.

[Python mock objects](https://docs.python.org/3/library/unittest.mock.html) · [pytest fixtures](https://docs.pytest.org/en/stable/how-to/fixtures.html)

#### A one-minute interview answer

“For a handbook assistant, I’d start with the tool boundary. The model proposes a search and supplies JSON. My Python code checks the tool name, validates the arguments, and searches only documents that user can read. I keep each conversation's messages separate and give the model a small, ordered set of relevant passages. Independent network lookups can run concurrently, with a shared limit and a deadline. The final model call waits for the evidence it needs and can stream its answer. To test that flow, I’d use a fake model and a recording search function. I can then verify that a bad proposal makes zero tool calls and that a valid one uses the expected query exactly once.”
