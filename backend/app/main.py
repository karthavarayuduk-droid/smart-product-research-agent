"""FastAPI application for Smart Product Research and Comparison Agent."""

from __future__ import annotations

import csv
import hmac
import io
import json
import logging
import time
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.models import (
    NOT_AVAILABLE,
    AuthResponse,
    ChatRequest,
    CompareRequest,
    FeatureWeights,
    HealthResponse,
    LoginRequest,
    ProductCreate,
    RecommendationRequest,
    ReportGenerateRequest,
    ResearchRequest,
    ReviewAnalysisRequest,
    SignUpRequest,
    UserPublic,
)
from app.services.auth_service import (
    clear_auth_cookie,
    create_access_token,
    get_current_user,
    get_session_id,
    hash_password,
    password_needs_rehash,
    remove_active_session_from_request,
    serialize_user,
    set_auth_cookie,
    validate_email_format,
    verify_password,
)
from app.services.ai_service import ai_service
from app.services.comparison_service import (
    USE_CASE_WEIGHT_PRESETS,
    analyze_reviews,
    compare_products,
    render_report_markdown,
)
from app.services.db_service import db_service, utc_now_iso
from app.services.embedding_service import embedding_service
from app.services.faiss_service import vector_service
from app.services.monitoring_service import (
    get_metrics_payload,
    get_monitoring_status,
    record_active_user,
    record_http_metric,
)
from app.services.scraper_service import fetch_product_metadata

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def _refresh_vector_index() -> int:
    products = db_service.list_products()
    return vector_service.rebuild(products)


@asynccontextmanager
async def lifespan(_: FastAPI):
    db_service.connect()
    seeded = db_service.seed_sample_products_if_empty()
    if seeded:
        logger.info("Seeded %d sample demo products.", seeded)
    indexed = _refresh_vector_index()
    logger.info("Vector search index initialized with %d products.", indexed)
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "REST API for researching, comparing, analyzing reviews, and generating "
        "AI-powered product recommendations using Groq Cloud, Sentence Transformers, "
        "FAISS, and MongoDB."
    ),
    lifespan=lifespan,
)

@app.middleware("http")
async def prometheus_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    duration = time.perf_counter() - start
    if request.url.path != "/metrics":
        record_http_metric(request.method, request.url.path, response.status_code, duration)
    return response


# Register CORSMiddleware LAST so it runs OUTERMOST (Starlette middleware is LIFO),
# guaranteeing OPTIONS preflight and error responses always include CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Accept", "Origin", "X-Requested-With"],
)


# ------------------------------------------------------------------------------
# Health & Monitoring
# ------------------------------------------------------------------------------
@app.get("/health", response_model=HealthResponse, tags=["System"])
def health_check() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        timestamp=utc_now_iso(),
        components={
            "database": db_service.status(),
            "ai_llm": ai_service.status(),
            "embeddings": embedding_service.status(),
            "vector_search": vector_service.status(),
            "monitoring": get_monitoring_status(),
        },
    )


@app.get("/metrics", tags=["Monitoring"])
def metrics(request: Request) -> Response:
    expected_token = (settings.prometheus_metrics_token or "").strip()
    auth_header = request.headers.get("Authorization", "")
    parts = auth_header.split(None, 1)
    provided_token = parts[1].strip() if len(parts) == 2 and parts[0].lower() == "bearer" else ""

    if (
        not expected_token
        or expected_token == "replace_with_a_strong_random_metrics_token"
        or not provided_token
        or not hmac.compare_digest(provided_token.encode("utf-8"), expected_token.encode("utf-8"))
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload, content_type = get_metrics_payload()
    return Response(content=payload, media_type=content_type)


# ------------------------------------------------------------------------------
# Authentication Endpoints (MongoDB persistent users + Argon2id + HttpOnly JWT)
# ------------------------------------------------------------------------------
@app.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED, tags=["Authentication"])
def signup(payload: SignUpRequest) -> AuthResponse:
    if not db_service.is_connected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service unavailable: persistent database is disconnected.",
        )

    try:
        email = validate_email_format(payload.email)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if payload.confirm_password is not None and payload.password != payload.confirm_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Passwords do not match.",
        )

    if len(payload.password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 8 characters long.",
        )

    try:
        existing = db_service.get_user_by_email(email)
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email address already exists.",
            )
        pw_hash = hash_password(payload.password)
        user = db_service.create_user(email=email, password_hash=pw_hash)
    except HTTPException:
        raise
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    return AuthResponse(
        user=UserPublic(**serialize_user(user)),
        message="Account created successfully. Please log in.",
    )


@app.post("/auth/login", response_model=AuthResponse, tags=["Authentication"])
def login(payload: LoginRequest, response: Response) -> AuthResponse:
    if not db_service.is_connected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service unavailable: persistent database is disconnected.",
        )

    try:
        email = validate_email_format(payload.email)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    try:
        user = db_service.get_user_by_email(email)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if password_needs_rehash(user.get("password_hash", "")):
        try:
            db_service.update_user_password_hash(user["id"], hash_password(payload.password))
        except Exception:
            pass

    token = create_access_token(user_id=user["id"], email=user["email"])
    set_auth_cookie(response, token)
    record_active_user(user["id"], session_id=get_session_id(token))
    return AuthResponse(
        user=UserPublic(**serialize_user(user)),
        message="Logged in successfully.",
    )


@app.post("/auth/logout", tags=["Authentication"])
def logout(request: Request, response: Response) -> Dict[str, str]:
    remove_active_session_from_request(request)
    clear_auth_cookie(response)
    return {"message": "Logged out successfully."}


@app.get("/auth/me", response_model=UserPublic, tags=["Authentication"])
def get_me(current_user: Dict[str, Any] = Depends(get_current_user)) -> UserPublic:
    return UserPublic(**current_user)


@app.get("/dashboard", tags=["Dashboard"])
def get_dashboard(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    uid = current_user["id"]
    products = db_service.list_products()
    comparisons = db_service.list_comparisons(user_id=uid)
    reports = db_service.list_reports(user_id=uid)
    logs = db_service.list_research_logs(limit=6, user_id=uid)
    return {
        "total_products": len(products),
        "total_comparisons": len(comparisons),
        "total_reports": len(reports),
        "recent_comparisons": comparisons[:5],
        "recent_research": logs,
        "recent_products": products[:6],
        "services": {
            "database": db_service.status(),
            "ai_llm": ai_service.status(),
            "vector_search": vector_service.status(),
            "monitoring": get_monitoring_status(),
        },
    }


# ------------------------------------------------------------------------------
# Products CRUD
# ------------------------------------------------------------------------------
@app.get("/products", tags=["Products"])
def list_products(
    category: Optional[str] = Query(None),
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    items = db_service.list_products()
    if category and category.lower() != "all":
        items = [p for p in items if str(p.get("category") or "").lower() == category.lower()]
    categories = sorted({str(p.get("category") or "General") for p in db_service.list_products()})
    return {"products": items, "count": len(items), "categories": categories}


@app.get("/products/{product_id}", tags=["Products"])
def get_product(
    product_id: str,
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    product = db_service.get_product(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found.")
    return product


@app.post("/products", status_code=201, tags=["Products"])
def create_product(
    payload: ProductCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    doc = db_service.save_product(payload.model_dump())
    _refresh_vector_index()
    db_service.log_research(
        {
            "user_id": current_user["id"],
            "method": "manual_entry",
            "query": doc["name"],
            "result_count": 1,
            "product_ids": [doc["id"]],
            "source": doc.get("source", "Manual Entry"),
        }
    )
    return doc


@app.delete("/products/{product_id}", tags=["Products"])
def delete_product(
    product_id: str,
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    deleted = db_service.delete_product(product_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Product not found.")
    _refresh_vector_index()
    return {"deleted": True, "id": product_id}


# ------------------------------------------------------------------------------
# Dataset Upload (CSV / JSON) — REQUIRED ENDPOINT
# ------------------------------------------------------------------------------
def _parse_list_field(value: Any) -> List[str]:
    if value is None or value == "":
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    if isinstance(value, str):
        return [part.strip() for part in value.split(";") if part.strip()] if ";" in value else [
            part.strip() for part in value.split("|") if part.strip()
        ] if "|" in value else [value.strip()]
    return [str(value).strip()]


def _parse_specs_field(value: Any) -> Dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            specs: Dict[str, Any] = {}
            for chunk in value.split(";"):
                if ":" in chunk:
                    k, v = chunk.split(":", 1)
                    specs[k.strip()] = v.strip()
            return specs
    return {}


def _normalize_uploaded_item(raw: Dict[str, Any], filename: str) -> Dict[str, Any]:
    name = str(raw.get("name") or raw.get("product_name") or raw.get("title") or "").strip()
    if not name:
        raise ValueError("Each product record must include a non-empty 'name' field.")

    price_raw = raw.get("price")
    price: Optional[float] = None
    if price_raw is not None and str(price_raw).strip() != "":
        cleaned = str(price_raw).replace("$", "").replace(",", "").strip()
        try:
            price = float(cleaned)
            if price < 0:
                raise ValueError(f"Negative price for product '{name}'.")
        except ValueError as exc:
            raise ValueError(f"Invalid price '{price_raw}' for product '{name}'.") from exc

    rating_raw = raw.get("rating")
    rating: Optional[float] = None
    if rating_raw is not None and str(rating_raw).strip() != "":
        try:
            val = float(rating_raw)
            if 0 <= val <= 5:
                rating = val
        except ValueError:
            rating = None

    return {
        "name": name,
        "brand": str(raw.get("brand")).strip() if raw.get("brand") else None,
        "category": str(raw.get("category") or "General").strip(),
        "price": price,
        "currency": str(raw.get("currency") or "USD").strip().upper(),
        "url": str(raw.get("url")).strip() if raw.get("url") else None,
        "description": str(raw.get("description")).strip() if raw.get("description") else None,
        "specifications": _parse_specs_field(raw.get("specifications") or raw.get("specs")),
        "features": _parse_list_field(raw.get("features")),
        "performance": str(raw.get("performance")).strip() if raw.get("performance") else None,
        "durability": str(raw.get("durability")).strip() if raw.get("durability") else None,
        "battery_life": str(raw.get("battery_life")).strip() if raw.get("battery_life") else None,
        "advantages": _parse_list_field(raw.get("advantages") or raw.get("pros")),
        "disadvantages": _parse_list_field(raw.get("disadvantages") or raw.get("cons")),
        "reviews": _parse_list_field(raw.get("reviews") or raw.get("customer_reviews")),
        "review_source_type": str(raw.get("review_source_type")).strip() if raw.get("review_source_type") else None,
        "review_sources": raw.get("review_sources") if isinstance(raw.get("review_sources"), list) else [],
        "rating": rating,
        "source": str(raw.get("source")).strip() if raw.get("source") else f"Uploaded File ({filename})",
        "verified_date": str(raw.get("verified_date")).strip() if raw.get("verified_date") else None,
        "is_sample": False,
    }


@app.post("/upload", tags=["Data Upload"])
async def upload_dataset(
    file: UploadFile = File(...),
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    filename = file.filename or "dataset"
    lower_name = filename.lower()
    if not (lower_name.endswith(".json") or lower_name.endswith(".csv")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Please upload a .csv or .json product dataset.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="File must be UTF-8 encoded.") from exc

    records: List[Dict[str, Any]] = []
    if lower_name.endswith(".json"):
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON syntax: {exc.msg}") from exc
        if isinstance(data, dict) and isinstance(data.get("products"), list):
            records = data["products"]
        elif isinstance(data, list):
            records = data
        else:
            raise HTTPException(
                status_code=400,
                detail="JSON file must contain an array of product objects or {'products': [...]}.",
            )
    else:
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(status_code=400, detail="CSV file is missing a header row.")
        records = [dict(row) for row in reader]

    if not records:
        raise HTTPException(status_code=400, detail="Dataset contains no product rows.")

    saved_products: List[Dict[str, Any]] = []
    errors: List[str] = []
    for idx, row in enumerate(records, start=1):
        try:
            normalized = _normalize_uploaded_item(row, filename)
            existing = db_service.find_product_by_name(normalized["name"])
            if existing:
                normalized["id"] = existing["id"]
                normalized["created_at"] = existing.get("created_at")
                # Preserve existing reviews if incoming row omits them
                if not normalized["reviews"] and existing.get("reviews"):
                    normalized["reviews"] = existing["reviews"]
                    normalized["review_source_type"] = existing.get("review_source_type")
                    normalized["review_sources"] = existing.get("review_sources") or []
            saved = db_service.save_product(normalized)
            saved_products.append(saved)
        except Exception as exc:
            errors.append(f"Row {idx}: {exc}")

    if not saved_products:
        raise HTTPException(
            status_code=400,
            detail=f"No valid product rows found. Errors: {'; '.join(errors[:5])}",
        )

    indexed_count = _refresh_vector_index()
    db_service.log_research(
        {
            "user_id": current_user["id"],
            "method": "dataset_upload",
            "query": filename,
            "result_count": len(saved_products),
            "product_ids": [p["id"] for p in saved_products],
            "source": f"Uploaded File ({filename})",
        }
    )

    return {
        "message": f"Processed {len(saved_products)} product(s) from {filename}.",
        "uploaded_count": len(saved_products),
        "skipped_count": len(errors),
        "errors": errors,
        "indexed_total": indexed_count,
        "vector_engine": vector_service.status()["engine"],
        "embedding_provider": embedding_service.status()["provider"],
        "database_mode": db_service.status()["mode"],
        "products": saved_products,
    }


# ------------------------------------------------------------------------------
# Product Research (Name, URL, or Natural-Language Requirements)
# ------------------------------------------------------------------------------
@app.post("/research", tags=["Research"])
async def research_product(
    payload: ResearchRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    if not any([payload.query, payload.product_name, payload.product_url, payload.requirements]):
        raise HTTPException(
            status_code=400,
            detail="Provide at least one input: product name, product URL, or natural-language requirements.",
        )

    matched_products: List[Dict[str, Any]] = []
    url_status: Optional[Dict[str, Any]] = None
    search_terms = " ".join(
        [t for t in [payload.product_name, payload.requirements, payload.query] if t]
    ).strip()

    # 1. URL metadata extraction (respects restrictions)
    if payload.product_url:
        url_status = await fetch_product_metadata(payload.product_url)
        if url_status["success"] and url_status["product"]:
            if payload.save_if_new:
                saved = db_service.save_product(url_status["product"])
                _refresh_vector_index()
                matched_products.append(saved)
            else:
                matched_products.append(url_status["product"])

    # 2. Semantic search in existing MongoDB + FAISS catalog
    if search_terms:
        hits = vector_service.search(search_terms, top_k=5)
        existing_ids = {p.get("id") for p in matched_products}
        for pid, score in hits:
            if pid in existing_ids:
                continue
            prod = db_service.get_product(pid)
            if prod:
                prod_copy = {**prod, "relevance_score": score}
                matched_products.append(prod_copy)
                existing_ids.add(pid)

    # 3. Synthesize factual AI summary
    summary_prompt = (
        f"Summarize the relevant products for: "
        f"{payload.product_name or ''} {payload.requirements or ''} {payload.query or ''}".strip()
        or "Summarize the researched product details."
    )
    ai_reply = ai_service.generate_chat_response(
        user_message=summary_prompt,
        retrieved_products=matched_products[:4],
    )

    db_service.log_research(
        {
            "user_id": current_user["id"],
            "method": (
                "url"
                if payload.product_url
                else ("product_name" if payload.product_name else "natural_language")
            ),
            "query": search_terms or payload.product_url,
            "result_count": len(matched_products),
            "product_ids": [p["id"] for p in matched_products if p.get("id")],
            "source": matched_products[0].get("source", NOT_AVAILABLE) if matched_products else NOT_AVAILABLE,
        }
    )

    return {
        "query": search_terms or payload.product_url,
        "products": matched_products,
        "url_status": url_status,
        "summary": ai_reply["answer"],
        "ai_provider": ai_reply["provider"],
        "ai_mode": ai_reply["mode"],
    }


# ------------------------------------------------------------------------------
# Chat (FAISS Retrieval + Groq LLM) — REQUIRED ENDPOINT
# ------------------------------------------------------------------------------
@app.post("/chat", tags=["AI Chat"])
def chat_with_agent(
    payload: ChatRequest,
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    retrieved: List[Dict[str, Any]] = []
    if payload.product_ids:
        retrieved = db_service.get_products_by_ids(payload.product_ids)

    hits = vector_service.search(payload.message, top_k=payload.top_k)
    seen = {p["id"] for p in retrieved}
    relevance_map: Dict[str, float] = {}
    for pid, score in hits:
        relevance_map[pid] = score
        if pid not in seen:
            prod = db_service.get_product(pid)
            if prod:
                retrieved.append(prod)
                seen.add(pid)

    weights_norm = payload.weights.normalized() if payload.weights else None
    ai_result = ai_service.generate_chat_response(
        user_message=payload.message,
        retrieved_products=retrieved[: payload.top_k],
        budget=payload.budget,
        use_case=payload.use_case,
        weights=weights_norm,
    )

    sources = [
        {
            "id": p["id"],
            "name": p["name"],
            "price": p.get("price"),
            "source": p.get("source", NOT_AVAILABLE),
            "relevance_score": relevance_map.get(p["id"]),
        }
        for p in retrieved[: payload.top_k]
    ]

    return {
        "question": payload.message,
        "answer": ai_result["answer"],
        "provider": ai_result["provider"],
        "mode": ai_result["mode"],
        "retrieved_sources": sources,
        "vector_engine": vector_service.status()["engine"],
    }


# ------------------------------------------------------------------------------
# Product Comparison & History
# ------------------------------------------------------------------------------
@app.post("/compare", tags=["Comparison"])
def run_comparison(
    payload: CompareRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    products = db_service.get_products_by_ids(payload.product_ids)
    if len(products) < 2:
        raise HTTPException(
            status_code=400,
            detail="Please select at least two valid products to compare.",
        )

    result = compare_products(
        products=products,
        weights=payload.weights,
        budget=payload.budget,
        use_case=payload.use_case,
        required_features=payload.required_features,
    )
    result["recommendation"] = ai_service.enhance_recommendation_text(result)
    title = payload.title or " vs ".join(p["name"] for p in products[:3])
    if len(products) > 3:
        title += f" (+{len(products) - 3} more)"
    result["title"] = title
    result["product_ids"] = [p["id"] for p in products]
    result["user_id"] = current_user["id"]
    result["created_at"] = utc_now_iso()

    if payload.save_history:
        saved = db_service.save_comparison(result)
        return saved
    return result


@app.get("/history", tags=["History"])
def list_history(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    items = db_service.list_comparisons(user_id=current_user["id"])
    return {"comparisons": items, "count": len(items)}


@app.get("/history/{comparison_id}", tags=["History"])
def get_history_item(
    comparison_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    item = db_service.get_comparison(comparison_id, user_id=current_user["id"])
    if not item:
        raise HTTPException(status_code=404, detail="Saved comparison not found.")
    return item


@app.delete("/history/{comparison_id}", tags=["History"])
def delete_history_item(
    comparison_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    deleted = db_service.delete_comparison(comparison_id, user_id=current_user["id"])
    if not deleted:
        raise HTTPException(status_code=404, detail="Saved comparison not found.")
    return {"deleted": True, "id": comparison_id}


# ------------------------------------------------------------------------------
# Review Analysis
# ------------------------------------------------------------------------------
@app.post("/reviews/analyze", tags=["Reviews"])
def analyze_product_reviews(
    payload: ReviewAnalysisRequest,
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    analyses: List[Dict[str, Any]] = []

    if payload.custom_reviews:
        custom_analysis = analyze_reviews(
            payload.custom_reviews,
            payload.product_name or "Custom Reviews",
        )
        custom_analysis["review_source_type"] = "user_provided"
        custom_analysis["review_sources"] = []
        analyses.append(custom_analysis)
    else:
        products = (
            db_service.get_products_by_ids(payload.product_ids)
            if payload.product_ids
            else db_service.list_products()
        )
        for p in products:
            a = analyze_reviews(p.get("reviews") or [], p.get("name", "Product"))
            a["product_id"] = p["id"]
            a["rating"] = p.get("rating")
            a["advantages"] = p.get("advantages") or []
            a["disadvantages"] = p.get("disadvantages") or []
            a["source"] = p.get("source", NOT_AVAILABLE)
            a["review_source_type"] = p.get("review_source_type") or (
                "illustrative_demo" if p.get("is_sample") else ("unclassified" if p.get("reviews") else "none")
            )
            a["review_sources"] = p.get("review_sources") or []
            analyses.append(a)

    # Aggregate overview across analyzed items
    tot_pos = sum(a["positive_count"] for a in analyses)
    tot_neg = sum(a["negative_count"] for a in analyses)
    tot_neu = sum(a["neutral_count"] for a in analyses)
    tot_all = tot_pos + tot_neg + tot_neu
    overall_score = round(((tot_pos + 0.5 * tot_neu) / tot_all) * 100, 1) if tot_all else None

    return {
        "analyses": analyses,
        "aggregate": {
            "total_reviews": tot_all,
            "positive_count": tot_pos,
            "negative_count": tot_neg,
            "neutral_count": tot_neu,
            "sentiment_score": overall_score,
        },
    }


# ------------------------------------------------------------------------------
# AI Recommendations
# ------------------------------------------------------------------------------
@app.post("/recommendations", tags=["Recommendations"])
def generate_recommendation(
    payload: RecommendationRequest,
    _: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    if payload.product_ids:
        products = db_service.get_products_by_ids(payload.product_ids)
    elif payload.requirements_text:
        hits = vector_service.search(payload.requirements_text, top_k=6)
        products = [p for pid, _ in hits if (p := db_service.get_product(pid))]
    else:
        products = db_service.list_products()

    if not products:
        raise HTTPException(
            status_code=400,
            detail="No products available to evaluate. Please add or upload products first.",
        )

    # Use preset weights when user didn't customize away from default for specific profiles
    effective_weights = payload.weights
    if (
        payload.use_case in USE_CASE_WEIGHT_PRESETS
        and payload.weights.model_dump() == FeatureWeights().model_dump()
        and payload.use_case != "general"
    ):
        effective_weights = FeatureWeights(**USE_CASE_WEIGHT_PRESETS[payload.use_case])

    result = compare_products(
        products=products,
        weights=effective_weights,
        budget=payload.budget,
        use_case=payload.use_case,
        required_features=payload.required_features,
    )
    result["recommendation"] = ai_service.enhance_recommendation_text(result)
    result["presets"] = USE_CASE_WEIGHT_PRESETS
    return result


# ------------------------------------------------------------------------------
# Research Reports
# ------------------------------------------------------------------------------
@app.post("/reports/generate", tags=["Reports"])
def generate_report(
    payload: ReportGenerateRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    comparison: Optional[Dict[str, Any]] = None
    if payload.comparison_id:
        comparison = db_service.get_comparison(payload.comparison_id, user_id=current_user["id"])
        if not comparison:
            raise HTTPException(status_code=404, detail="Referenced comparison not found.")
    else:
        products = (
            db_service.get_products_by_ids(payload.product_ids)
            if payload.product_ids
            else db_service.list_products()[:4]
        )
        if len(products) < 2:
            raise HTTPException(
                status_code=400,
                detail="At least two products are required to generate a comparison report.",
            )
        comparison = compare_products(
            products=products,
            weights=payload.weights,
            budget=payload.budget,
            use_case=payload.use_case,
            required_features=payload.required_features,
        )
        comparison["recommendation"] = ai_service.enhance_recommendation_text(comparison)
        comparison["title"] = payload.title or f"Research Report: {' vs '.join(p['name'] for p in products[:3])}"

    products_list = [r["product"] for r in comparison.get("rankings", [])]
    report = {
        "user_id": current_user["id"],
        "title": payload.title or comparison.get("title") or "Product Research Report",
        "overview": (
            f"Structured comparison of {len(products_list)} products evaluated for "
            f"{comparison.get('use_case', 'general')} use"
            + (f" with a budget of ${comparison['budget']:,.2f}." if comparison.get("budget") is not None else ".")
        ),
        "use_case": comparison.get("use_case", "general"),
        "budget": comparison.get("budget"),
        "weights_normalized": comparison.get("weights_normalized"),
        "products": products_list,
        "rankings": comparison.get("rankings", []),
        "conflicts": comparison.get("conflicts", []),
        "missing_data": comparison.get("missing_data", {}),
        "recommendation": comparison.get("recommendation", {}),
        "created_at": utc_now_iso(),
    }
    report["markdown"] = render_report_markdown(report)
    saved = db_service.save_report(report)
    return saved


@app.get("/reports", tags=["Reports"])
def list_reports(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    reports = db_service.list_reports(user_id=current_user["id"])
    return {"reports": reports, "count": len(reports)}


@app.get("/reports/{report_id}/download", tags=["Reports"])
def download_report(
    report_id: str,
    format: str = Query("markdown"),
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Response:
    report = db_service.get_report(report_id, user_id=current_user["id"])
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")
    if format.lower() == "json":
        return Response(
            content=json.dumps(report, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="report-{report_id}.json"'},
        )
    return PlainTextResponse(
        content=report.get("markdown") or render_report_markdown(report),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="report-{report_id}.md"'},
    )
