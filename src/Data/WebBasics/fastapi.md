## Expose an agent through HTTP

A Spring controller gives a service an HTTP address. A FastAPI route does the same for a Python function. For the handbook assistant, the browser posts a question to `/ask` and receives an answer as JSON.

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

### fa16 | Choose what happens while the model is busy

With an async model SDK, use `async def` and `await` its network call. While the provider is thinking, the server can handle another request. A blocking SDK called directly inside that route would stall its event loop. If the whole handler uses a synchronous SDK, a regular `def` route lets FastAPI run the handler in a thread pool. [FastAPI async routes](https://fastapi.tiangolo.com/async/)

Give the provider call a timeout. If it expires before a response starts, catch the timeout and raise `HTTPException(status_code=504, detail="Model timed out")`. For chat where users want to see the first words quickly, pass an async generator of text chunks to `StreamingResponse`. Streaming changes when the user sees the answer. The model may take just as long to finish. [Handling errors](https://fastapi.tiangolo.com/tutorial/handling-errors/) · [Streaming responses](https://fastapi.tiangolo.com/advanced/custom-response/#streamingresponse)

### fa15 | Test the API without paying for a model call

`TestClient(app)` can POST JSON to the example in-process. Check the status code **and** the returned `answer` for a leave question. Then send an empty body and check for 422. Both tests run with the local function above.

In a real service, `Depends(get_client)` tells FastAPI to supply the handler's model client, much like injecting a service into a Spring controller. A test can override `get_client` with a fake that always answers “five days”, or one that times out. That lets you test the HTTP behavior without an API key. [FastAPI dependency overrides](https://fastapi.tiangolo.com/advanced/testing-dependencies/)

**Explain it aloud.** “FastAPI validates the request. My Python service owns the model and tool calls. The route sends back the answer, and I can test its success and failure paths with a fake client.”
