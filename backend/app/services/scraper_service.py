"""Safe product URL metadata fetcher that strictly respects website access restrictions."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

BLOCKED_MARKERS = (
    "captcha",
    "verify you are human",
    "access denied",
    "robot check",
    "attention required",
    "cloudflare",
    "please enable javascript",
    "sign in to continue",
)


def _extract_json_ld_product(soup: BeautifulSoup) -> Optional[Dict[str, Any]]:
    for script in soup.find_all("script", type="application/ld+json"):
        raw = script.string or script.get_text() or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        candidates = data if isinstance(data, list) else [data]
        for item in candidates:
            if not isinstance(item, dict):
                continue
            item_type = str(item.get("@type", "")).lower()
            if "product" in item_type:
                return item
            if "@graph" in item and isinstance(item["@graph"], list):
                for node in item["@graph"]:
                    if isinstance(node, dict) and "product" in str(node.get("@type", "")).lower():
                        return node
    return None


def _parse_price(value: Any) -> Optional[float]:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) if value >= 0 else None
    text = str(value)
    match = re.search(r"(\d[\d,]*\.?\d*)", text)
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", ""))
    except ValueError:
        return None


async def fetch_product_metadata(url: str) -> Dict[str, Any]:
    """Attempt to read publicly available product metadata (OpenGraph / JSON-LD) from a URL.

    Never bypasses authentication, paywalls, rate limits, or anti-bot/CAPTCHA checks.
    Returns a structured status indicating whether live metadata was extracted or blocked.
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return {
            "success": False,
            "blocked": False,
            "reason": "Invalid URL format. Please provide an http:// or https:// product URL.",
            "product": None,
        }

    headers = {
        "User-Agent": "SmartProductResearchAgent/1.0 (+public-metadata-reader)",
        "Accept": "text/html,application/xhtml+xml",
    }

    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            resp = await client.get(url, headers=headers)
    except Exception as exc:
        return {
            "success": False,
            "blocked": False,
            "reason": (
                f"Could not retrieve live product information from {parsed.netloc} "
                f"({exc.__class__.__name__}). You can upload a CSV/JSON dataset or enter details manually."
            ),
            "product": None,
        }

    if resp.status_code in (401, 403, 429, 451):
        return {
            "success": False,
            "blocked": True,
            "reason": (
                f"Access restricted by {parsed.netloc} (HTTP {resp.status_code}). "
                "This app respects site restrictions and does not bypass login, paywalls, or anti-bot protections. "
                "Please upload a CSV/JSON dataset or add the product details manually."
            ),
            "product": None,
        }

    if resp.status_code >= 400:
        return {
            "success": False,
            "blocked": False,
            "reason": f"Page returned HTTP {resp.status_code}. Please enter product details manually or upload a dataset.",
            "product": None,
        }

    html = resp.text[:300_000]
    lower_sample = html[:20_000].lower()
    if any(marker in lower_sample for marker in BLOCKED_MARKERS):
        return {
            "success": False,
            "blocked": True,
            "reason": (
                f"{parsed.netloc} presented an anti-bot, CAPTCHA, or login gate. "
                "Access stopped automatically in accordance with site restrictions. "
                "Please upload a CSV/JSON dataset or enter product specifications manually."
            ),
            "product": None,
        }

    soup = BeautifulSoup(html, "html.parser")
    ld = _extract_json_ld_product(soup) or {}

    og_title = soup.find("meta", property="og:title")
    og_desc = soup.find("meta", property="og:description")
    meta_desc = soup.find("meta", attrs={"name": "description"})
    title_tag = soup.title.string.strip() if (soup.title and soup.title.string) else None

    name = (
        ld.get("name")
        or (og_title.get("content") if og_title else None)
        or title_tag
        or parsed.netloc
    )
    description = (
        ld.get("description")
        or (og_desc.get("content") if og_desc else None)
        or (meta_desc.get("content") if meta_desc else None)
    )

    brand_raw = ld.get("brand")
    brand = brand_raw.get("name") if isinstance(brand_raw, dict) else (str(brand_raw) if brand_raw else None)

    price = None
    currency = "USD"
    offers = ld.get("offers")
    if isinstance(offers, list) and offers:
        offers = offers[0]
    if isinstance(offers, dict):
        price = _parse_price(offers.get("price"))
        if offers.get("priceCurrency"):
            currency = str(offers["priceCurrency"])

    rating = None
    agg = ld.get("aggregateRating")
    if isinstance(agg, dict):
        try:
            rating = float(agg.get("ratingValue")) if agg.get("ratingValue") is not None else None
        except (TypeError, ValueError):
            rating = None

    reviews: List[str] = []
    ld_reviews = ld.get("review")
    if isinstance(ld_reviews, list):
        for r in ld_reviews[:10]:
            if isinstance(r, dict) and r.get("reviewBody"):
                reviews.append(str(r["reviewBody"]).strip())

    product_data = {
        "name": str(name).strip()[:200],
        "brand": brand.strip() if isinstance(brand, str) and brand.strip() else None,
        "category": str(ld.get("category") or "General"),
        "price": price,
        "currency": currency,
        "url": url,
        "description": str(description).strip()[:1000] if description else None,
        "specifications": {},
        "features": [],
        "performance": None,
        "durability": None,
        "battery_life": None,
        "advantages": [],
        "disadvantages": [],
        "reviews": reviews,
        "rating": rating if (rating is not None and 0 <= rating <= 5) else None,
        "source": f"Public URL Metadata ({parsed.netloc})",
    }

    return {
        "success": True,
        "blocked": False,
        "reason": f"Extracted publicly available metadata from {parsed.netloc}.",
        "product": product_data,
    }
