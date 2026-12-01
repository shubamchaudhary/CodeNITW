## Expose an agent through HTTP

Start with one request, `POST /ask`, and a JSON body containing a question about leave. Think of the route as a Spring controller. Its work starts before the handler executes and continues after the handler returns. The server accepts bytes, FastAPI selects the route, Pydantic constructs the input object, and the response model defines the JSON the client receives.

The example below runs without credentials. Use it as the reference point for the later chapters. Those chapters show fragments of larger applications and identify the pieces a real provider client would add.

### fa36 | Follow one request from JSON to the handler

This example runs locally with a fixed handbook answer. The `answer_question` function is where a real service would call the model and its tools.

```python
from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI()

class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)

class AskResponse(BaseModel):
    answer: str

async def answer_question(question: str) -> str:
    if "leave" in question.lower():
        return "Up to five days carry over."
    return "I couldn't find that in the handbook."

@app.post("/ask", response_model=AskResponse)
async def ask(body: AskRequest):
    answer = await answer_question(body.question)
    return AskResponse(answer=answer)
```

`@app.post` is a decorator. It registers the function below it for HTTP POST, much like `@PostMapping`. FastAPI reads the JSON body into `AskRequest`, similar to `@Valid @RequestBody`. Posting `{"question": "Can I carry leave over?"}` returns `{"answer": "Up to five days carry over."}`. Posting `{}` returns HTTP 422 before the handler runs. `response_model` defines the public output fields and their types. [FastAPI request bodies](https://fastapi.tiangolo.com/tutorial/body/) · [Response models](https://fastapi.tiangolo.com/tutorial/response-model/)

To try it, save the example as `main.py`. In your project's virtual environment, run `python -m pip install "fastapi[standard]"` and then `fastapi dev main.py`. Open `/docs` on the local server to send both requests.

### fa01 | The framework, the server and the validation layer

**FastAPI** is a modern Python web framework for building APIs, built on two libraries:
- **Starlette**: the ASGI web toolkit (routing, requests, responses, middleware, WebSockets).
- **Pydantic**: data validation and serialisation from type hints.

![Uvicorn passes the request through the web framework and validation to the route](/docs-img/fa-01/layers.jpg)

Its central idea: **you write normal Python type hints, and FastAPI uses them to validate requests, convert types, serialise responses and generate OpenAPI docs.**

```python
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

class Item(BaseModel):
    name: str
    price: float

@app.post("/items/{item_id}")
async def create_item(item_id: int, item: Item, notify: bool = False):
    # item_id: from the path, converted to int (a 422 error if it isn't one)
    # item: from the JSON body, validated by Pydantic
    # notify: from the query string (?notify=true)
    return {"id": item_id, **item.model_dump()}
```

Why teams pick it:
- **Async-first** (ASGI): high concurrency for I/O-bound services: one of the fastest Python frameworks.
- **Automatic interactive docs** at `/docs` (Swagger UI) and `/redoc`, from the OpenAPI schema.
- **Less boilerplate and fewer bugs**: validation errors return a clear **422** response automatically.
- **Dependency injection** built in (`Depends`).
- Great editor support (autocomplete from the type hints).
- The default choice for **ML/LLM model serving** and microservices.

Trade-offs: less "batteries included" than Django (no ORM, admin or auth system: you bring SQLAlchemy and so on), and you must understand async to avoid blocking the event loop.

### fa05 | Path parameters, query strings and JSON bodies

FastAPI decides where each parameter comes from **by its declaration**:
- Declared in the **path** string (`{item_id}`) → a **path parameter**.
- A plain type (`int`, `str`, `bool`...) not in the path → a **query parameter**.
- A **Pydantic model** → the JSON **request body**.

```python
from fastapi import FastAPI, Path, Query
from pydantic import BaseModel

app = FastAPI()

class OrderIn(BaseModel):
    product_id: int
    qty: int = 1

@app.get("/users/{user_id}/orders")
async def list_orders(
    user_id: int = Path(gt=0),                      # path param, validated (> 0)
    status: str | None = None,                      # optional query param
    page: int = Query(1, ge=1),                     # query param with a default + validation
    size: int = Query(20, le=100),
    tags: list[str] = Query([]),                    # ?tags=a&tags=b
):
    ...

@app.post("/users/{user_id}/orders", status_code=201)
async def create_order(user_id: int, order: OrderIn):   # order comes from the JSON body
    ...
```

- **Type conversion**: `"42"` in the path becomes `42`; `?flag=true` / `1` / `yes` becomes a `bool`.
- **Invalid input** → an automatic **422 Unprocessable Entity** with details of which field failed and why.
- **Route order matters**: declare `/users/me` **before** `/users/{user_id}`, or "me" is treated as a user id and fails validation.

Other sources: `Header()`, `Cookie()`, `Form()`, `File()` / `UploadFile`, and `Body()` for single values in the body.

### fa09 | Request validation and the 422 response

Every parameter with a type, and every Pydantic model, is **validated and converted before your function runs**. If anything is wrong, your code **never runs**: FastAPI returns **422 Unprocessable Entity** with details.

```python
from pydantic import BaseModel, Field, field_validator, model_validator

class Booking(BaseModel):
    room_id: int
    guests: int = Field(ge=1, le=6)
    check_in: date
    check_out: date
    email: EmailStr

    @field_validator("email")
    @classmethod
    def lower(cls, v: str) -> str:
        return v.lower()

    @model_validator(mode="after")              # validate across fields
    def dates_in_order(self):
        if self.check_out <= self.check_in:
            raise ValueError("check_out must be after check_in")
        return self

@app.post("/bookings")
async def book(b: Booking): ...
```

The error response:
```json
{
  "detail": [
    {"type": "greater_than_equal", "loc": ["body", "guests"], "msg": "Input should be greater than or equal to 1", "input": 0}
  ]
}
```

Customising the format (e.g. to match your company's error contract):

```python
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

@app.exception_handler(RequestValidationError)
async def validation_handler(request, exc):
    return JSONResponse(status_code=400, content={"error": "VALIDATION_FAILED", "fields": exc.errors()})
```

Pydantic **coerces** compatible types by default (`"5"` → `5`). Use `Field(strict=True)` or `ConfigDict(strict=True)` when exact types matter.

### fa06 | A separate public response model

`response_model` (or the return type annotation) tells FastAPI the **shape of the response**. FastAPI then **validates and filters** what you return and documents it in OpenAPI.

```python
from pydantic import BaseModel, EmailStr

class UserIn(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: int
    email: EmailStr               # no password field

@app.post("/users", response_model=UserOut, status_code=201)
async def create_user(user: UserIn):
    db_user = await save(user)    # a DB object WITH hashed_password, etc.
    return db_user                # filtered to id + email: the password is never leaked

# the same with a return annotation (the modern style)
@app.get("/users/{id}")
async def get_user(id: int) -> UserOut:
    ...
```

Why it matters:
- **Security**: prevents accidentally leaking internal fields (password hashes, internal flags) even if you return the whole DB object.
- **Contracts and docs**: clients see the exact response schema in `/docs`.
- **Serialisation**: datetimes, UUIDs, nested models and ORM objects are converted to JSON. Use `model_config = ConfigDict(from_attributes=True)` to read from ORM objects.

Useful options: `response_model_exclude_none=True`, `response_model_exclude={"x"}`; `list[UserOut]` for lists. A common pattern is separate models per purpose: `UserCreate`, `UserUpdate` (all fields optional), `UserOut`.

### fa04 | Choosing FastAPI for a model-serving API

| | FastAPI | Flask | Django (+ DRF) |
|---|---|---|---|
| Style | modern, type-hint driven, API-first | minimal micro-framework | **batteries included**, full-stack |
| Interface | **ASGI, async-first** | WSGI (async views possible, but sync at heart) | WSGI and ASGI (async support is growing) |
| Validation | **built in** (Pydantic) | add-ons (marshmallow, etc.) | DRF serializers, forms |
| API docs | **automatic** OpenAPI / Swagger | add-ons | add-ons (drf-spectacular) |
| ORM / admin / auth | bring your own (SQLAlchemy, SQLModel) | bring your own | **built in**: ORM, migrations, admin, auth |
| Dependency injection | **built in** | none (globals / `g`) | none (middleware, class-based views) |
| Performance | **high** for I/O-bound APIs | moderate | moderate |
| Best for | microservices, ML/LLM serving, high-concurrency APIs | small apps, simple services | large monoliths, CMS/admin-heavy products, fast CRUD |

Interview framing: "FastAPI when the product is an **API** and concurrency or async I/O matters (AI services, gateways, microservices). Django when I need the full stack quickly (ORM, admin, auth, migrations) and a big ecosystem. Flask for small, simple services."

#### Read a failing request in order

Imagine a client sends `{"prompt": "carryover"}`. The JSON parses, but the required field is named `question`. The framework returns 422 and the model client sees zero calls. Now send a valid question that the handbook cannot answer. The sample handler runs and returns 200 with its “couldn't find” answer. Those are two different events for the UI and for your metrics.

A response schema can filter fields such as internal retrieval scores out of a successful response. It does not grant access to the underlying document. The search service still has to look up only passages the caller may read. If the handler returns a value that violates its declared response contract, investigate a server bug. Treating it as invalid user input would send the caller looking for a mistake they cannot fix.

[FastAPI request bodies](https://fastapi.tiangolo.com/tutorial/body/) · [Response models](https://fastapi.tiangolo.com/tutorial/response-model/)

## Dependencies and the request boundary

The route needs a current user, an allowed handbook collection and a model client. If the handler constructs all three, every test needs the real infrastructure. FastAPI lets another function supply each dependency. The comparison to Spring injection is useful, with one important detail: a dependency function may run for a particular request and may depend on other request data.

Follow the order in which a request acquires a user and resources, calls the service, and releases anything that belongs only to that request.

### fa12 | Injecting a request dependency

A **dependency** is a function (or class) that FastAPI **calls for you** before the route runs, injecting its return value. Dependencies can declare their own parameters (query, headers, other dependencies), so they form a **tree** that FastAPI resolves.

```python
from typing import Annotated
from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI()

def pagination(page: int = 1, size: int = 20) -> dict:     # reads query params itself
    return {"offset": (page - 1) * size, "limit": min(size, 100)}

async def current_user(authorization: Annotated[str | None, Header()] = None) -> User:
    if not authorization:
        raise HTTPException(401, "Not authenticated")
    return await verify_token(authorization.removeprefix("Bearer "))

def require_admin(user: Annotated[User, Depends(current_user)]) -> User:   # a dependency of a dependency
    if not user.is_admin:
        raise HTTPException(403, "Admins only")
    return user

CurrentUser = Annotated[User, Depends(current_user)]       # a reusable alias

@app.get("/orders")
async def list_orders(user: CurrentUser, page: Annotated[dict, Depends(pagination)]):
    return await repo.orders_for(user.id, **page)

@app.delete("/users/{id}", dependencies=[Depends(require_admin)])   # run it, don't need its value
async def delete_user(id: int): ...
```

Why it's useful:
- **Reuse** cross-cutting logic: auth, DB sessions, pagination, settings, rate limiting.
- **Testability**: swap any dependency in tests with `app.dependency_overrides`.
- **Declarative and documented**: a dependency's parameters appear in the OpenAPI docs.

Compared with Spring: no container or classpath scanning. Dependencies are plain functions resolved **per request** by type hints. Router- or app-level dependencies (`APIRouter(dependencies=[...])`) apply to every route in that group.

### fa13 | Opening and closing a request resource

A request can borrow a resource that should be released even if the handler raises. A dependency with `yield` supplies that resource and resumes later to clean it up. A database session is a common example. The connection pool belongs to the application and a session belongs to a particular unit of work.

```python
async def get_db():
    async with SessionLocal() as session:
        yield session

@app.post("/runs", status_code=201)
async def create_run(body: RunInput, db: Annotated[AsyncSession, Depends(get_db)]):
    async with db.begin():
        run = Run(question=body.question)
        db.add(run)
        await db.flush()
        run_id = run.id
    return {"id": run_id}
```

This fragment assumes an application-specific session factory and run model. The transaction block exits before the handler returns 201. If the commit fails, the server can still send an error. Putting a required commit into cleanup for a request-scoped dependency can leave the server trying to report failure after the success response has already started.

In an agent, fetch the passages, finish the database work, and then wait for the remote model. Holding a transaction or checked-out connection throughout token generation can exhaust a small pool under modest traffic.

### fa19 | Grouping related routes

`APIRouter` groups related routes into modules that you **include** in the main app with a prefix, tags and shared dependencies.

```python
# app/orders/router.py
from fastapi import APIRouter, Depends
router = APIRouter(prefix="/orders", tags=["orders"], dependencies=[Depends(current_user)])

@router.get("/")
async def list_orders(service: OrderServiceDep): return await service.list()

@router.post("/", status_code=201)
async def create_order(data: OrderCreate, service: OrderServiceDep): return await service.create(data)

# app/main.py
from app.orders.router import router as orders_router
app = FastAPI(lifespan=lifespan)
app.include_router(orders_router, prefix="/api/v1")
```

A common **domain-based** layout (from fastapi-best-practices):

```
app/
  main.py              # create the app, include routers, middleware, lifespan
  config.py            # Settings (pydantic-settings)
  database.py          # engine, session dependency
  auth/
    router.py  schemas.py  service.py  dependencies.py  models.py  exceptions.py
  orders/
    router.py  schemas.py  service.py  repository.py  models.py
tests/
alembic/               # migrations
```

Layering, like Spring's controller → service → repository:
- **router**: HTTP only (parameters, status codes, response models).
- **service**: business logic, with no FastAPI imports, so it's testable on its own.
- **repository**: DB queries.
- **schemas**: Pydantic models (request and response); **models**: ORM tables.

Keeping Pydantic schemas separate from ORM models prevents leaking DB fields and lets the API and the database evolve independently.

### fa21 | Middleware around the request

**Middleware** wraps **every request and response**: it runs code before the request reaches the routes and after the response is produced. Use it for cross-cutting concerns: logging, timing, request ids, CORS, compression, security headers.

```python
import time, uuid, logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

app = FastAPI()

@app.middleware("http")
async def request_context(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
    start = time.perf_counter()
    response = await call_next(request)            # pass on to the next middleware / route
    response.headers["X-Request-Id"] = request_id
    logging.info("%s %s %s %.1fms", request.method, request.url.path,
                 response.status_code, (time.perf_counter() - start) * 1000)
    return response

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://app.example.com"],     # an explicit list, not "*" with credentials
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

Middleware vs dependencies:
- **Middleware**: applies to *every* request (including 404s and static files), works on the raw Request and Response, and **has no access to route parameters or Pydantic models**.
- **Dependencies**: per route or router, typed and injectable, and can return values to the route (the current user, a DB session). Authentication usually belongs here.

Order: middleware added **later wraps the earlier ones** (the last added runs first on the request). For heavy middleware, pure ASGI middleware is faster than `@app.middleware("http")` (BaseHTTPMiddleware), which has overhead and quirks with streaming responses.

### fa23 | Verifying identity before a tool can read data

In a typical backend deployment an identity provider issues a token. A FastAPI dependency extracts it from the Authorization header and calls the service's verifier. That verifier checks the signature with trusted keys, expected issuer and audience, required claims and expiry. Anyone who can read a token can decode its payload. Only a verified payload is suitable as the source of a user ID.

A missing or invalid credential usually produces 401. A verified user who lacks permission for this collection can receive 403. An application may use 404 when its contract hides the existence of private resources. Decide that policy consistently across the read and write paths.

For handbook search, pass the authenticated user's allowed collection IDs to the retriever. Use the same constraint when fetching a source passage by ID from a citation. It is easy to filter the search endpoint correctly and accidentally leave the citation endpoint wider open. Test both with two users who have different access. The provider API key is a service credential. Possessing it establishes nothing about which employee is making the request.

### fa15 | Replacing a model client in a test

A test should be able to supply a fake model and observe what reached it. In the first chapter's `main.py`, keep the request model, response model and local `answer_question` function. Replace its route definition with the following version. The dependency returns a callable, so the handler can await either the local function or an async provider adapter.

```python
from typing import Annotated
from collections.abc import Awaitable, Callable
from fastapi import Depends, HTTPException

Answerer = Callable[[str], Awaitable[str]]

def get_answerer():
    return answer_question

@app.post("/ask", response_model=AskResponse)
async def ask(body: AskRequest, answer: Annotated[Answerer, Depends(get_answerer)]):
    try:
        text = await answer(body.question)
    except TimeoutError as exc:
        raise HTTPException(504, "Model timed out") from exc
    return AskResponse(answer=text)
```

At the adapter boundary, translate the SDK's specific timeout exception to the failure type this route expects. In a test, `app.dependency_overrides[get_answerer]` can supply an answerer that records calls, returns known text or raises immediately. The override key is the dependency function object. Replacing a different name that merely points to a similar client will leave the real dependency in use. The last chapter exercises this route.

#### Follow identity into the search tool

A request arrives with a bearer token and a question. Authentication establishes who the caller is. Authorization establishes which handbook collections they can search. A dependency can return a verified user object. The route passes the user's allowed collection IDs into retrieval. The prompt may contain a department name, but that text cannot enlarge the collection list.

Middleware is a good place to assign a request ID before route selection. The dependency is a good place to reject an unauthorized caller before billing a model call. The service is the place to decide what an empty authorized result means. In a test, override the dependency with a fixed user and check which collection IDs reach the fake retriever. That tests the boundary even when the final answer happens to contain the same words.

[FastAPI dependencies](https://fastapi.tiangolo.com/tutorial/dependencies/) · [Testing dependency overrides](https://fastapi.tiangolo.com/advanced/testing-dependencies/)

## Async routes, client lifetime and failures

Two requests reach the same server worker. One waits for a remote model. The other only reads a small cached result. With an asynchronous provider client, the worker can serve the cached result during the first request's wait. With a blocking call inside an async route, both users experience the delay. Being able to trace that difference is more valuable in an AI backend interview than remembering a worker-count formula.

### fa16 | Async handlers and synchronous handlers

FastAPI supports both and treats them differently:

- **`async def` route**: runs **directly on the event loop**. While it's `await`ing (DB, HTTP), the loop serves other requests. Use it when **everything inside is async** (`await asyncpg...`, `await httpx...`).
- **`def` route** (normal function): FastAPI runs it in a **thread pool** (via AnyIO; capacity is limited by AnyIO's thread limiter), so blocking calls inside **don't block the event loop**. Use it when you call **blocking libraries** (`requests`, a sync DB driver, `time.sleep`, file I/O).

```python
import time, asyncio, requests, httpx

@app.get("/good-async")
async def good_async():
    async with httpx.AsyncClient() as client:
        r = await client.get("https://api.example.com")    # non-blocking
    return r.json()

@app.get("/good-sync")
def good_sync():
    r = requests.get("https://api.example.com")           # blocking, but in a worker thread: fine
    return r.json()

@app.get("/BAD")
async def bad():
    time.sleep(5)                                          # blocks the ENTIRE event loop
    requests.get("https://api.example.com")                # also blocking: every request freezes
    return {}
```

The same rule applies to **dependencies**: sync dependencies run in the thread pool, async ones on the loop.

Interview summary: **"If you can await everything, use `async def`. If you must call blocking code, use plain `def` (or `run_in_threadpool`). Never call blocking code inside `async def`."** Move sustained pure-Python CPU work to a process pool or a separate worker so the API can keep serving other requests.

### fa17 | Finding a blocking operation inside a route

The event loop runs on **one thread**. A blocking call inside `async def` (`time.sleep`, `requests`, a sync DB driver, heavy CPU work, a big `json.loads`) **stops the loop**: **every other request on that worker waits**, including health checks. Latency spikes across the board, and throughput collapses to one request at a time.

```python
@app.get("/report")
async def report():
    data = pandas.read_csv("big.csv")      # blocks the loop for seconds
    return summarize(data)
```

Fixes:

```python
from fastapi.concurrency import run_in_threadpool
import asyncio

# 1. Make the route sync (FastAPI runs it in the thread pool)
@app.get("/report")
def report():
    return summarize(pandas.read_csv("big.csv"))

# 2. Offload just the blocking part from an async route
@app.get("/report2")
async def report2():
    data = await run_in_threadpool(pandas.read_csv, "big.csv")   # or asyncio.to_thread(...)
    return summarize(data)

# 3. CPU-heavy work: a process pool (escapes the GIL) or a background job queue
@app.post("/thumbnail")
async def thumbnail(file: UploadFile):
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(process_pool, make_thumbnail, await file.read())

# 4. Use async libraries: httpx.AsyncClient, asyncpg / SQLAlchemy async, redis.asyncio, aiofiles
```

Detecting it: run with asyncio **debug mode** (`PYTHONASYNCIODEBUG=1` warns about slow callbacks, >100ms); watch for latency rising across **all** endpoints at once; profile with py-spy.

### fa20 | Application lifespan and worker-local resources

The **lifespan** handler runs code **once when the app starts** (before it serves requests) and **once when it shuts down**. It replaces the older `@app.on_event("startup")` / `("shutdown")` hooks.

```python
from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- startup ---
    app.state.db_engine = create_async_engine(settings.database_url)
    app.state.redis = redis.asyncio.from_url(settings.redis_url)
    app.state.http = httpx.AsyncClient(timeout=5)
    app.state.model = load_ml_model("model.onnx")      # load heavy resources once
    yield                                               # the app serves requests here
    # --- shutdown (on SIGTERM / Ctrl+C) ---
    await app.state.http.aclose()
    await app.state.redis.aclose()
    await app.state.db_engine.dispose()                 # close pooled connections

app = FastAPI(lifespan=lifespan)
```

Put here: **connection pools** (DB, Redis), shared **HTTP clients**, loading **ML models or embeddings**, warming caches, starting Kafka producers and consumers, and their cleanup.

Don't put here: per-request resources (those go in yield dependencies), or long blocking work that makes start-up slow enough to fail container health checks.

On shutdown, Uvicorn stops accepting new connections, waits for in-flight requests (up to a timeout), then runs the code after `yield`: a **graceful shutdown**.

### fa18 | Reusing HTTP connections for model and tool calls

An HTTP client owns a connection pool. Constructing a new client in each hot-path call discards opportunities to reuse existing connections. A lifespan handler can create one client per application process and close it at shutdown.

```python
from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI, Request

@asynccontextmanager
async def lifespan(app: FastAPI):
    async with httpx.AsyncClient(timeout=httpx.Timeout(5, connect=2)) as client:
        app.state.http = client
        yield

app = FastAPI(lifespan=lifespan)

def get_http(request: Request) -> httpx.AsyncClient:
    return request.app.state.http
```

A route or service can borrow this client, await a request, check its status and then parse the body. A connection timeout limits the connection phase. A read timeout limits how long a read can wait for data. A stream can continue longer than either setting while data keeps arriving. Add a separate overall deadline if the product promises an answer within a fixed time.

With four server workers the lifespan runs four times. Count all four pools when reasoning about upstream connections. Keep request-specific authorization in the individual outbound call. Mutating default client headers for one user's request can affect another request sharing the client.

### fa22 | Translating service failures into HTTP errors

```python
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

# 1. HTTPException: for expected client errors
@app.get("/orders/{id}")
async def get_order(id: int, db: DB):
    order = await db.get(Order, id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return order

# 2. Domain exceptions + handlers: keep HTTP details out of the service layer
class AppError(Exception):
    status_code = 400
    code = "APP_ERROR"
    def __init__(self, message: str): self.message = message

class InsufficientStock(AppError):
    status_code = 409
    code = "INSUFFICIENT_STOCK"

@app.exception_handler(AppError)
async def app_error_handler(request: Request, exc: AppError):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.code, "message": exc.message})

# 3. A catch-all for unexpected errors: log everything, reveal nothing
@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    logger.exception("unhandled error", extra={"path": request.url.path})
    return JSONResponse(status_code=500, content={"error": "INTERNAL_ERROR"})
```

The service layer raises `InsufficientStock("only 2 left")`; the handler turns it into a **consistent JSON error contract**. Services stay framework-agnostic and testable.

Also: `RequestValidationError` (422) can be customised the same way; never return stack traces or SQL errors to clients; include the request id in error responses so support can find the logs. This is the equivalent of Spring's `@ControllerAdvice`.

### fa34 | Observing the time spent in each stage

**Performance**
1. **Async all the way** for I/O routes (asyncpg / SQLAlchemy async, httpx, redis.asyncio); `def` routes or thread offloading for blocking libraries; **never** block the loop.
2. **Reuse connections**: one DB engine and pool, one shared HTTP client, created in the lifespan.
3. **Concurrent I/O** with `asyncio.gather` for independent calls.
4. **Database first**: indexes, no N+1, pagination, select only the columns you need. Most "slow API" problems are queries.
5. **Cache** hot reads in Redis; HTTP caching / CDN for public data.
6. **Offload** slow or CPU work to queues (Celery/ARQ) or process pools; stream large responses.
7. Faster serialisation for big payloads (ORJSONResponse, return-type models validated by pydantic-core); keep middleware lightweight.
8. Enough **workers or replicas** for the CPU cores; load-test (Locust, k6) before launch.

**Observability**
- **Structured logs** (JSON) with a request id / trace id on every line.
- **Metrics**: request rate, error rate, p95/p99 latency per route, DB pool usage, event-loop lag.
- **Distributed tracing** with OpenTelemetry (auto-instrument FastAPI, SQLAlchemy, httpx) to see which downstream call is slow.
- **Error tracking** (Sentry) with request context.
- Profiling: **py-spy** (sampling, attaches to a live process with no code changes) to find CPU hot spots and blocking calls.

Golden signals to alert on: latency, traffic, errors, saturation (CPU, memory, connection pools).

#### Diagnose a slow chat response

Suppose the route takes eight seconds. The request log shows 40 ms of validation and retrieval and seven seconds until the first model chunk. Moving validation into a thread is unlikely to help. Check time spent waiting for a connection, waiting for provider capacity and waiting for model generation separately. A trace ID lets you join the measurements without logging the user's question.

Reuse an HTTP client for connections, but keep conversation state local to the request or its authorized store. One application worker can share a connection pool across many users without sharing a messages list. Give each request a deadline. A timeout at the provider boundary can become 504 while the HTTP reply has yet to start. Once bytes have reached the browser, handle a stream failure as part of the stream protocol.

[FastAPI concurrency](https://fastapi.tiangolo.com/async/) · [Application lifespan](https://fastapi.tiangolo.com/advanced/events/)

## Streaming, background jobs and end-to-end tests

A chat reply, a document ingestion job and a failed tool call have different lifetimes. Chat can produce text while the connection is open. Indexing a large upload may continue after the user closes the tab. A failing lookup should give the caller a defined outcome. Choose a response contract for each case before choosing a FastAPI class.

### fa28 | Streaming model events to the browser

`StreamingResponse` sends the body **incrementally** from a (preferably async) generator, so the client gets data as it's produced, with constant memory.

```python
from fastapi.responses import StreamingResponse
import json, asyncio

# 1. streaming a large export without loading it all
@app.get("/export.csv")
async def export(db: DB):
    async def rows():
        yield "id,total\n"
        async for order in stream_orders(db):          # DB server-side cursor / batches
            yield f"{order.id},{order.total}\n"
    return StreamingResponse(rows(), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=export.csv"})

# 2. Server-Sent Events: LLM token streaming to the browser
@app.post("/chat")
async def chat(req: ChatRequest, request: Request):
    async def events():
        async for token in llm.stream(req.messages):     # e.g. an OpenAI/Anthropic SDK stream
            if await request.is_disconnected():          # stop paying for tokens nobody reads
                break
            yield f"data: {json.dumps({'token': token})}\n\n"
        yield "data: [DONE]\n\n"
    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
```

Points to know:
- Use **async generators** and async I/O inside them; a sync generator runs in the thread pool.
- SSE format: lines of `data: ...` followed by a blank line; the browser's `EventSource` reconnects automatically. It's one-way (server → client) over plain HTTP.
- Disable proxy buffering (nginx `X-Accel-Buffering: no`), or tokens arrive in bursts.
- Check for client disconnects to free resources.
- GZip middleware can buffer streams: exclude streaming routes.
- Middleware based on `BaseHTTPMiddleware` has historically had issues with streaming; prefer pure ASGI middleware.

### fa27 | Background tasks and durable jobs

`BackgroundTasks` registers work for the current application process to do after sending its response. A small noncritical task, such as updating a best-effort metric, can fit this model. Once the HTTP success has gone out, a later failure in that task cannot change the status the browser received.

A large document upload has different requirements. The user may close the tab, the app may restart mid-index, and a second worker may retry the job. Persist the file reference and a job record, deliver its ID to a durable queue, and return 202 after the service has durably accepted responsibility. If saving the record and publishing the job are separate operations, use a transactional outbox or equivalent recovery path so committed jobs cannot get stranded.

Store progress by job ID and make repeated deliveries safe. For example, write embeddings under a document version and chunk index so processing the same chunk twice does not create two searchable copies. The browser can poll a status endpoint after a refresh. This gives “accepted”, “running”, “failed” and “complete” distinct meanings.

### fa30 | Limiting repeated work and paging results

Three controls solve different problems. A rate limit bounds how often the caller can start work during a time window. A cache reuses a result when the request and its data scope match. Pagination bounds the amount of data returned at once. All three can appear on a run-history API.

For `GET /runs`, authorize the user first. Limit the page size to a positive number with an upper bound and sort by a stable order, such as descending creation time and run ID. Encode the last item's ordering fields as the next cursor. Each page must reapply the user's access filter. A cursor supplies a position, not permission.

For public handbook text, a cache key can include the document version. For a private run result, scope the lookup to the authenticated user and current permissions. For `POST /ask`, enforce a start-rate limit before the expensive provider call. A caller over its quota may receive 429 with a meaningful retry interval. None of these controls replaces a deadline on a slow upstream request.

### fa35 | User budgets and shared provider quotas

Suppose a user has 1,000 tokens left and two requests arrive together. Both read the same balance and each starts a run estimated at 800 tokens. Recording usage only at the end allows both through. For a hard budget, reserve an upper bound atomically before the provider call, cap the requested output accordingly, then reconcile the reservation with observed usage. Decide how expired reservations and interrupted streams are reconciled.

Provider limits may be expressed as requests per minute, tokens per minute, or simultaneous calls. A semaphore only limits work in flight. One semaphore per worker cannot on its own enforce a shared account-wide limit. If several services share a provider key, coordinate the time-based quota at their common gateway or in a shared store.

Distinguish a provider's temporary 429 from malformed input. Honor the supplied retry interval when one exists and the caller's deadline permits another attempt. Automatic retries at both the SDK layer and the API layer can multiply what appears to the user as one request.

### fa31 | Exercising the service with TestClient

Save these tests next to the dependency-injected version of `main.py`. The fake records the question and immediately raises. The first call must reach the fake; the second must fail validation before it gets there.

```python
from fastapi.testclient import TestClient
from main import app, get_answerer

def test_timeout_and_invalid_question():
    calls = []

    async def slow_model(question):
        calls.append(question)
        raise TimeoutError()

    app.dependency_overrides[get_answerer] = lambda: slow_model
    try:
        with TestClient(app) as client:
            assert client.post("/ask", json={"question": "Leave?"}).status_code == 504
            assert client.post("/ask", json={}).status_code == 422
        assert calls == ["Leave?"]
    finally:
        app.dependency_overrides.pop(get_answerer, None)

def test_local_answer():
    with TestClient(app) as client:
        response = client.post("/ask", json={"question": "Can I carry over leave?"})
    assert response.status_code == 200
    assert response.json() == {"answer": "Up to five days carry over."}
```

Run with `python -m pytest` in an environment with FastAPI, its test client dependencies and pytest installed. Using the client as a context manager also exercises startup and shutdown. These checks distinguish four failures that look similar on screen: validation bypassed the handler, the adapter timed out, the response contract changed, or an override leaked into the next test.

#### Explain three requests to the same service

For a short synchronous-style interaction, `POST /ask` returns a validated answer as JSON. For a streaming chat, the browser reads complete events as they arrive and distinguishes a final event from an interrupted connection. Native browser `EventSource` initiates a GET. A JSON POST that streams its answer can instead use `fetch` and consume the response body, or a POST can create a run and return an ID for a separate GET stream.

For a large ingestion task, store a job and return 202 with an ID. A worker claims it and records success or failure. The browser can poll its status after a refresh. Using only an in-process background task would lose unfinished work on a restart.

Test these contracts independently. Send an invalid question and assert zero provider calls. Inject a provider timeout before response headers and assert the chosen error status. For a successful stream, check event order and the terminal event; for an interrupted one, check cleanup. In an interview, those concrete observations show what “we test the agent API” actually means.

[FastAPI streaming responses](https://fastapi.tiangolo.com/advanced/custom-response/#streamingresponse) · [Background tasks](https://fastapi.tiangolo.com/tutorial/background-tasks/)

#### A one-minute interview answer

“For an agent endpoint I’d expose a POST with a validated question and a small response model, much like a Spring controller with request and response DTOs. A dependency supplies the user and model client. The service retrieves only authorized documents and awaits the provider with a deadline. If the UI wants partial text, the endpoint can stream events and close the upstream stream when the client leaves. For a durable ingestion task I’d return a job ID instead. I can test invalid input, a successful answer and an upstream timeout using a fake provider. That lets me prove which calls happened and what the browser actually receives.”
