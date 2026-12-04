# RentLedger BD — Frontend (Part C5)

Static ES6 frontend built to match the `/api/v1` and `/mcp` contract in `rentledger_bd_blueprint.md`.

## Preview Without Backend
Serve the folder locally with Python (do not open via `file://` because ES modules require HTTP):

```bash
python -m http.server 5500 --directory frontend
```

Open `http://127.0.0.1:5500` and click **Preview Sample Data** in the top bar to test every screen before your backend is ready.

## Mount Inside Your FastAPI App
In your FastAPI entrypoint (after registering `/api/v1/*` and `/mcp` routes):

```python
from fastapi.staticfiles import StaticFiles

app.mount("/", StaticFiles(directory="frontend", html=True), name="frontend")
```

This keeps Swagger UI accessible at `/docs` and serves the UI at `/` from a single Render deployment.
