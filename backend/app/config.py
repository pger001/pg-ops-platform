from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+asyncpg://ops_admin:changeme@localhost:5440/pg_ops_meta"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str = "change_this_to_a_random_256bit_secret"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    log_level: str = "INFO"
    celery_enabled: bool = False  # set True when Redis/Celery are running


@lru_cache
def get_settings() -> Settings:
    return Settings()
