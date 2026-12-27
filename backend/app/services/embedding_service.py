"""Hugging Face Sentence Transformers embedding service with deterministic local fallback."""

from __future__ import annotations

import hashlib
import importlib.util
import logging
import math
import re
from typing import Any, Dict, List

import numpy as np

from app.config import settings

logger = logging.getLogger(__name__)

TOKEN_PATTERN = re.compile(r"[a-z0-9]+")


class EmbeddingService:
    """Encodes product text into normalized float32 vectors.

    Uses Hugging Face Sentence Transformers (`all-MiniLM-L6-v2` by default) when
    available and enabled. Falls back cleanly to a deterministic hashed bag-of-words
    embedding (384-dim, L2-normalized) so semantic search continues to function on
    hosts where `sentence-transformers` or Hugging Face downloads are unavailable.
    """

    def __init__(self) -> None:
        self._model = None
        self._mode = "uninitialized"
        self._dim = 384
        self._init_attempted = False

    def _ensure_loaded(self) -> None:
        if self._init_attempted:
            return
        self._init_attempted = True

        if not settings.enable_hf_embeddings:
            self._mode = "fallback-hashed-bow (HF disabled via config)"
            return

        try:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(settings.embedding_model)
            self._dim = int(self._model.get_sentence_embedding_dimension())
            self._mode = f"sentence-transformers ({settings.embedding_model})"
            logger.info("Loaded SentenceTransformer model: %s", settings.embedding_model)
        except Exception as exc:
            self._model = None
            self._dim = 384
            self._mode = f"fallback-hashed-bow ({exc.__class__.__name__})"
            logger.warning(
                "SentenceTransformer unavailable (%s); using deterministic local fallback embeddings.",
                exc,
            )

    @property
    def dim(self) -> int:
        self._ensure_loaded()
        return self._dim

    @property
    def mode(self) -> str:
        self._ensure_loaded()
        return self._mode

    def status(self) -> Dict[str, Any]:
        # Never import sentence_transformers/torch inside /health or when disabled
        if not settings.enable_hf_embeddings:
            return {
                "provider": "fallback-hashed-bow (HF disabled via config)",
                "model": settings.embedding_model,
                "dimension": self._dim,
                "loaded": self._init_attempted,
                "ready": True,
            }
        if not self._init_attempted:
            hf_installed = importlib.util.find_spec("sentence_transformers") is not None
            return {
                "provider": "huggingface-sentence-transformers" if hf_installed else "fallback-hashed-bow",
                "model": settings.embedding_model,
                "loaded": False,
                "ready": True,
            }
        return {
            "provider": self._mode,
            "model": settings.embedding_model,
            "dimension": self._dim,
            "loaded": True,
            "ready": True,
        }

    def _fallback_encode(self, texts: List[str]) -> np.ndarray:
        """Deterministic L2-normalized feature-hashing embedding supporting unigrams & bigrams."""
        vectors = np.zeros((len(texts), self._dim), dtype=np.float32)
        for row_idx, text in enumerate(texts):
            tokens = TOKEN_PATTERN.findall((text or "").lower())
            if not tokens:
                continue
            terms = list(tokens)
            # Add bigrams for better phrase matching
            terms.extend(f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1))
            for term in terms:
                digest = hashlib.blake2b(term.encode("utf-8"), digest_size=8).digest()
                h = int.from_bytes(digest[:4], "little")
                sign = 1.0 if (digest[4] & 1) == 0 else -1.0
                idx = h % self._dim
                weight = 1.0 + (0.3 if "_" in term else 0.0)
                vectors[row_idx, idx] += sign * weight
            # L2 normalize
            norm = float(math.sqrt(float(np.dot(vectors[row_idx], vectors[row_idx]))))
            if norm > 0:
                vectors[row_idx] /= norm
        return vectors

    def encode(self, texts: List[str]) -> np.ndarray:
        self._ensure_loaded()
        if not texts:
            return np.zeros((0, self._dim), dtype=np.float32)

        if self._model is not None:
            try:
                emb = self._model.encode(
                    texts,
                    normalize_embeddings=True,
                    convert_to_numpy=True,
                    show_progress_bar=False,
                )
                return np.asarray(emb, dtype=np.float32)
            except Exception as exc:
                logger.warning("HF encode failed (%s); falling back to local embeddings.", exc)

        return self._fallback_encode(texts)

    def product_to_text(self, product: Dict[str, Any]) -> str:
        """Convert a product document into rich text for semantic indexing."""
        specs = product.get("specifications") or {}
        specs_str = ", ".join(f"{k}: {v}" for k, v in specs.items() if v is not None)
        features_str = ", ".join(product.get("features") or [])
        pros_str = ", ".join(product.get("advantages") or [])
        cons_str = ", ".join(product.get("disadvantages") or [])
        reviews_str = " | ".join((product.get("reviews") or [])[:10])
        price = product.get("price")
        price_str = f"${price}" if price is not None else "price unavailable"

        return (
            f"Product: {product.get('name', '')}. "
            f"Brand: {product.get('brand', '')}. "
            f"Category: {product.get('category', '')}. "
            f"Price: {price_str}. "
            f"Description: {product.get('description', '')}. "
            f"Specifications: {specs_str}. "
            f"Features: {features_str}. "
            f"Performance: {product.get('performance', '')}. "
            f"Durability: {product.get('durability', '')}. "
            f"Battery life: {product.get('battery_life', '')}. "
            f"Advantages: {pros_str}. "
            f"Disadvantages: {cons_str}. "
            f"Reviews: {reviews_str}."
        )


embedding_service = EmbeddingService()
