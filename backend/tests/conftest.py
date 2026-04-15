"""
Test configuration: patch the async engine to use NullPool so that
no connections are kept alive between tests (avoids event-loop-closed errors).
"""
import pytest
from sqlalchemy.pool import NullPool
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.config import get_settings


@pytest.fixture(scope="session", autouse=True)
def patch_engine():
    """Replace the shared engine with a NullPool engine for the test session."""
    import app.database as db_module

    settings = get_settings()
    test_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    test_session_factory = async_sessionmaker(
        bind=test_engine, class_=AsyncSession, expire_on_commit=False
    )

    original_engine = db_module.async_engine
    original_session = db_module.AsyncSessionLocal

    db_module.async_engine = test_engine
    db_module.AsyncSessionLocal = test_session_factory

    yield

    db_module.async_engine = original_engine
    db_module.AsyncSessionLocal = original_session
