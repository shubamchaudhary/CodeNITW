## Know where Node fits

In one deployment the browser loads a React build and calls Spring Boot or FastAPI directly. Node ran the build tools, but the deployed request never goes through a Node server. In another deployment a Node service sits between the UI and the agent. It can combine several backend calls, enforce a browser-facing contract and forward a response stream. You can explain either architecture by tracing where JavaScript actually runs.

Start with the runtime and the event loop. Then follow how a project installs its packages, how Express handles one request, and what happens when the downstream AI service sends data slowly.

### nd01 | A JavaScript runtime outside the browser

**Node.js** is a **JavaScript runtime** that runs JS outside the browser. It's built on Google's **V8** engine (which executes JS) and **libuv** (a C library for async I/O, the event loop and the thread pool). It's not a language and not a framework.

Its model: **single-threaded, event-driven, non-blocking I/O**. One thread runs your JS. Slow operations (network, disk, DB) are handed off, and their callbacks run when they finish.

**Good fit (I/O-bound work):**
- REST and GraphQL APIs, BFFs (backend-for-frontend), API gateways
- Real-time apps: chat, notifications, live dashboards (WebSockets)
- Streaming (file uploads, proxies), microservices
- Tooling: build tools, CLIs (npm, Vite, ESLint all run on Node)
- Sharing code and types with a JS/TS frontend

**Poor fit (CPU-bound work):**
- Heavy computation (video encoding, ML, large data crunching): it blocks the single thread and every other request waits. It can be done with `worker_threads`, but Java, Go or Rust are often better.

Interview framing: Node handles **many concurrent connections cheaply** because it doesn't dedicate a thread to each one.

### nd02 | Host APIs in Node and the browser

The **language** is the same (V8 runs it in Chrome too). The **environment and APIs** differ:

| | Browser | Node.js |
|---|---|---|
| Global object | `window` | `global` (both have `globalThis`) |
| DOM / BOM | `document`, `window.location`, `localStorage` | none |
| System access | sandboxed | file system, OS, processes, network sockets (`fs`, `os`, `child_process`, `net`) |
| Modules | ES modules (`<script type="module">`) | CommonJS (`require`) **and** ES modules |
| Process info | none | `process` (env vars, args, exit, signals) |
| Event loop | HTML spec (tasks, microtasks, rendering) | libuv phases (timers, poll, check, …) + `process.nextTick` |
| JS version | depends on the user's browser | **you control it** (the Node version on your server) |
| Security | runs untrusted code safely | full OS privileges: be careful with input |

Shared APIs now exist in both: `fetch`, `URL`, `AbortController`, `TextEncoder`, `structuredClone`, web streams, `crypto.randomUUID()`.

### nd03 | V8, libuv and the operating system

**V8** (from Google, written in C++):
- **Parses and executes JavaScript**: it compiles JS to machine code with a JIT (Ignition interpreter + TurboFan optimising compiler).
- Manages the **heap** and **garbage collection**, and the call stack.
- Knows nothing about files, networks or timers.

![V8 runs the callback while the operating system and libuv handle asynchronous operations](/docs-img/nd-01/architecture.jpg)

**libuv** (written in C):
- Provides the **event loop**.
- **Asynchronous I/O** across operating systems: it uses the OS's own non-blocking mechanisms (**epoll** on Linux, **kqueue** on macOS, **IOCP** on Windows) for network sockets.
- A **thread pool** (4 threads by default) for operations the OS can't do asynchronously: most **file system** calls, **DNS lookup** (`dns.lookup`), some **crypto** (`pbkdf2`, `scrypt`, `randomBytes`) and **zlib** compression.
- Timers, child processes, signals, pipes.

**Node's bindings** (C++) glue them together: your `fs.readFile` call in JS goes through a binding into libuv, and libuv later queues your callback back onto the JS thread.

One-liner for interviews: *"V8 runs the JavaScript; libuv makes it asynchronous."*

### nd07 | Comparing the event loop with Spring MVC

**Spring MVC (Tomcat), the classic model**: each request gets a **thread from a pool** (e.g. 200 threads). The thread **blocks** while waiting for the DB. Concurrency is limited by the number of threads; each thread costs memory (~1MB stack) and context-switching.

**Node**: **one thread + an event loop**; I/O is non-blocking. Thousands of concurrent connections, each costing a little memory, no thread switching.

| | Node.js | Spring MVC (classic) |
|---|---|---|
| Concurrency | event loop, async I/O | thread per request |
| Waiting on I/O | the thread serves others | the thread is parked |
| CPU-heavy work | blocks everyone (needs workers) | only blocks its own thread; uses every core naturally |
| Multi-core | needs cluster / multiple processes | one JVM uses every core |
| Shared-state bugs | rare (one thread) | races, so locks and synchronisation are needed |
| Code style | async/await everywhere | simple, sequential, blocking code |

Modern Java narrows the gap:
- **Spring WebFlux** (reactive, Netty): an event-loop model like Node.
- **Virtual threads** (Java 21, Project Loom): blocking-style code where waiting virtual threads don't hold OS threads, so you get Node-like scalability with simple code.

A good interview answer: *Node shines for I/O-bound, high-concurrency services and JS-heavy teams; Java shines for CPU-heavy work, strong typing at scale and a mature enterprise ecosystem. With virtual threads, the concurrency gap is mostly gone.*

### nd14 | Recognizing a blocked event loop

While a callback runs, **nothing else runs**: no other requests, timers or I/O callbacks. If one request spends 500ms on CPU work, every concurrent request waits 500ms. Latency spikes for everyone, and health checks may fail.

Common ways to block it:
- `*Sync` APIs in request paths (`readFileSync`, `execSync`, `crypto.pbkdf2Sync`)
- `JSON.parse`/`JSON.stringify` on huge payloads
- Heavy loops: sorting or filtering large arrays, image or PDF processing, compression
- **Catastrophic regexes** (ReDoS): `/(a+)+$/` on malicious input
- Infinite or very long synchronous loops

Fixes:
```js
// 1. Use async APIs
await fs.promises.readFile(p);
crypto.pbkdf2(pw, salt, 100000, 64, "sha512", cb);   // runs on the thread pool

// 2. Partition the work: yield to the loop between chunks
async function processInChunks(items) {
  for (let i = 0; i < items.length; i += 1000) {
    items.slice(i, i + 1000).forEach(work);
    await new Promise((r) => setImmediate(r));        // let other callbacks run
  }
}

// 3. Offload CPU work to worker_threads (or a separate service or queue)
```

Also: limit request body sizes, stream big data instead of buffering it, and avoid regexes with nested quantifiers on user input.

### nd48 | Offloading CPU work to a worker

`worker_threads` run JavaScript in **parallel threads inside the same process**. Each worker has its **own V8 instance, event loop and heap**. Use them for **CPU-intensive** work so it doesn't block the main event loop.

```js
// main.js
const { Worker } = require("node:worker_threads");

function runHash(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("./hash-worker.js", { workerData: data });
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}
app.post("/hash", async (req, res) => res.json({ hash: await runHash(req.body.text) }));

// hash-worker.js
const { parentPort, workerData } = require("node:worker_threads");
parentPort.postMessage(expensiveHash(workerData));
```

- Communication is through **messages** (data is copied with structured clone), or by **transferring** ArrayBuffers, or by sharing memory with **`SharedArrayBuffer`** + `Atomics`.
- Creating a worker is expensive (~a few ms plus memory). Use a **pool** (`piscina`) for repeated tasks.
- **Not** useful for I/O: async I/O is already non-blocking.

Use cases: image or video processing, PDF generation, compression, large JSON parsing or transformation, crypto, ML inference.

#### Diagnose two kinds of slow request

A request uses `await fetch(...)` to wait 900 ms for an agent API. During most of that time the event loop can run other callbacks. A second handler instead spends 900 ms parsing and transforming a large in-memory structure in synchronous JavaScript. During that time unrelated callbacks on the same loop wait too. Declaring this second handler `async` changes the return contract without moving its calculation.

Both requests can show the same total latency. Look at event-loop delay, CPU use and time spent waiting downstream. If the model provider is slow, more Node workers can increase pressure on it. If parsing monopolizes the loop, reduce the work per request, stream the data, or move substantial computation to a bounded worker pool. This is the relevant comparison with a blocking Spring MVC handler when both call the same remote AI service.

[Node.js and the browser](https://nodejs.org/en/learn/getting-started/differences-between-nodejs-and-the-browser) · [The Node event loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)

## Packages, modules and asynchronous work

When you open a Node repository, `package.json` is the first useful map. It tells you how to start the service and which packages it imports. The lockfile records the resolved dependency tree. Follow an import from a route into a small service function, then follow how that function delivers a value, reports failure or emits a later event.

### nd19 | Reading package.json

`package.json` describes the project: `name`, `version`, `scripts`, `main`/`exports` (the entry points), `type` (module or commonjs), `engines` (the required Node version), and its dependencies.

```json
{
  "name": "orders-api",
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": { "start": "node src/server.js", "dev": "node --watch src/server.js", "test": "vitest" },
  "dependencies": { "express": "^4.21.0", "pg": "^8.12.0" },
  "devDependencies": { "vitest": "^2.0.0", "eslint": "^9.0.0" },
  "peerDependencies": { "react": ">=18" }
}
```

- **dependencies**: needed **at runtime** in production (express, a DB driver).
- **devDependencies**: only for **development and build** (test runners, linters, TypeScript, bundlers). Skipped by `npm ci --omit=dev`, which keeps production images smaller.
- **peerDependencies**: for **libraries/plugins**: "the host app must provide this package". A React component library declares `react` as a peer so the app doesn't end up with two copies of React.
- **optionalDependencies**: installation may fail without breaking the install.

`npm run <script>` runs scripts with `node_modules/.bin` on the PATH.

### nd20 | Reproducible installs and the lockfile

**SemVer**: `MAJOR.MINOR.PATCH`, e.g. `4.21.3`
- **MAJOR**: breaking changes
- **MINOR**: new features, backwards-compatible
- **PATCH**: bug fixes

Version ranges in package.json:
- `^4.21.3`: `>=4.21.3 <5.0.0` (minor and patch updates; the npm default)
- `~4.21.3`: `>=4.21.3 <4.22.0` (patch updates only)
- `4.21.3`: exactly this version

**package-lock.json** records the **exact resolved version** (and integrity hash) of **every** package in the tree, including transitive dependencies. Without it, two installs on different days could get different versions within the ranges ("works on my machine").

- **Commit the lockfile** for applications.
- In CI and Docker, use **`npm ci`**: it installs **exactly** what the lockfile says, fails if it disagrees with package.json, and is faster and reproducible. `npm install` may update the lockfile.
- `npm outdated` shows newer versions; `npm audit` checks for known vulnerabilities.

### nd18 | ES modules and CommonJS

Enable ESM by:
- `"type": "module"` in package.json → `.js` files are ESM (use `.cjs` for CommonJS ones), or
- the `.mjs` extension for individual files.

```js
// ESM
import fs from "node:fs/promises";
import { join } from "node:path";
import config from "./config.json" with { type: "json" };   // import attributes
export const read = (p) => fs.readFile(join(process.cwd(), p), "utf8");

const data = await read("a.txt");                            // top-level await
const { default: lib } = await import("./lazy.js");          // dynamic import
```

Differences from CJS: **file extensions are required** in relative imports (`./x.js`); no `__dirname`/`require` by default (use `import.meta.dirname` / `createRequire`); module loading is async and static.

Interop:
- **ESM → CJS**: `import pkg from "cjs-lib"` works. `module.exports` becomes the default export (named exports work when Node can detect them statically).
- **CJS → ESM**: use `await import("esm-lib")`. Newer Node versions (22.12+/20.19+) also support `require()` of ESM modules that don't use top-level await.

New projects should use ESM (or TypeScript compiled to it). Much of the npm ecosystem is now ESM-only.

### nd22 | Errors in callback-based APIs

Node's classic async APIs pass the callback **an error as the first argument**, and the result after it:

```js
fs.readFile("config.json", "utf8", (err, data) => {
  if (err) {
    // handle it or return early; don't throw (nothing up the stack can catch it)
    return console.error("read failed:", err.message);
  }
  const config = JSON.parse(data);
});
```

Rules:
- `err` is `null`/`undefined` on success.
- Always **check `err` first** and `return` after handling it.
- **Never throw** inside an async callback: the original caller's stack is gone, so it becomes an uncaught exception that crashes the process.
- Call the callback **exactly once**, and consistently async (don't sometimes call it synchronously; that's "releasing Zalgo").

Modern code uses promises instead: `fs/promises`, `util.promisify(fn)`, or `async/await`.

### nd24 | EventEmitter and subscriptions

`EventEmitter` (from the `events` module) implements the **observer / pub-sub pattern**. Much of Node is built on it: HTTP servers, streams, sockets, `process`.

```js
const { EventEmitter } = require("node:events");

class OrderService extends EventEmitter {
  place(order) {
    // ...save the order
    this.emit("placed", order);                 // notify listeners
  }
}

const orders = new OrderService();
orders.on("placed", (o) => sendEmail(o));       // every time
orders.once("placed", (o) => log("first order", o.id)); // only once
orders.on("error", (err) => logger.error(err)); // IMPORTANT

orders.place({ id: 1 });
orders.off("placed", handler);                  // remove a listener
```

Key facts:
- **`emit` is synchronous**: listeners run immediately, in registration order, before `emit` returns. Wrap them in `setImmediate` if you need async.
- **The `"error"` event is special**: emitting `"error"` with **no listener** throws, which crashes the process. Always attach an error listener.
- **Memory leak warning**: more than 10 listeners for one event triggers `MaxListenersExceededWarning`. Usually it's a real leak (adding listeners per request without removing them). Raise the limit with `setMaxListeners` only if it's intended.
- `await once(emitter, "event")` and `for await (const [x] of on(emitter, "data"))` make events promise-friendly.

### nd25 | Bounding simultaneous downstream calls

`Promise.all(items.map(fetchItem))` on 10,000 items fires **10,000 requests at once**: rate limits, exhausted DB connections, out of memory, or a DoS on the downstream service.

Options:

```js
// 1. Batches: simple, but each batch waits for its slowest item
for (let i = 0; i < items.length; i += 10) {
  await Promise.all(items.slice(i, i + 10).map(processItem));
}

// 2. A worker pool: always keep N in flight (better throughput)
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;                    // safe: single-threaded JS
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
await mapLimit(urls, 5, fetchJson);

// 3. Libraries: p-limit, p-queue (also supports rate limiting)
import pLimit from "p-limit";
const limit = pLimit(5);
await Promise.all(urls.map((u) => limit(() => fetchJson(u))));
```

For very large or long-running jobs, use a **queue** (BullMQ on Redis, SQS, Kafka) with workers instead of in-process loops.

### nd55 | Server configuration and provider credentials

Follow the **12-factor** rule: keep config in the **environment**, not in code.

```js
// load .env in development only (Node 20.6+ can also do: node --env-file=.env app.js)
require("dotenv").config();

const config = {
  port: Number(process.env.PORT ?? 3000),
  dbUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  isProd: process.env.NODE_ENV === "production",
};

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);   // fail fast at startup
  return v;
}
```

- **Never commit `.env`** or secrets (add it to `.gitignore`; commit an `.env.example` instead).
- In production, inject secrets from a **secret manager** (Azure Key Vault, AWS Secrets Manager, Kubernetes Secrets, Vault).
- **Validate config at startup** (Zod or envalid), so a missing variable crashes immediately, not at 3am on the first request that needs it.
- `process.env` values are **always strings**: convert numbers and booleans explicitly.
- **`NODE_ENV=production`** matters: Express and other libraries enable caching and less verbose errors; `npm ci --omit=dev` skips devDependencies.

#### Trace a configuration value into a request

A Node adapter can read a provider credential from its environment at startup and fail early if the value is missing. A React build may also read environment variables while generating static assets. Anything included in those assets can be inspected by the person who downloads them. Keep a server-side credential on the server and expose only the browser-facing operation.

A related follow-up concerns `Promise.all`. Passing it an array of a thousand already-started fetches does not limit how many requests have started. Queue inputs first and let a small number of workers take the next input when each finishes. If another request starts its own worker group, their combined concurrency rises. A process-wide limit or an upstream gateway is the right scope when the scarce resource is shared across users.

[npm package.json](https://docs.npmjs.com/cli/configuring-npm/package-json) · [Node modules](https://nodejs.org/api/packages.html)

## Trace an Express request

Treat Express as a sequence of functions that receive the same request and response. Some attach information and pass control to the next function. Some finish the response. If JSON parsing, authentication and the route run in the wrong order, perfectly reasonable-looking functions can produce an empty body or a handler that never gets called.

### nd34 | HTTP requests and responses in core Node

```js
const http = require("node:http");

const server = http.createServer(async (req, res) => {
  // req: an IncomingMessage (a Readable stream); res: a ServerResponse (a Writable stream)
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (req.method === "POST" && req.url === "/echo") {
    let body = "";
    for await (const chunk of req) body += chunk;   // the body arrives as a stream
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(body);
  }

  res.writeHead(404).end("Not found");
});

server.listen(3000, () => console.log("listening on 3000"));
```

What you have to do yourself here: routing, body parsing (and size limits), URL and query parsing (`new URL(req.url, "http://x")`), headers, errors and middleware. **Express, Fastify and Koa** are layers on top of exactly this API.

Also know: `server.keepAliveTimeout` / `headersTimeout` (tune them behind load balancers), and `http2`/`https` modules exist.

### nd35 | Routing with Express

**Express** is a minimal web framework on top of Node's `http` module. It adds:
- **Routing** by method + path, with params (`/users/:id`).
- A **middleware pipeline** for cross-cutting concerns (auth, logging, parsing, CORS).
- Request and response helpers: `req.params`, `req.query`, `req.body` (with parsers), `res.json()`, `res.status()`, `res.redirect()`, `res.sendFile()`.
- Error-handling middleware.
- A huge ecosystem (helmet, cors, multer, passport).

```js
const express = require("express");
const app = express();

app.use(express.json({ limit: "1mb" }));          // parse JSON bodies

app.get("/users/:id", async (req, res) => {
  const user = await db.find(req.params.id);
  if (!user) return res.status(404).json({ error: "Not found" });
  res.json(user);
});

app.listen(3000);
```

Alternatives: **Fastify** (faster, schema-based validation and serialisation, first-class async), **NestJS** (structured, Angular/Spring-like: modules, dependency injection, decorators; the most familiar for Java/Spring developers), Koa, Hono.

### nd36 | Route parameters, query strings and bodies

```js
// GET /users/42/orders?status=paid&page=2
app.get("/users/:userId/orders", (req, res) => {
  req.params;   // { userId: "42" }                  path segments from the route
  req.query;    // { status: "paid", page: "2" }     the query string (ALWAYS strings)
});

// POST /users  with JSON body {"name": "A", "email": "a@b.com"}
app.post("/users", express.json(), (req, res) => {
  req.body;     // { name: "A", email: "a@b.com" }   needs a body-parsing middleware
});
```

| | Where | Typical use |
|---|---|---|
| `params` | the URL path | identifying a resource (`/users/:id`) |
| `query` | after `?` | filtering, sorting, pagination, search |
| `body` | the request payload | data to create or update (POST/PUT/PATCH) |
| `headers` | HTTP headers | auth tokens, content type, tracing ids |

Everything here is **untrusted user input**: validate and convert types (`Number(req.query.page)`, a Zod/Joi schema). `req.body` is `undefined` without `express.json()` / `express.urlencoded()`.

### nd37 | Middleware and the next function

**Middleware** is a function `(req, res, next)` that runs in the **request pipeline**. Each one can:
- read or modify `req`/`res` (attach `req.user`, set headers),
- **end** the request (send a response),
- or call **`next()`** to pass control to the next middleware.

```js
// logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => console.log(req.method, req.url, res.statusCode, Date.now() - start, "ms"));
  next();                                   // MUST call next() or respond, or the request hangs
});

// auth middleware
function requireAuth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });     // ends the chain
  }
}
app.get("/profile", requireAuth, (req, res) => res.json(req.user));
```

- `next()`: go to the next matching middleware or route.
- `next(err)`: skip to the **error-handling** middleware.
- `next("route")`: skip the remaining handlers of the current route.

Types: application-level (`app.use`), router-level (`router.use`), built-in (`express.json`, `express.static`), third-party (`cors`, `helmet`, `morgan`), and error-handling.

### nd38 | Middleware order and route matching

Express runs middleware and routes **in the order they were registered**, top to bottom, for every request that matches.

```js
app.use(helmet());                      // 1. security headers for everything
app.use(cors({ origin: allowed }));     // 2. CORS before the routes
app.use(express.json());                // 3. body parsing BEFORE routes that read req.body
app.use(requestLogger);

app.use("/api/admin", requireAdmin);    // 4. guard everything under /api/admin
app.use("/api/users", usersRouter);     // 5. routes

app.use((req, res) => res.status(404).json({ error: "Not found" })); // 6. 404 after every route
app.use(errorHandler);                  // 7. error handler LAST
```

Common bugs: a body parser registered after the route (`req.body` is undefined); auth middleware after the route it should protect; the 404 handler before the routes.

**`app.use(path?, fn)`**:
- Matches **any HTTP method**.
- Matches the path **as a prefix**: `app.use("/api", fn)` runs for `/api/users` too.
- Used for middleware and mounting routers.

**`app.get(path, fn)`** (and `.post`, `.put`, `.delete`, `.all`):
- Matches **only that method**.
- Matches the **exact path pattern** (with params).
- Used for endpoints.

### nd39 | Routing asynchronous errors to a handler

An **error-handling middleware** has **four parameters** `(err, req, res, next)` and is registered **last**:

```js
app.use((err, req, res, next) => {
  const status = err.status ?? 500;
  logger.error({ err, path: req.path, requestId: req.id });
  res.status(status).json({
    error: status === 500 ? "Internal Server Error" : err.message, // don't leak internals
  });
});
```

Errors reach it when you `throw` in **synchronous** code or call `next(err)`.

**Async errors** are the classic trap: in **Express 4**, a rejected promise in an `async` handler is **not caught**. The request hangs and you get an unhandled rejection.

```js
// Express 4: wrap the handler (or use the express-async-errors package)
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get("/users/:id", asyncHandler(async (req, res) => {
  const user = await db.find(req.params.id);       // a rejection goes to the error handler
  if (!user) throw Object.assign(new Error("User not found"), { status: 404 });
  res.json(user);
}));
```

**Express 5** (stable since 2024) forwards rejected promises from async handlers to the error middleware **automatically**.

Good practice: custom error classes (`NotFoundError`, `ValidationError`) with a status code; a consistent error response format; never send stack traces to clients in production.

### nd42 | Browser origins at the Express boundary

If your frontend (`https://app.example.com`) calls your API on another origin (`https://api.example.com`), the **browser** blocks reading the responses unless the API sends CORS headers.

```js
const cors = require("cors");

app.use(cors({
  origin: ["https://app.example.com", "http://localhost:5173"], // an allowlist, not "*" with credentials
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,          // allow cookies; requires an explicit origin, not *
  maxAge: 600,                // cache the preflight for 10 minutes
}));
```

What it does: answers the **preflight `OPTIONS`** request and adds `Access-Control-Allow-*` headers.

Remember:
- CORS is enforced by **browsers** only. It's **not** a security boundary for your API; anyone can call it with curl. Use auth for that.
- `origin: "*"` + `credentials: true` is invalid, and reflecting any origin with credentials is a security hole.
- Alternatives: serve the frontend and API from the **same origin** (via a reverse proxy, or a dev-server proxy in Vite) and CORS isn't needed.

### nd60 | Testing a Node API without a live provider

Test levels:
- **Unit**: pure functions and services with dependencies mocked.
- **Integration**: routes + DB + services together, often against a real DB in a container (**Testcontainers**).
- **End-to-end / contract**: the deployed service; consumer-driven contracts (Pact).

Tools: **Jest** or **Vitest** (or the built-in `node:test` runner); **Supertest** for HTTP; **nock** / MSW to mock outgoing HTTP.

```js
// app.js exports the app WITHOUT calling listen() -> testable
const request = require("supertest");
const app = require("../src/app");

describe("POST /api/users", () => {
  it("creates a user", async () => {
    const res = await request(app)
      .post("/api/users")
      .send({ name: "A", email: "a@b.com" })
      .expect(201);
    expect(res.body).toMatchObject({ name: "A" });
  });

  it("rejects invalid email", async () => {
    await request(app).post("/api/users").send({ name: "A", email: "x" }).expect(400);
  });
});

// mocking a dependency
jest.mock("../src/services/mailer", () => ({ send: jest.fn().mockResolvedValue(true) }));
```

Good practices: separate `app` from `server` (listen); isolate test data (transactions, fresh containers); test error paths and edge cases; use fake timers for time-based logic; don't hit real third-party services in tests.

#### Follow a request that never reaches the model

Imagine `POST /ask` passes through a request-ID middleware, the JSON parser, an authentication middleware and the handler. The request-ID middleware calls `next()`. The parser reads the body. Authentication sees an expired credential, sends 401 and returns. The model client should have zero calls. If authentication also called `next()` after sending the error, the handler could still do expensive work and try to send a second response.

For a valid user, the handler can validate the question and await the downstream agent service. Once a successful response is returned, choose one status and one body for the browser. When a dependency fails, the error path should finish the response exactly once. Test missing credentials, invalid JSON and an upstream timeout separately so each failure is attributed to the correct layer.

[Express middleware](https://expressjs.com/en/guide/using-middleware.html) · [Express error handling](https://expressjs.com/en/guide/error-handling.html)

## Streams, slow clients and service boundaries

An agent can produce text before it has a complete answer. If a Node adapter reads the entire result into memory and then sends it to React, it has erased the benefit of streaming. Follow one chunk from the upstream service to a slow browser. That path explains buffers, backpressure, cancellation and the difference between an open stream and a durable job.

### nd26 | Bytes, text and Buffer

A **Buffer** is a fixed-size chunk of **raw binary data**, allocated **outside the V8 heap**. JavaScript strings are text (UTF-16); Buffers handle bytes: files, network packets, images, encryption.

```js
const b1 = Buffer.from("hello", "utf8");      // <Buffer 68 65 6c 6c 6f>
b1.toString("base64");                        // "aGVsbG8="
b1.toString("hex");                           // "68656c6c6f"
Buffer.from("aGVsbG8=", "base64").toString(); // "hello"

const b2 = Buffer.alloc(10);                  // zero-filled, safe
const b3 = Buffer.allocUnsafe(10);            // faster, may contain OLD memory: overwrite it before use

b1.length;                                    // byte length (not characters: "é" is 2 bytes)
Buffer.concat([b1, b2]);
b1.subarray(0, 2);                            // a view that SHARES memory (no copy)
Buffer.byteLength("héllo");                   // 6
```

Buffer is a subclass of `Uint8Array`. Uses: file and stream chunks (`fs.readFile` without an encoding returns a Buffer), binary protocols, hashing, base64 encoding. Watch out for character encoding when you split multi-byte text across chunks (use `setEncoding` or `StringDecoder`).

### nd27 | Reading and writing a stream incrementally

A **stream** processes data **piece by piece (in chunks)** as it arrives, instead of loading it all into memory first.

```js
// WITHOUT streams: reads a whole 2GB file into memory
app.get("/video", async (req, res) => {
  const data = await fs.promises.readFile("movie.mp4");  // huge memory, slow first byte
  res.end(data);
});

// WITH streams: constant small memory, the first bytes go out immediately
app.get("/video", (req, res) => {
  fs.createReadStream("movie.mp4").pipe(res);
});
```

Benefits:
- **Memory efficiency**: memory stays constant (e.g. 64KB chunks) regardless of the file size.
- **Time efficiency**: you start processing or sending before everything has arrived.
- **Composability**: chain steps like Unix pipes (`read | gunzip | parse | write`).
- **Backpressure**: a slow consumer automatically slows down the producer.

Streams are everywhere in Node: HTTP requests and responses, files, sockets, `process.stdin/stdout`, zlib, crypto.

### nd29 | Backpressure from a slow consumer

**Backpressure** happens when data is **produced faster than it can be consumed**, e.g. reading a fast SSD and writing to a slow network client. Without control, the unsent data **piles up in memory** until the process crashes.

How Node handles it:
- Each writable has a buffer limit, **`highWaterMark`** (16KB by default, or 16 objects in object mode).
- `writable.write(chunk)` returns **`false`** when the buffer is full, which means "stop writing".
- The writable emits **`"drain"`** when it's ready for more.

```js
// manual handling (what pipe/pipeline do for you)
readable.on("data", (chunk) => {
  const ok = writable.write(chunk);
  if (!ok) {
    readable.pause();                          // stop reading
    writable.once("drain", () => readable.resume());
  }
});
```

**`pipe()` and `pipeline()` handle backpressure automatically.** The classic bug is ignoring `write()`'s return value in a manual loop, so memory grows without limit. The same idea exists in Kafka consumers, reactive streams and TCP flow control.

### nd30 | Connecting streams and propagating errors

`a.pipe(b).pipe(c)` handles backpressure, but **not errors or cleanup**: if `b` fails, `a` keeps reading and nothing is closed, so file descriptors leak, memory leaks, and the request hangs. You'd need an error handler on every stream.

**`stream.pipeline`** wires up backpressure **and** propagates errors **and** destroys every stream on failure or completion:

```js
const { pipeline } = require("node:stream/promises");
const fs = require("node:fs");
const zlib = require("node:zlib");

async function compress(src, dest) {
  await pipeline(
    fs.createReadStream(src),
    zlib.createGzip(),
    fs.createWriteStream(dest)
  );                                           // throws if ANY step fails; everything is cleaned up
}

// in an HTTP handler
app.get("/export", async (req, res, next) => {
  try {
    await pipeline(db.queryStream(sql), toCsv(), res);
  } catch (err) {
    next(err);                                 // client disconnects are also handled
  }
});
```

Always prefer `pipeline` (the promise version from `node:stream/promises`) in production code.

### nd69 | Polling, SSE and WebSockets

| | Direction | How | Good for |
|---|---|---|---|
| **Short polling** | client → server | request every N seconds | simple, infrequent updates (wasteful otherwise) |
| **Long polling** | client → server | the server **holds** the request until there's data or a timeout, then the client re-requests | fallback for real-time when nothing else is available |
| **SSE** (Server-Sent Events) | **server → client only** | one long HTTP response streaming `text/event-stream` | live feeds, notifications, progress, **LLM token streaming** |
| **WebSocket** | **both ways** | an upgraded persistent TCP connection | chat, collaboration, games (frequent client messages) |

```js
// SSE in Express: simple, plain HTTP, with auto-reconnect built into the browser's EventSource
app.get("/events", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const unsubscribe = bus.on("order:update", send);
  req.on("close", unsubscribe);                    // clean up on disconnect
});
// browser: new EventSource("/events").onmessage = (e) => console.log(JSON.parse(e.data));
```

Choose **SSE** when only the server pushes (simpler: works with HTTP/2, proxies and auth cookies, and reconnects automatically). Choose **WebSockets** when the client also sends frequent messages.

### nd72 | Timeouts and safe retries for outbound HTTP

Give each outbound call an explicit deadline that fits the browser request's budget. A connect timeout, an idle read timeout and a total operation timeout measure different things. The adapter should also notice when its client disconnects and release downstream resources where possible.

```js
async function getRunStatus(serviceOrigin, runId) {
  const path = "/runs/" + encodeURIComponent(runId);
  const response = await fetch(new URL(path, serviceOrigin), {
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error("Run service returned " + response.status);
  return response.json();
}
```

The example is a read from a configured service origin. Retrying a transient failure of this lookup may be reasonable if there is time left. Retrying a POST that submits a paid model run has different semantics. A timeout after submission leaves the caller unsure whether the first attempt succeeded. Use an operation ID and a backend that deduplicates requests before automatically resubmitting.

Repeated downstream failures can tie up resources across many callers. A circuit breaker can temporarily stop new attempts, then permit a small probe once the service has had time to recover. Keep the UI's outcome explicit. If you serve a cached status while the run service is unavailable, indicate its age so “running” cannot be mistaken for a live confirmation.

#### Follow a disconnect halfway through an answer

Suppose the provider produces chunks faster than the browser consumes them. Writes may be buffered for a while. If `res.write(chunk)` returns false, wait for the writable side to drain before adding more data, and handle the connection closing while you wait. A compatible stream pipeline can manage this flow and propagate errors. Otherwise every slow tab can cause your process to retain more queued bytes.

If the tab closes, cancel the upstream request and release its resources where the provider supports cancellation. If the upstream has already submitted an external tool action, the client disconnect alone cannot undo it. Record that operation separately from the HTTP connection. If the service promises a result the user can retrieve later, give the run an ID, store its status and let the client reconnect to it. These are useful follow-ups even for a backend engineer whose primary service runs in Spring Boot.

[Node streams](https://nodejs.org/api/stream.html) · [Node HTTP](https://nodejs.org/api/http.html)

#### A one-minute interview answer

“Node runs JavaScript outside the browser. With React and a Spring or FastAPI backend, it might only build the frontend. If it also serves an API, Express routes the request through middleware and into a handler. Waiting for the agent over the network leaves the event loop free for other requests. Heavy synchronous work in the callback delays everybody on that loop. For a streaming reply I’d forward chunks incrementally, respect backpressure and clean up the upstream call on disconnect. If many users arrive together, I’d limit calls to the provider separately. Async I/O lets us overlap waiting, while the provider still has a finite capacity.”
