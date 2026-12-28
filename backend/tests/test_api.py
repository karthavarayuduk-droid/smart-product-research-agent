"""Backend API & authentication tests using Pytest and FastAPI TestClient."""

from __future__ import annotations

import io
import json
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.auth_service import create_access_token
from app.services.db_service import db_service


@pytest.fixture(scope="module")
def test_run_id() -> str:
    return uuid.uuid4().hex[:8]


@pytest.fixture(scope="module")
def client(test_run_id: str):
    created_emails = [
        f"pytest_user_a_{test_run_id}@example.com",
        f"pytest_user_b_{test_run_id}@example.com",
    ]
    created_product_names = [f"TestPhone Z9 {test_run_id}", f"StudyTab 11 {test_run_id}"]

    with TestClient(app) as c:
        yield c

        # Clean up any temporary records created during tests so persistent Atlas stays clean
        if db_service.is_connected and db_service._db is not None:
            user_ids = [
                u["id"]
                for u in db_service._db["users"].find({"email": {"$in": created_emails}}, {"id": 1})
            ]
            if user_ids:
                db_service._db["comparisons"].delete_many({"user_id": {"$in": user_ids}})
                db_service._db["reports"].delete_many({"user_id": {"$in": user_ids}})
                db_service._db["research_logs"].delete_many({"user_id": {"$in": user_ids}})
                db_service._db["users"].delete_many({"id": {"$in": user_ids}})
            db_service._db["products"].delete_many({"name": {"$in": created_product_names}})


@pytest.fixture(scope="module")
def auth_client_a(client: TestClient, test_run_id: str):
    email = f"pytest_user_a_{test_run_id}@example.com"
    password = "StrongTestPassword!1"

    signup = client.post(
        "/auth/signup",
        json={"email": email, "password": password, "confirm_password": password},
    )
    assert signup.status_code == 201, signup.text
    user_data = signup.json()["user"]
    assert user_data["email"] == email
    assert "password" not in user_data
    assert "password_hash" not in user_data

    # Verify stored password in MongoDB is Argon2id hashed, never plain text
    stored = db_service.get_user_by_email(email)
    assert stored is not None
    assert stored["password_hash"] != password
    assert stored["password_hash"].startswith("$argon2")

    login = client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    assert settings.cookie_name in login.cookies
    set_cookie_header = login.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie_header
    return {"client": client, "email": email, "password": password, "user_id": user_data["id"]}


def test_health_endpoint(client: TestClient):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["components"]["database"]["connected"] is True


def test_metrics_endpoint_exposes_prometheus(client: TestClient, monkeypatch):
    # Unconfigured env var must deny access (fail closed)
    monkeypatch.setattr(settings, "prometheus_metrics_token", "")
    unconfigured = client.get("/metrics", headers={"Authorization": "Bearer any-value"})
    assert unconfigured.status_code == 401
    assert unconfigured.headers.get("www-authenticate") == "Bearer"

    # Configure a test-only dummy token
    test_token = "unit-test-metrics-token-placeholder"
    monkeypatch.setattr(settings, "prometheus_metrics_token", test_token)

    # Missing Authorization header -> 401
    missing = client.get("/metrics")
    assert missing.status_code == 401
    assert test_token not in missing.text

    # Invalid token / wrong scheme -> 401
    invalid = client.get("/metrics", headers={"Authorization": "Bearer wrong-token"})
    assert invalid.status_code == 401
    assert test_token not in invalid.text

    wrong_scheme = client.get("/metrics", headers={"Authorization": f"Basic {test_token}"})
    assert wrong_scheme.status_code == 401

    # Valid Bearer token -> 200 with existing Prometheus metrics
    valid = client.get("/metrics", headers={"Authorization": f"Bearer {test_token}"})
    assert valid.status_code == 200
    assert "spra_http_requests_total" in valid.text or "prometheus_client" in valid.text
    assert test_token not in valid.text


def test_protected_endpoints_require_authentication():
    with TestClient(app) as anon:
        for method, path in [
            ("GET", "/auth/me"),
            ("GET", "/dashboard"),
            ("GET", "/products"),
            ("GET", "/history"),
            ("GET", "/reports"),
        ]:
            resp = anon.request(method, path)
            assert resp.status_code == 401, f"Expected 401 for {method} {path}, got {resp.status_code}"

        for path, body in [
            ("/research", {"query": "laptop"}),
            ("/chat", {"message": "best laptop?"}),
            ("/compare", {"product_ids": ["a", "b"]}),
            ("/reviews/analyze", {"custom_reviews": ["Great!"]}),
            ("/recommendations", {"use_case": "student"}),
        ]:
            resp = anon.post(path, json=body)
            assert resp.status_code == 401, f"Expected 401 for POST {path}, got {resp.status_code}"


def test_signup_validation_and_duplicate_email(auth_client_a):
    c: TestClient = auth_client_a["client"]
    email = auth_client_a["email"]

    # Duplicate email must fail with 409
    dup = c.post(
        "/auth/signup",
        json={"email": email.upper(), "password": "AnotherPassword!1", "confirm_password": "AnotherPassword!1"},
    )
    assert dup.status_code == 409

    # Mismatched passwords must fail
    mismatch = c.post(
        "/auth/signup",
        json={"email": "mismatch_temp@example.com", "password": "Password!1", "confirm_password": "Password!2"},
    )
    assert mismatch.status_code == 400

    # Invalid email format must fail
    bad_email = c.post(
        "/auth/signup",
        json={"email": "not-an-email", "password": "Password!1", "confirm_password": "Password!1"},
    )
    assert bad_email.status_code == 400


def test_login_incorrect_password_and_invalid_tokens(auth_client_a):
    email = auth_client_a["email"]
    user_id = auth_client_a["user_id"]

    with TestClient(app) as anon:
        wrong = anon.post("/auth/login", json={"email": email, "password": "WrongPassword!99"})
        assert wrong.status_code == 401

        # Invalid token
        anon.cookies.set(settings.cookie_name, "not.a.valid.jwt")
        bad_tok = anon.get("/auth/me")
        assert bad_tok.status_code == 401

        # Expired token
        expired = create_access_token(
            user_id=user_id,
            email=email,
            expires_delta=timedelta(seconds=-10),
        )
        anon.cookies.set(settings.cookie_name, expired)
        exp_resp = anon.get("/auth/me")
        assert exp_resp.status_code == 401
        assert "expired" in exp_resp.json()["detail"].lower()


def test_dashboard_and_products_after_login(auth_client_a):
    c: TestClient = auth_client_a["client"]
    me = c.get("/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == auth_client_a["email"]

    dash = c.get("/dashboard")
    assert dash.status_code == 200
    assert dash.json()["total_products"] >= 2

    products = c.get("/products")
    assert products.status_code == 200
    data = products.json()
    assert data["count"] >= 2
    assert len(data["categories"]) >= 1


def test_upload_json_and_csv_dataset_and_validation(auth_client_a, test_run_id: str):
    c: TestClient = auth_client_a["client"]
    name_json = f"TestPhone Z9 {test_run_id}"
    payload = [
        {
            "name": name_json,
            "brand": "TestCorp",
            "category": "Smartphones",
            "price": 799,
            "specifications": {"RAM": "12 GB", "Storage": "256 GB"},
            "features": ["5G", "Fast Charging"],
            "performance": "Smooth daily speed and great multitasking.",
            "battery_life": "Up to 18 hours",
            "durability": "Aluminum frame with IP68 water resistance",
            "reviews": [
                "Great battery life and very fast performance!",
                "Camera is average in low light.",
            ],
            "review_source_type": "user_provided",
        }
    ]
    raw = json.dumps(payload).encode("utf-8")
    resp = c.post(
        "/upload",
        files={"file": ("test_phones.json", io.BytesIO(raw), "application/json")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["uploaded_count"] == 1
    assert body["products"][0]["name"] == name_json

    name_csv = f"StudyTab 11 {test_run_id}"
    csv_text = (
        "name,brand,category,price,battery_life,reviews\n"
        f"{name_csv},EduTech,Tablets,399,Up to 12 hours,Great for students;Good value\n"
    ).encode("utf-8")
    resp_csv = c.post(
        "/upload",
        files={"file": ("tablets.csv", io.BytesIO(csv_text), "text/csv")},
    )
    assert resp_csv.status_code == 200
    assert resp_csv.json()["uploaded_count"] == 1

    assert c.post("/upload", files={"file": ("notes.txt", io.BytesIO(b"hello"), "text/plain")}).status_code == 400
    assert c.post("/upload", files={"file": ("empty.json", io.BytesIO(b""), "application/json")}).status_code == 400
    assert c.post("/upload", files={"file": ("broken.json", io.BytesIO(b"{bad json"), "application/json")}).status_code == 400


def test_research_and_chat_after_login(auth_client_a):
    c: TestClient = auth_client_a["client"]
    assert c.post("/research", json={}).status_code == 400
    assert c.post("/research", json={"product_url": "ftp://invalid.url/item"}).status_code == 422

    ok = c.post("/research", json={"requirements": "lightweight laptop for coding with long battery life"})
    assert ok.status_code == 200
    assert len(ok.json()["products"]) >= 1
    assert ok.json()["summary"]

    chat = c.post("/chat", json={"message": "Which laptop is best for a gamer?", "use_case": "gamer"})
    assert chat.status_code == 200
    assert chat.json()["answer"]
    assert len(chat.json()["retrieved_sources"]) >= 1


def test_user_data_isolation_and_comparison_reports(auth_client_a, test_run_id: str):
    client_a: TestClient = auth_client_a["client"]
    prods = client_a.get("/products").json()["products"]
    laptops = [p for p in prods if str(p.get("category", "")).lower().startswith("laptop")]
    assert len(laptops) >= 2
    ids = [laptops[0]["id"], laptops[1]["id"]]

    assert client_a.post("/compare", json={"product_ids": [ids[0]]}).status_code == 422

    cmp_resp = client_a.post(
        "/compare",
        json={
            "product_ids": ids,
            "weights": {"price": 30, "performance": 30, "battery_life": 20, "durability": 10, "features": 10},
            "budget": 1500,
            "use_case": "student",
            "save_history": True,
        },
    )
    assert cmp_resp.status_code == 200
    cid = cmp_resp.json()["id"]

    rep_resp = client_a.post("/reports/generate", json={"comparison_id": cid})
    assert rep_resp.status_code == 200
    rep_id = rep_resp.json()["id"]

    assert client_a.get(f"/history/{cid}").status_code == 200
    assert client_a.get(f"/reports/{rep_id}/download?format=markdown").status_code == 200
    assert client_a.get(f"/reports/{rep_id}/download?format=json").status_code == 200

    # Create and log in as User B in a separate cookie jar
    email_b = f"pytest_user_b_{test_run_id}@example.com"
    pw_b = "SecondUserStrong!2"
    with TestClient(app) as client_b:
        su = client_b.post("/auth/signup", json={"email": email_b, "password": pw_b, "confirm_password": pw_b})
        assert su.status_code == 201
        li = client_b.post("/auth/login", json={"email": email_b, "password": pw_b})
        assert li.status_code == 200

        # User B can read shared product catalog
        assert client_b.get("/products").status_code == 200

        # User B CANNOT see or access User A's history, reports, or delete User A's comparison
        hist_b = client_b.get("/history").json()["comparisons"]
        assert all(item["id"] != cid for item in hist_b)
        assert client_b.get(f"/history/{cid}").status_code == 404
        assert client_b.delete(f"/history/{cid}").status_code == 404

        reps_b = client_b.get("/reports").json()["reports"]
        assert all(r["id"] != rep_id for r in reps_b)
        assert client_b.get(f"/reports/{rep_id}/download").status_code == 404
        assert client_b.post("/reports/generate", json={"comparison_id": cid}).status_code == 404

    # User A can still delete their own comparison
    assert client_a.delete(f"/history/{cid}").status_code == 200
    assert client_a.get(f"/history/{cid}").status_code == 404


def test_review_analysis_and_recommendations_after_login(auth_client_a):
    c: TestClient = auth_client_a["client"]
    rev_resp = c.post(
        "/reviews/analyze",
        json={
            "product_name": "Sample Gadget",
            "custom_reviews": [
                "Amazing battery and super fast!",
                "Too heavy and disappointed with loud fan noise.",
                "Works as described.",
            ],
        },
    )
    assert rev_resp.status_code == 200
    a = rev_resp.json()["analyses"][0]
    assert a["positive_count"] == 1
    assert a["negative_count"] == 1
    assert a["neutral_count"] == 1

    rec_resp = c.post("/recommendations", json={"use_case": "gamer", "budget": 1600, "requirements_text": "gaming laptop"})
    assert rec_resp.status_code == 200
    assert rec_resp.json()["recommendation"]["recommended_product_name"]


def test_logout_clears_session(test_run_id: str):
    email = f"pytest_user_a_{test_run_id}@example.com"
    pw = "StrongTestPassword!1"
    with TestClient(app) as c:
        li = c.post("/auth/login", json={"email": email, "password": pw})
        assert li.status_code == 200
        assert c.get("/auth/me").status_code == 200

        out = c.post("/auth/logout")
        assert out.status_code == 200
        assert c.get("/auth/me").status_code == 401


def test_mongodb_disconnection_fails_safely(monkeypatch):
    # Simulate MongoDB disconnection without modifying live Atlas or credentials
    with TestClient(app) as c:
        monkeypatch.setattr(db_service, "_connected", False)
        su = c.post(
            "/auth/signup",
            json={"email": "offline_test@example.com", "password": "StrongPassword!1", "confirm_password": "StrongPassword!1"},
        )
        assert su.status_code == 503

        li = c.post("/auth/login", json={"email": "offline_test@example.com", "password": "StrongPassword!1"})
        assert li.status_code == 503

        me = c.get("/auth/me")
        assert me.status_code == 503


def test_embedding_fallback_when_hf_disabled(monkeypatch):
    import sys
    import builtins
    from app.services.embedding_service import EmbeddingService

    monkeypatch.setattr(settings, "enable_hf_embeddings", False)

    # Guard against any import of sentence_transformers or torch
    real_import = builtins.__import__

    def guarded_import(name, *args, **kwargs):
        if name.startswith("sentence_transformers") or name.startswith("torch"):
            raise AssertionError(f"Unexpected heavy ML import when HF is disabled: {name}")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", guarded_import)
    monkeypatch.delitem(sys.modules, "sentence_transformers", raising=False)
    monkeypatch.delitem(sys.modules, "torch", raising=False)

    svc = EmbeddingService()
    st_before = svc.status()
    assert "fallback-hashed-bow" in st_before["provider"]
    assert st_before["ready"] is True

    vecs = svc.encode(["Apple iPhone 16 smartphone", "MacBook Air M3 laptop"])
    assert vecs.shape == (2, 384)
    assert svc.mode == "fallback-hashed-bow (HF disabled via config)"
    assert svc.status()["loaded"] is True
    assert "sentence_transformers" not in sys.modules
    assert "torch" not in sys.modules


def test_cors_preflight_for_production_vercel_origin():
    prod_origin = "https://smart-product-research-agent-4k0xqlj1t-karthavarayuduk-1209.vercel.app"

    # Verify parsing strips quotes, spaces, trailing slashes, and rejects wildcard '*'
    parsed = settings._parse_cors_origins(
        f' " {prod_origin}/ " , * , http://localhost:5173/ , , {prod_origin} '
    )
    assert parsed == [prod_origin, "http://localhost:5173"]
    assert "*" not in settings.cors_origins
    assert prod_origin in settings.cors_origins

    with TestClient(app) as c:
        for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            preflight = c.options(
                "/auth/login",
                headers={
                    "Origin": prod_origin,
                    "Access-Control-Request-Method": method,
                    "Access-Control-Request-Headers": "Content-Type, Authorization",
                },
            )
            assert preflight.status_code == 200, f"Preflight failed for {method}: {preflight.text}"
            assert preflight.headers.get("access-control-allow-origin") == prod_origin
            assert preflight.headers.get("access-control-allow-credentials") == "true"
            allowed_methods = preflight.headers.get("access-control-allow-methods", "")
            assert method in allowed_methods
            allowed_headers = preflight.headers.get("access-control-allow-headers", "").lower()
            assert "content-type" in allowed_headers
            assert "authorization" in allowed_headers

        # Disallowed origin must be rejected without Access-Control-Allow-Origin
        evil = c.options(
            "/auth/login",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type",
            },
        )
        assert evil.status_code == 400
        assert "access-control-allow-origin" not in evil.headers

        # Simple GET with production origin returns credentialed CORS headers
        actual = c.get("/health", headers={"Origin": prod_origin})
        assert actual.status_code == 200
        assert actual.headers.get("access-control-allow-origin") == prod_origin
        assert actual.headers.get("access-control-allow-credentials") == "true"


def test_active_users_tracking_and_expiry_and_process_metrics(auth_client_a, monkeypatch):
    from prometheus_client import PROCESS_COLLECTOR, REGISTRY
    from app.services import monitoring_service

    # Reset in-memory active user tracker for deterministic assertions
    with monitoring_service._active_users_lock:
        monitoring_service._active_users.clear()
    monitoring_service.refresh_active_users(now=1000.0)

    # Counting unique users & expiry after 5 minutes (300s)
    assert monitoring_service.record_active_user("user-alpha", now=1000.0) == 1
    assert monitoring_service.record_active_user("user-alpha", now=1050.0) == 1
    assert monitoring_service.record_active_user("user-beta", now=1100.0) == 2
    # Still within 5 minutes for both
    assert monitoring_service.refresh_active_users(now=1300.0) == 2
    # user-alpha expires at 1050 + 300 = 1350; user-beta remains active until 1400
    assert monitoring_service.refresh_active_users(now=1351.0) == 1
    # Both expired
    assert monitoring_service.refresh_active_users(now=1401.0) == 0

    # Reset and verify unauthenticated requests do not increment spra_active_users
    with monitoring_service._active_users_lock:
        monitoring_service._active_users.clear()
    monitoring_service.refresh_active_users()

    test_token = "unit-test-metrics-token-placeholder"
    monkeypatch.setattr(settings, "prometheus_metrics_token", test_token)

    with TestClient(app) as anon:
        anon.get("/health")
        anon.get("/products")  # 401 unauthenticated
        m_anon = anon.get("/metrics", headers={"Authorization": f"Bearer {test_token}"})
        assert m_anon.status_code == 200
        assert "spra_active_users 0.0" in m_anon.text

    # Authenticated request from auth_client_a increments spra_active_users to 1
    c: TestClient = auth_client_a["client"]
    assert c.get("/auth/me").status_code == 200
    m_auth = c.get("/metrics", headers={"Authorization": f"Bearer {test_token}"})
    assert m_auth.status_code == 200
    assert "spra_active_users 1.0" in m_auth.text

    # Ensure zero PII / user identifiers appear as Prometheus labels on spra_active_users
    active_lines = [ln for ln in m_auth.text.splitlines() if ln.startswith("spra_active_users")]
    assert active_lines == ["spra_active_users 1.0"]
    assert auth_client_a["email"] not in m_auth.text
    assert auth_client_a["user_id"] not in m_auth.text

    # Verify built-in PROCESS_COLLECTOR is registered (emits process_cpu_seconds_total &
    # process_resident_memory_bytes on Linux/Render without duplicate custom metrics)
    assert PROCESS_COLLECTOR in REGISTRY._collector_to_names


def test_login_immediately_records_active_user(auth_client_a, test_run_id: str, monkeypatch):
    from app.services import monitoring_service

    with monitoring_service._active_users_lock:
        monitoring_service._active_users.clear()
    monitoring_service.refresh_active_users()

    test_token = "unit-test-metrics-token-placeholder"
    monkeypatch.setattr(settings, "prometheus_metrics_token", test_token)
    auth_headers = {"Authorization": f"Bearer {test_token}"}

    # Ensure second test user exists for multi-user test (cleaned up by module fixture)
    email_b = f"pytest_user_b_{test_run_id}@example.com"
    pw_b = "SecondUserStrong!2"

    with TestClient(app) as c_a1, TestClient(app) as c_a2, TestClient(app) as c_b:
        c_b.post("/auth/signup", json={"email": email_b, "password": pw_b, "confirm_password": pw_b})

        # Failed login must NOT increment spra_active_users
        bad = c_a1.post(
            "/auth/login",
            json={"email": auth_client_a["email"], "password": "WrongPassword!99"},
        )
        assert bad.status_code == 401
        m_after_fail = c_a1.get("/metrics", headers=auth_headers)
        assert m_after_fail.status_code == 200
        assert "spra_active_users 0.0" in m_after_fail.text

        # Successful login (User A session 1) immediately increments spra_active_users to 1
        ok_a1 = c_a1.post(
            "/auth/login",
            json={"email": auth_client_a["email"], "password": auth_client_a["password"]},
        )
        assert ok_a1.status_code == 200
        m_a1 = c_a1.get("/metrics", headers=auth_headers)
        assert m_a1.status_code == 200
        assert "spra_active_users 1.0" in m_a1.text

        # Second session for the SAME user keeps unique active user count at 1
        ok_a2 = c_a2.post(
            "/auth/login",
            json={"email": auth_client_a["email"], "password": auth_client_a["password"]},
        )
        assert ok_a2.status_code == 200
        m_a2 = c_a2.get("/metrics", headers=auth_headers)
        assert "spra_active_users 1.0" in m_a2.text

        # Second distinct user logging in increments count to 2
        ok_b = c_b.post("/auth/login", json={"email": email_b, "password": pw_b})
        assert ok_b.status_code == 200
        m_b = c_b.get("/metrics", headers=auth_headers)
        assert "spra_active_users 2.0" in m_b.text

        # Logging out User A session 1 must NOT remove User A session 2 (count stays 2)
        assert c_a1.post("/auth/logout").status_code == 200
        m_after_a1_out = c_a2.get("/metrics", headers=auth_headers)
        assert "spra_active_users 2.0" in m_after_a1_out.text

        # Repeated logout on already-logged-out session is a safe no-op
        assert c_a1.post("/auth/logout").status_code == 200
        assert "spra_active_users 2.0" in c_a2.get("/metrics", headers=auth_headers).text

        # Logging out User A session 2 immediately decrements count to 1
        assert c_a2.post("/auth/logout").status_code == 200
        assert "spra_active_users 1.0" in c_b.get("/metrics", headers=auth_headers).text

        # Logging out User B immediately decrements count to 0
        assert c_b.post("/auth/logout").status_code == 200
        m_final = c_b.get("/metrics", headers=auth_headers)
        assert "spra_active_users 0.0" in m_final.text

        # Verify zero PII, user IDs, or tokens appear in /metrics
        assert [ln for ln in m_final.text.splitlines() if ln.startswith("spra_active_users")] == ["spra_active_users 0.0"]
        assert auth_client_a["email"] not in m_final.text
        assert auth_client_a["user_id"] not in m_final.text
        assert email_b not in m_final.text
