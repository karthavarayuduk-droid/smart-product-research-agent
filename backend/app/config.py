"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from pathlib import Path
from typing import List

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent

# Load root .env first, then backend/.env (overrides if present)
load_dotenv(ROOT_DIR / ".env")
load_dotenv(BASE_DIR / ".env", override=True)


class Settings:
    app_name: str = "Smart Product Research and Comparison Agent"
    app_version: str = "1.0.0"
    app_env: str = os.getenv("APP_ENV", "development")
    port: int = int(os.getenv("PORT", "8000"))

    # CORS (exact origins only; never wildcard with credentials)
    _default_cors_origins: List[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "https://smart-product-research-agent-4k0xqlj1t-karthavarayuduk-1209.vercel.app",
    ]
    cors_origins_raw: str = os.getenv("CORS_ORIGINS", "")

    @staticmethod
    def _parse_cors_origins(raw: str) -> List[str]:
        origins: List[str] = []
        for item in (raw or "").split(","):
            cleaned = item.strip().strip('"').strip("'").strip().rstrip("/")
            if not cleaned or cleaned == "*":
                continue
            if cleaned not in origins:
                origins.append(cleaned)
        return origins

    @property
    def cors_origins(self) -> List[str]:
        configured = self._parse_cors_origins(self.cors_origins_raw)
        origins: List[str] = []
        for origin in [*configured, *self._default_cors_origins]:
            if origin and origin != "*" and origin not in origins:
                origins.append(origin)
        return origins

    # Groq Cloud API
    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    groq_model: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()

    @property
    def has_groq(self) -> bool:
        return bool(self.groq_api_key) and self.groq_api_key != "your_groq_api_key_here"

    # Hugging Face Sentence Transformers
    embedding_model: str = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2").strip()
    enable_hf_embeddings: bool = os.getenv("ENABLE_HF_EMBEDDINGS", "true").lower() in (
        "1",
        "true",
        "yes",
    )

    # FAISS
    faiss_index_path: str = os.getenv(
        "FAISS_INDEX_PATH", str(BASE_DIR / "data" / "faiss_index.bin")
    )

    # MongoDB
    mongodb_uri: str = os.getenv("MONGODB_URI", "mongodb://localhost:27017").strip()
    mongodb_db_name: str = os.getenv("MONGODB_DB_NAME", "smart_product_research").strip()

    # Langfuse
    langfuse_public_key: str = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    langfuse_secret_key: str = os.getenv("LANGFUSE_SECRET_KEY", "").strip()
    langfuse_host: str = os.getenv("LANGFUSE_HOST", "https://cloud.langfuse.com").strip()

    @property
    def has_langfuse(self) -> bool:
        return bool(self.langfuse_public_key and self.langfuse_secret_key)

    # Prometheus
    enable_prometheus: bool = os.getenv("ENABLE_PROMETHEUS", "true").lower() in (
        "1",
        "true",
        "yes",
    )
    prometheus_metrics_token: str = os.getenv("PROMETHEUS_METRICS_TOKEN", "").strip()

    # Authentication & JWT (never hardcoded; must be provided via environment)
    jwt_secret_key: str = os.getenv("JWT_SECRET_KEY", "").strip()
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "HS256").strip()
    jwt_access_token_expire_minutes: int = int(
        os.getenv("JWT_ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    )
    cookie_name: str = os.getenv("COOKIE_NAME", "spra_access_token").strip()
    cookie_secure: bool = os.getenv("COOKIE_SECURE", "").lower() in (
        "1",
        "true",
        "yes",
    ) if os.getenv("COOKIE_SECURE") is not None else (
        os.getenv("APP_ENV", "development").lower() == "production"
    )
    cookie_samesite: str = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()

    @property
    def has_jwt_secret(self) -> bool:
        return bool(self.jwt_secret_key) and self.jwt_secret_key != "replace_with_a_long_random_secret_key"

    # Sample data path
    sample_data_path: Path = Path(__file__).resolve().parent / "data" / "sample_products.json"


settings = Settings()
