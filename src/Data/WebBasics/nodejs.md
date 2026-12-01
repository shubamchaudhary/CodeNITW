## Know where Node fits

JavaScript is the language. React builds the interface. Node.js is a runtime that executes JavaScript outside the browser. On a project with a React UI and a Spring Boot or FastAPI backend, Node may only run the development server and build the frontend assets. npm installs the packages listed in `package.json` and runs the project's build script. The browser loads the built files and can call the backend directly.

### nd35 | Trace an HTTP request in a Node service

If Node also serves the API, Express can route `POST /ask` to a function. `app.use(express.json())` installs middleware that parses a JSON body before the route runs. The handler reads `req.body.question`, checks that it is a usable string, calls the service and sends `res.json({ answer })`. Middleware can also check authentication and either end the request or call `next()` to continue. This order is similar to a Spring filter followed by a controller. Keep a model provider's API key on the server. [Express middleware](https://expressjs.com/en/guide/using-middleware.html)

### nd14 | Explain how one server handles other requests while it waits

Each Node event loop runs one JavaScript callback at a time. If one handler awaits a network call to the handbook service, the loop can run other handlers until the response is ready. A long synchronous calculation occupies that thread and delays everyone. Marking the function `async` still leaves the calculation on the same thread.

**Explain it aloud.** “Node works well when requests spend most of their time waiting on I/O. If a handler had to do a large CPU calculation, I'd give that work to a worker thread or a separate service.” [Node.js on the event loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)
