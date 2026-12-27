"""MongoDB persistence service with transparent in-memory fallback for local demo mode."""

from __future__ import annotations

import json
import logging
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.config import settings
from app.models import NOT_AVAILABLE

logger = logging.getLogger(__name__)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def compute_missing_fields(product: Dict[str, Any]) -> List[str]:
    """Identify key product attributes that are missing or unavailable."""
    checks = [
        ("brand", product.get("brand")),
        ("price", product.get("price")),
        ("description", product.get("description")),
        ("specifications", product.get("specifications")),
        ("features", product.get("features")),
        ("performance", product.get("performance")),
        ("durability", product.get("durability")),
        ("battery_life", product.get("battery_life")),
        ("reviews", product.get("reviews")),
    ]
    missing: List[str] = []
    for name, val in checks:
        if val is None or val == "" or val == [] or val == {} or val == NOT_AVAILABLE:
            missing.append(name)
    return missing


class DatabaseService:
    """Stores products, comparisons, reports, preferences, and research logs in MongoDB.

    Falls back automatically to an in-memory dictionary store if MongoDB is unreachable,
    so the application stays functional in offline/demo environments without introducing
    any alternative database engine.
    """

    def __init__(self) -> None:
        self._client = None
        self._db = None
        self._connected = False
        self._mode = "in-memory-fallback"
        self._mem: Dict[str, List[Dict[str, Any]]] = {
            "products": [],
            "comparisons": [],
            "reports": [],
            "research_logs": [],
            "preferences": [],
        }

    def connect(self) -> None:
        try:
            from pymongo import MongoClient

            client = MongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=2000)
            client.admin.command("ping")
            self._client = client
            self._db = client[settings.mongodb_db_name]
            self._connected = True
            self._mode = "mongodb"
            # Ensure unique email index on separate users collection (do not modify products schema)
            try:
                self._db["users"].create_index("email", unique=True)
            except Exception as idx_exc:
                logger.warning("Could not ensure unique index on users.email: %s", idx_exc.__class__.__name__)
            logger.info("Connected to MongoDB database: %s", settings.mongodb_db_name)
        except Exception as exc:
            self._client = None
            self._db = None
            self._connected = False
            self._mode = f"in-memory-fallback ({exc.__class__.__name__})"
            logger.warning(
                "MongoDB unavailable (%s). Running in transparent in-memory demo mode for catalog.",
                exc.__class__.__name__,
            )

    @property
    def is_connected(self) -> bool:
        return bool(self._connected and self._db is not None)

    def status(self) -> Dict[str, Any]:
        return {
            "connected": self._connected,
            "mode": self._mode,
            "database": settings.mongodb_db_name if self._connected else "memory",
        }

    def _clean(self, doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if doc is None:
            return None
        out = deepcopy(doc)
        out.pop("_id", None)
        return out

    def _insert(self, collection: str, doc: Dict[str, Any]) -> Dict[str, Any]:
        record = deepcopy(doc)
        if "id" not in record or not record["id"]:
            record["id"] = str(uuid.uuid4())
        if "created_at" not in record or not record["created_at"]:
            record["created_at"] = utc_now_iso()

        if self._connected and self._db is not None:
            to_store = deepcopy(record)
            to_store["_id"] = record["id"]
            self._db[collection].replace_one({"_id": record["id"]}, to_store, upsert=True)
        else:
            items = self._mem[collection]
            self._mem[collection] = [item for item in items if item.get("id") != record["id"]]
            self._mem[collection].append(deepcopy(record))

        return record

    def _find_all(self, collection: str) -> List[Dict[str, Any]]:
        if self._connected and self._db is not None:
            docs = list(self._db[collection].find().sort("created_at", -1))
            return [self._clean(d) for d in docs if d is not None]
        return sorted(
            [deepcopy(d) for d in self._mem[collection]],
            key=lambda x: x.get("created_at", ""),
            reverse=True,
        )

    def _find_by_id(self, collection: str, item_id: str) -> Optional[Dict[str, Any]]:
        if self._connected and self._db is not None:
            doc = self._db[collection].find_one({"$or": [{"id": item_id}, {"_id": item_id}]})
            return self._clean(doc)
        for item in self._mem[collection]:
            if item.get("id") == item_id:
                return deepcopy(item)
        return None

    def _delete_by_id(self, collection: str, item_id: str) -> bool:
        if self._connected and self._db is not None:
            res = self._db[collection].delete_one({"$or": [{"id": item_id}, {"_id": item_id}]})
            return res.deleted_count > 0
        before = len(self._mem[collection])
        self._mem[collection] = [i for i in self._mem[collection] if i.get("id") != item_id]
        return len(self._mem[collection]) < before

    # --- Products ---
    def save_product(self, product: Dict[str, Any]) -> Dict[str, Any]:
        doc = deepcopy(product)
        doc["missing_fields"] = compute_missing_fields(doc)
        doc["updated_at"] = utc_now_iso()
        return self._insert("products", doc)

    def list_products(self) -> List[Dict[str, Any]]:
        return self._find_all("products")

    def get_product(self, product_id: str) -> Optional[Dict[str, Any]]:
        return self._find_by_id("products", product_id)

    def get_products_by_ids(self, product_ids: List[str]) -> List[Dict[str, Any]]:
        id_set = set(product_ids)
        all_products = self.list_products()
        by_id = {p["id"]: p for p in all_products if p["id"] in id_set}
        return [by_id[pid] for pid in product_ids if pid in by_id]

    def find_product_by_name(self, name: str) -> Optional[Dict[str, Any]]:
        needle = name.strip().lower()
        for p in self.list_products():
            if p.get("name", "").strip().lower() == needle:
                return p
        return None

    def delete_product(self, product_id: str) -> bool:
        return self._delete_by_id("products", product_id)

    # --- Users (PERSISTENT MONGODB ONLY — never creates temporary in-memory users) ---
    def _require_persistent_db(self):
        if not (self._connected and self._db is not None):
            raise RuntimeError(
                "Authentication requires an active MongoDB connection. Please try again later."
            )
        return self._db

    def create_user(self, email: str, password_hash: str) -> Dict[str, Any]:
        db = self._require_persistent_db()
        normalized_email = email.strip().lower()
        doc = {
            "id": str(uuid.uuid4()),
            "email": normalized_email,
            "password_hash": password_hash,
            "created_at": utc_now_iso(),
        }
        to_store = deepcopy(doc)
        to_store["_id"] = doc["id"]
        db["users"].insert_one(to_store)
        return doc

    def get_user_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        db = self._require_persistent_db()
        doc = db["users"].find_one({"email": email.strip().lower()})
        return self._clean(doc)

    def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        db = self._require_persistent_db()
        doc = db["users"].find_one({"$or": [{"id": user_id}, {"_id": user_id}]})
        return self._clean(doc)

    def update_user_password_hash(self, user_id: str, new_hash: str) -> None:
        db = self._require_persistent_db()
        db["users"].update_one(
            {"$or": [{"id": user_id}, {"_id": user_id}]},
            {"$set": {"password_hash": new_hash}},
        )

    # --- Comparisons ---
    def save_comparison(self, comparison: Dict[str, Any]) -> Dict[str, Any]:
        return self._insert("comparisons", comparison)

    def list_comparisons(self, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
        if user_id is None:
            return self._find_all("comparisons")
        if self._connected and self._db is not None:
            docs = list(self._db["comparisons"].find({"user_id": user_id}).sort("created_at", -1))
            return [self._clean(d) for d in docs if d is not None]
        return [d for d in self._find_all("comparisons") if d.get("user_id") == user_id]

    def get_comparison(self, comparison_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        doc = self._find_by_id("comparisons", comparison_id)
        if doc is None:
            return None
        if user_id is not None and doc.get("user_id") != user_id:
            return None
        return doc

    def delete_comparison(self, comparison_id: str, user_id: Optional[str] = None) -> bool:
        if user_id is None:
            return self._delete_by_id("comparisons", comparison_id)
        if self._connected and self._db is not None:
            res = self._db["comparisons"].delete_one(
                {"$or": [{"id": comparison_id}, {"_id": comparison_id}], "user_id": user_id}
            )
            return res.deleted_count > 0
        before = len(self._mem["comparisons"])
        self._mem["comparisons"] = [
            i for i in self._mem["comparisons"] if not (i.get("id") == comparison_id and i.get("user_id") == user_id)
        ]
        return len(self._mem["comparisons"]) < before

    # --- Reports ---
    def save_report(self, report: Dict[str, Any]) -> Dict[str, Any]:
        return self._insert("reports", report)

    def list_reports(self, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
        if user_id is None:
            return self._find_all("reports")
        if self._connected and self._db is not None:
            docs = list(self._db["reports"].find({"user_id": user_id}).sort("created_at", -1))
            return [self._clean(d) for d in docs if d is not None]
        return [d for d in self._find_all("reports") if d.get("user_id") == user_id]

    def get_report(self, report_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        doc = self._find_by_id("reports", report_id)
        if doc is None:
            return None
        if user_id is not None and doc.get("user_id") != user_id:
            return None
        return doc

    # --- Research Logs ---
    def log_research(self, entry: Dict[str, Any]) -> Dict[str, Any]:
        return self._insert("research_logs", entry)

    def list_research_logs(self, limit: int = 10, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
        if user_id is None:
            return self._find_all("research_logs")[:limit]
        if self._connected and self._db is not None:
            docs = list(self._db["research_logs"].find({"user_id": user_id}).sort("created_at", -1).limit(limit))
            return [self._clean(d) for d in docs if d is not None]
        return [d for d in self._find_all("research_logs") if d.get("user_id") == user_id][:limit]

    # --- Seed Sample Data ---
    def seed_sample_products_if_empty(self) -> int:
        if self.list_products():
            return 0
        try:
            if not settings.sample_data_path.exists():
                return 0
            raw = json.loads(settings.sample_data_path.read_text(encoding="utf-8"))
            count = 0
            for idx, item in enumerate(raw):
                item["id"] = f"sample-{idx + 1}"
                item["is_sample"] = True
                self.save_product(item)
                count += 1
            return count
        except Exception as exc:
            logger.warning("Failed to seed sample products: %s", exc)
            return 0


db_service = DatabaseService()
