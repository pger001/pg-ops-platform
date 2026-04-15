import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from dotenv import load_dotenv
load_dotenv()  # ensure PG_CRED_* vars land in os.environ for pool.py

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import close_db, init_db

settings = get_settings()

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting up PG Ops Platform...")
    await init_db()
    yield
    logger.info("Shutting down PG Ops Platform...")
    await close_db()


app = FastAPI(
    title="PG Ops Platform",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
from app.api import audit, backup, batch, instance, monitor, permission  # noqa: E402

app.include_router(instance.router, prefix="/api/v1")
app.include_router(permission.router, prefix="/api/v1")
app.include_router(batch.router, prefix="/api/v1")
app.include_router(monitor.router, prefix="/api/v1")
app.include_router(audit.router, prefix="/api/v1")
app.include_router(backup.router, prefix="/api/v1")


@app.get("/health", tags=["health"])
async def health():
    return {"status": "ok", "timestamp": datetime.now(timezone.utc).isoformat()}
