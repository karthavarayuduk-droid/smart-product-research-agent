"""FAISS vector similarity search service with numpy cosine-similarity fallback."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np

from app.config import settings
from app.services.embedding_service import embedding_service
from app.services.monitoring_service import set_indexed_products_count

logger = logging.getLogger(__name__)

try:
    import faiss  # type: ignore

    FAISS_AVAILABLE = True
except Exception:
    faiss = None
    FAISS_AVAILABLE = False


class VectorSearchService:
    """Indexes product embeddings using FAISS `IndexFlatIP` (cosine similarity on L2-normalized vectors).

    When `faiss-cpu` is unavailable in the runtime (e.g., Python 3.14 without prebuilt wheel),
    falls back cleanly to exact numpy inner-product search with the same interface.
    """

    def __init__(self) -> None:
        self._ids: List[str] = []
        self._vectors: Optional_arr = None
        self._index = None
        self._dim = 384
        self._engine = "faiss" if FAISS_AVAILABLE else "numpy-cosine-fallback"

    def status(self) -> Dict[str, Any]:
        return {
            "engine": self._engine,
            "faiss_installed": FAISS_AVAILABLE,
            "indexed_products": len(self._ids),
            "ready": True,
        }

    def rebuild(self, products: List[Dict[str, Any]]) -> int:
        """Rebuild the vector index from the provided list of product documents."""
        if not products:
            self._ids = []
            self._vectors = None
            self._index = None
            set_indexed_products_count(0)
            return 0

        texts = [embedding_service.product_to_text(p) for p in products]
        vectors = embedding_service.encode(texts)
        self._ids = [str(p["id"]) for p in products]
        self._vectors = np.asarray(vectors, dtype=np.float32)
        self._dim = int(self._vectors.shape[1])

        if FAISS_AVAILABLE:
            try:
                index = faiss.IndexFlatIP(self._dim)
                index.add(self._vectors)
                self._index = index
                self._engine = "faiss"
                self._persist_index()
            except Exception as exc:
                logger.warning("FAISS index build failed (%s); using numpy fallback.", exc)
                self._index = None
                self._engine = "numpy-cosine-fallback"
        else:
            self._index = None
            self._engine = "numpy-cosine-fallback"

        set_indexed_products_count(len(self._ids))
        return len(self._ids)

    def _persist_index(self) -> None:
        if not (FAISS_AVAILABLE and self._index is not None):
            return
        try:
            path = Path(settings.faiss_index_path)
            path.parent.mkdir(parents=True, exist_ok=True)
            faiss.write_index(self._index, str(path))
        except Exception as exc:
            logger.debug("Could not persist FAISS index: %s", exc)

    def add_products(self, products: List[Dict[str, Any]]) -> int:
        """Incrementally add products (or update existing ones) in the vector index."""
        if not products:
            return len(self._ids)

        existing_ids = set(self._ids)
        if any(str(p["id"]) in existing_ids for p in products) or self._vectors is None:
            # Caller should call rebuild for updates; handle gracefully here
            return len(self._ids)

        texts = [embedding_service.product_to_text(p) for p in products]
        new_vecs = np.asarray(embedding_service.encode(texts), dtype=np.float32)
        new_ids = [str(p["id"]) for p in products]

        if self._vectors is None:
            self._vectors = new_vecs
            self._dim = int(new_vecs.shape[1])
        else:
            self._vectors = np.vstack([self._vectors, new_vecs])

        self._ids.extend(new_ids)

        if FAISS_AVAILABLE and self._index is not None:
            try:
                self._index.add(new_vecs)
                self._persist_index()
            except Exception as exc:
                logger.warning("FAISS add failed: %s", exc)
                self._index = None
                self._engine = "numpy-cosine-fallback"

        set_indexed_products_count(len(self._ids))
        return len(self._ids)

    def search(self, query: str, top_k: int = 5) -> List[Tuple[str, float]]:
        """Return list of (product_id, similarity_score) sorted by highest similarity."""
        if not self._ids or self._vectors is None:
            return []

        k = max(1, min(top_k, len(self._ids)))
        q_vec = embedding_service.encode([query])
        if q_vec.shape[0] == 0:
            return []

        if FAISS_AVAILABLE and self._index is not None:
            try:
                scores, indices = self._index.search(q_vec, k)
                results: List[Tuple[str, float]] = []
                for idx, score in zip(indices[0], scores[0]):
                    if 0 <= idx < len(self._ids):
                        results.append((self._ids[idx], round(float(score), 4)))
                return results
            except Exception as exc:
                logger.warning("FAISS search failed (%s); falling back to numpy.", exc)

        sims = np.dot(self._vectors, q_vec[0])
        top_indices = np.argsort(-sims)[:k]
        return [(self._ids[int(i)], round(float(sims[int(i)]), 4)) for i in top_indices]


Optional_arr = Any
vector_service = VectorSearchService()
