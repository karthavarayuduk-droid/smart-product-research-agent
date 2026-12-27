"""Weighted product comparison, review sentiment analysis, and report generation logic."""

from __future__ import annotations

import re
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple

from app.models import NOT_AVAILABLE, FeatureWeights

POSITIVE_WORDS = {
    "great", "excellent", "amazing", "fantastic", "love", "loved", "solid", "smooth",
    "fast", "lightweight", "comfortable", "sharp", "vivid", "quiet", "reliable",
    "durable", "tough", "long", "good", "best", "accurate", "clear", "affordable",
    "value", "easy", "crisp", "responsive", "impressive", "sturdy", "happy",
}
NEGATIVE_WORDS = {
    "bad", "poor", "slow", "lag", "laggy", "heavy", "loud", "noisy", "hot", "warm",
    "short", "drains", "expensive", "pricey", "disappointed", "struggles", "weak",
    "plastic", "dim", "glare", "bulky", "drops", "average", "limits", "limited",
    "worse", "worst", "broken", "issue", "problem", "wish", "unfortunately", "no",
}

USE_CASE_WEIGHT_PRESETS: Dict[str, Dict[str, float]] = {
    "general": {"price": 25, "performance": 25, "battery_life": 20, "durability": 15, "features": 15},
    "student": {"price": 35, "performance": 20, "battery_life": 25, "durability": 10, "features": 10},
    "professional": {"price": 15, "performance": 30, "battery_life": 25, "durability": 20, "features": 10},
    "gamer": {"price": 15, "performance": 45, "battery_life": 10, "durability": 10, "features": 20},
}

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "are", "was", "but", "not", "very",
    "from", "have", "has", "its", "can", "you", "your", "out", "all", "into", "when",
    "while", "over", "also", "more", "than", "too", "only", "still", "really", "super",
}


def _extract_hours(text: Optional[str]) -> Optional[float]:
    if not text:
        return None
    match = re.search(r"(\d+(?:\.\d+)?)\s*(?:hour|hr|hrs|hours)", str(text).lower())
    if not match:
        return None
    return float(match.group(1))


def _text_score(text: Optional[str], strong_words: List[str], weak_words: List[str]) -> Optional[float]:
    if not text or text == NOT_AVAILABLE:
        return None
    lower = text.lower()
    score = 6.0
    for w in strong_words:
        if w in lower:
            score += 0.9
    for w in weak_words:
        if w in lower:
            score -= 0.9
    return round(max(1.0, min(10.0, score)), 2)


def analyze_reviews(reviews: List[str], product_name: str = "Product") -> Dict[str, Any]:
    """Classify reviews into positive, negative, neutral, and extract common themes."""
    positive: List[str] = []
    negative: List[str] = []
    neutral: List[str] = []
    pos_terms: Counter[str] = Counter()
    neg_terms: Counter[str] = Counter()

    if not reviews:
        return {
            "product_name": product_name,
            "total_reviews": 0,
            "positive": [],
            "negative": [],
            "neutral": [],
            "positive_count": 0,
            "negative_count": 0,
            "neutral_count": 0,
            "sentiment_score": None,
            "overall_sentiment": NOT_AVAILABLE,
            "frequent_advantages": [],
            "frequent_limitations": [],
        }

    for review in reviews:
        text = str(review).strip()
        if not text:
            continue
        tokens = re.findall(r"[a-z]+", text.lower())
        p_hits = sum(1 for t in tokens if t in POSITIVE_WORDS)
        n_hits = sum(1 for t in tokens if t in NEGATIVE_WORDS)

        if p_hits > n_hits:
            positive.append(text)
            for t in tokens:
                if t in POSITIVE_WORDS:
                    pos_terms[t] += 1
        elif n_hits > p_hits:
            negative.append(text)
            for t in tokens:
                if t in NEGATIVE_WORDS:
                    neg_terms[t] += 1
        else:
            neutral.append(text)
            for t in tokens:
                if t in POSITIVE_WORDS:
                    pos_terms[t] += 1
                elif t in NEGATIVE_WORDS:
                    neg_terms[t] += 1

    total = len(positive) + len(negative) + len(neutral)
    if total == 0:
        return {
            "product_name": product_name,
            "total_reviews": 0,
            "positive": [],
            "negative": [],
            "neutral": [],
            "positive_count": 0,
            "negative_count": 0,
            "neutral_count": 0,
            "sentiment_score": None,
            "overall_sentiment": NOT_AVAILABLE,
            "frequent_advantages": [],
            "frequent_limitations": [],
        }

    # Score from 0 to 100
    raw_score = ((len(positive) * 1.0) + (len(neutral) * 0.5)) / total
    sentiment_score = round(raw_score * 100, 1)
    if sentiment_score >= 65:
        label = "Positive"
    elif sentiment_score >= 40:
        label = "Mixed / Neutral"
    else:
        label = "Negative"

    # Extract readable advantage/limitation snippets directly from reviews
    freq_adv = [w.capitalize() for w, _ in pos_terms.most_common(5)]
    freq_lim = [w.capitalize() for w, _ in neg_terms.most_common(5)]

    return {
        "product_name": product_name,
        "total_reviews": total,
        "positive": positive,
        "negative": negative,
        "neutral": neutral,
        "positive_count": len(positive),
        "negative_count": len(negative),
        "neutral_count": len(neutral),
        "sentiment_score": sentiment_score,
        "overall_sentiment": label,
        "frequent_advantages": freq_adv,
        "frequent_limitations": freq_lim,
    }


def _compute_factor_scores(
    product: Dict[str, Any],
    price_range: Tuple[Optional[float], Optional[float]],
    budget: Optional[float] = None,
) -> Tuple[Dict[str, Optional[float]], List[str]]:
    """Compute factual 0-10 factor scores strictly from available product fields."""
    explicit = product.get("scores") or {}
    notes: List[str] = []

    # 1. Price score (higher score = better value / fits budget)
    price_score: Optional[float] = explicit.get("price")
    price_val = product.get("price")
    if price_score is None and price_val is not None:
        min_p, max_p = price_range
        if min_p is not None and max_p is not None and max_p > min_p:
            ratio = (price_val - min_p) / (max_p - min_p)
            price_score = round(10.0 - ratio * 6.5, 2)
        else:
            price_score = 7.5
        if budget is not None:
            if price_val <= budget:
                price_score = min(10.0, round(price_score + 0.8, 2))
            else:
                over_ratio = min(1.0, (price_val - budget) / max(budget, 1.0))
                price_score = max(1.0, round(price_score - over_ratio * 4.5, 2))
                notes.append(f"Price (${price_val:,.2f}) exceeds stated budget (${budget:,.2f}).")
    elif price_val is None:
        notes.append("Price information not available.")

    # 2. Performance score
    perf_score: Optional[float] = explicit.get("performance")
    if perf_score is None:
        perf_text = " ".join(
            str(x)
            for x in [
                product.get("performance") or "",
                (product.get("specifications") or {}).get("GPU", ""),
                (product.get("specifications") or {}).get("RAM", ""),
                (product.get("specifications") or {}).get("Processor", ""),
            ]
            if x
        )
        perf_score = _text_score(
            perf_text if perf_text.strip() else None,
            ["excellent", "strong", "high-end", "rtx", "ultra 7", "ryzen 7", "32 gb", "smooth", "fast", "quiet", "165hz", "120hz"],
            ["slow", "lag", "not ideal", "8 gb", "integrated", "limits", "struggles"],
        )
        if perf_score is None:
            notes.append("Performance information not available.")

    # 3. Battery life score
    battery_score: Optional[float] = explicit.get("battery_life")
    if battery_score is None:
        hours = _extract_hours(product.get("battery_life"))
        if hours is not None:
            # Cap normalization around 35h for headphones, 16h for laptops
            cap = 35.0 if "headphone" in str(product.get("category", "")).lower() or hours > 20 else 16.0
            battery_score = round(max(1.5, min(10.0, (hours / cap) * 10.0)), 2)
        elif product.get("battery_life"):
            battery_score = _text_score(
                product.get("battery_life"),
                ["all-day", "long", "fast", "14", "15", "35", "50"],
                ["short", "drains", "5 hours", "1.5 hours"],
            )
        else:
            notes.append("Battery life information not available.")

    # 4. Durability score
    durability_score: Optional[float] = explicit.get("durability")
    if durability_score is None:
        durability_score = _text_score(
            product.get("durability"),
            ["mil-std", "aluminum", "carbon", "magnesium", "steel", "reinforced", "ipx", "spill", "water", "sturdy"],
            ["plastic", "fragile", "less premium", "no ipx"],
        )
        if durability_score is None:
            notes.append("Durability information not available.")

    # 5. Features score
    features_score: Optional[float] = explicit.get("features")
    if features_score is None:
        feats = product.get("features") or []
        specs = product.get("specifications") or {}
        if feats or specs:
            features_score = round(min(10.0, 4.0 + len(feats) * 0.9 + len(specs) * 0.2), 2)
        else:
            notes.append("Feature details not available.")

    return {
        "price": price_score,
        "performance": perf_score,
        "battery_life": battery_score,
        "durability": durability_score,
        "features": features_score,
    }, notes


def _detect_conflicts_and_differences(products: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Highlight spec/price differences, missing fields, and potential conflicts."""
    all_spec_keys = sorted(
        {k for p in products for k in (p.get("specifications") or {}).keys()}
    )
    spec_differences: List[Dict[str, Any]] = []
    for key in all_spec_keys:
        values = {
            p["id"]: (p.get("specifications") or {}).get(key, NOT_AVAILABLE)
            for p in products
        }
        unique_vals = {str(v) for v in values.values()}
        spec_differences.append(
            {
                "attribute": key,
                "values": values,
                "differs": len(unique_vals) > 1,
            }
        )

    missing_data: Dict[str, List[str]] = {}
    conflicts: List[str] = []

    categories = {str(p.get("category") or "General") for p in products}
    if len(categories) > 1:
        conflicts.append(
            f"Comparing products across different categories ({', '.join(sorted(categories))}); scores should be interpreted carefully."
        )

    currencies = {str(p.get("currency") or "USD") for p in products if p.get("price") is not None}
    if len(currencies) > 1:
        conflicts.append(
            f"Conflicting currencies detected ({', '.join(sorted(currencies))}); prices are not normalized across currencies."
        )

    for p in products:
        pid = p["id"]
        missing = p.get("missing_fields") or []
        if missing:
            missing_data[pid] = missing
        # Check conflict: listing rating vs sentiment from customer reviews
        review_analysis = analyze_reviews(p.get("reviews") or [], p.get("name", ""))
        if p.get("rating") is not None and review_analysis["sentiment_score"] is not None:
            if p["rating"] >= 4.2 and review_analysis["sentiment_score"] < 40:
                conflicts.append(
                    f"{p['name']}: High listed rating ({p['rating']}/5) contrasts with mostly negative review text ({review_analysis['sentiment_score']}% positive)."
                )
            elif p["rating"] <= 2.8 and review_analysis["sentiment_score"] >= 70:
                conflicts.append(
                    f"{p['name']}: Low listed rating ({p['rating']}/5) contrasts with mostly positive review text ({review_analysis['sentiment_score']}% positive)."
                )

    return {
        "spec_matrix": spec_differences,
        "missing_data": missing_data,
        "conflicts": conflicts,
    }


def compare_products(
    products: List[Dict[str, Any]],
    weights: FeatureWeights,
    budget: Optional[float] = None,
    use_case: str = "general",
    required_features: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Build a complete weighted side-by-side comparison and factual recommendation."""
    norm_w = weights.normalized()
    req_feats = [f.strip().lower() for f in (required_features or []) if f.strip()]

    prices = [float(p["price"]) for p in products if p.get("price") is not None]
    price_range = (min(prices), max(prices)) if prices else (None, None)

    evaluated: List[Dict[str, Any]] = []
    review_summaries: Dict[str, Dict[str, Any]] = {}

    for p in products:
        factors, notes = _compute_factor_scores(p, price_range, budget)
        review_sum = analyze_reviews(p.get("reviews") or [], p.get("name", ""))
        review_summaries[p["id"]] = review_sum

        weighted_sum = 0.0
        available_weight = 0.0
        for key, w in norm_w.items():
            val = factors.get(key)
            if val is not None:
                weighted_sum += val * w
                available_weight += w

        base_score = (weighted_sum / available_weight) if available_weight > 0 else 0.0

        # Adjust slightly for explicit required features match
        p_feat_blob = " ".join(
            [
                " ".join(p.get("features") or []),
                " ".join(f"{k} {v}" for k, v in (p.get("specifications") or {}).items()),
                p.get("description") or "",
            ]
        ).lower()
        matched_reqs = [rf for rf in req_feats if rf in p_feat_blob]
        missing_reqs = [rf for rf in req_feats if rf not in p_feat_blob]
        if req_feats:
            req_bonus = (len(matched_reqs) / len(req_feats)) * 0.8 - (len(missing_reqs) / len(req_feats)) * 0.5
            base_score = max(0.0, min(10.0, base_score + req_bonus))

        final_score = round(base_score, 2)
        within_budget = (
            True
            if (budget is None or p.get("price") is None)
            else (float(p["price"]) <= budget)
        )

        # Data completeness note
        data_coverage = round(available_weight * 100, 1)

        evaluated.append(
            {
                "product": p,
                "factor_scores": factors,
                "weighted_score": final_score,
                "data_coverage_pct": data_coverage,
                "within_budget": within_budget,
                "matched_required_features": matched_reqs,
                "missing_required_features": missing_reqs,
                "review_summary": review_sum,
                "notes": notes,
            }
        )

    evaluated.sort(key=lambda x: x["weighted_score"], reverse=True)
    winner = evaluated[0] if evaluated else None
    diff_info = _detect_conflicts_and_differences(products)

    # Highlight core column differences
    column_diffs = {
        "price": len({p.get("price") for p in products}) > 1,
        "brand": len({p.get("brand") for p in products}) > 1,
        "battery_life": len({p.get("battery_life") for p in products}) > 1,
        "durability": len({p.get("durability") for p in products}) > 1,
        "performance": len({p.get("performance") for p in products}) > 1,
    }

    # Build deterministic factual recommendation summary (enhanced by Groq in ai_service when available)
    rec = _build_factual_recommendation(winner, evaluated, norm_w, budget, use_case, req_feats)

    return {
        "weights_raw": weights.model_dump(),
        "weights_normalized": norm_w,
        "budget": budget,
        "use_case": use_case,
        "required_features": required_features or [],
        "rankings": evaluated,
        "column_differences": column_diffs,
        "spec_matrix": diff_info["spec_matrix"],
        "missing_data": diff_info["missing_data"],
        "conflicts": diff_info["conflicts"],
        "review_summaries": review_summaries,
        "recommendation": rec,
    }


def _build_factual_recommendation(
    winner: Optional[Dict[str, Any]],
    evaluated: List[Dict[str, Any]],
    norm_w: Dict[str, float],
    budget: Optional[float],
    use_case: str,
    req_feats: List[str],
) -> Dict[str, Any]:
    if not winner:
        return {
            "recommended_product_id": None,
            "recommended_product_name": NOT_AVAILABLE,
            "score": 0.0,
            "reasons": ["Insufficient product data to generate a recommendation."],
            "limitations": [],
            "summary": "Please select at least two products with available information.",
            "generated_by": "weighted-scoring-engine",
        }

    p = winner["product"]
    top_weight_keys = sorted(norm_w.items(), key=lambda kv: kv[1], reverse=True)[:2]
    top_weight_labels = ", ".join(f"{k.replace('_', ' ')} ({int(v * 100)}%)" for k, v in top_weight_keys)

    reasons: List[str] = [
        f"Achieved the highest weighted score of {winner['weighted_score']}/10 based on your priorities ({top_weight_labels})."
    ]
    if budget is not None and p.get("price") is not None:
        if p["price"] <= budget:
            reasons.append(f"Fits within your budget (${p['price']:,.2f} vs. ${budget:,.2f} budget).")
        else:
            reasons.append(f"Exceeds your target budget (${p['price']:,.2f} vs. ${budget:,.2f}), but leads overall on weighted criteria.")
    if use_case and use_case != "general":
        reasons.append(f"Best aligned among compared options for a {use_case} profile.")
    if winner["matched_required_features"]:
        reasons.append(f"Matches required features: {', '.join(winner['matched_required_features'])}.")
    if winner["review_summary"]["overall_sentiment"] != NOT_AVAILABLE:
        rs = winner["review_summary"]
        reasons.append(
            f"Customer feedback sentiment is {rs['overall_sentiment']} ({rs['sentiment_score']}% positive across {rs['total_reviews']} reviews)."
        )
    if p.get("advantages"):
        reasons.append(f"Key listed strengths: {', '.join(p['advantages'][:3])}.")

    limitations: List[str] = []
    if p.get("disadvantages"):
        limitations.extend(p["disadvantages"][:3])
    if winner["missing_required_features"]:
        limitations.append(
            f"Does not list required feature(s): {', '.join(winner['missing_required_features'])}."
        )
    if winner["notes"]:
        limitations.extend(winner["notes"][:3])
    if winner["data_coverage_pct"] < 100:
        limitations.append(
            f"Weighted score covers {winner['data_coverage_pct']}% of factors because some attributes are unavailable."
        )

    runner_up_text = ""
    if len(evaluated) > 1:
        ru = evaluated[1]
        runner_up_text = (
            f" Runner-up: {ru['product']['name']} ({ru['weighted_score']}/10)."
        )

    summary = (
        f"{p['name']} is recommended for {use_case} use with a weighted score of "
        f"{winner['weighted_score']}/10.{runner_up_text}"
    )

    return {
        "recommended_product_id": p["id"],
        "recommended_product_name": p["name"],
        "score": winner["weighted_score"],
        "reasons": reasons,
        "limitations": limitations or ["No major limitations recorded in available data."],
        "summary": summary,
        "generated_by": "weighted-scoring-engine",
    }


def render_report_markdown(report: Dict[str, Any]) -> str:
    """Render a structured research report dict as downloadable Markdown."""
    budget_val = report.get("budget")
    budget_text = f"${budget_val:,.2f}" if budget_val is not None else "Not specified"
    lines: List[str] = [
        f"# {report.get('title', 'Product Research Report')}",
        "",
        f"- **Generated At:** {report.get('created_at', NOT_AVAILABLE)}",
        f"- **Use Case:** {report.get('use_case', 'general').title()}",
        f"- **Budget:** {budget_text}",
        f"- **Products Compared:** {len(report.get('products', []))}",
        "",
        "## 1. Research Overview",
        report.get("overview", ""),
        "",
        "## 2. Weighted Scoring Criteria",
    ]
    for k, v in (report.get("weights_normalized") or {}).items():
        lines.append(f"- **{k.replace('_', ' ').title()}:** {round(v * 100, 1)}%")

    lines.extend(["", "## 3. Comparison Table", ""])
    rankings = report.get("rankings") or []
    header = "| Product | Brand | Price | Weighted Score | Sentiment | Data Source |"
    sep = "| --- | --- | --- | --- | --- | --- |"
    lines.extend([header, sep])
    for item in rankings:
        p = item["product"]
        price_str = f"${p['price']:,.2f} {p.get('currency', 'USD')}" if p.get("price") is not None else NOT_AVAILABLE
        sent = item["review_summary"].get("overall_sentiment", NOT_AVAILABLE)
        lines.append(
            f"| {p['name']} | {p.get('brand') or NOT_AVAILABLE} | {price_str} | {item['weighted_score']}/10 | {sent} | {p.get('source', NOT_AVAILABLE)} |"
        )

    lines.extend(["", "## 4. Product Specifications, Pros & Cons", ""])
    for item in rankings:
        p = item["product"]
        lines.append(f"### {p['name']}")
        specs = p.get("specifications") or {}
        if specs:
            for sk, sv in specs.items():
                lines.append(f"- **{sk}:** {sv}")
        else:
            lines.append(f"- Specifications: {NOT_AVAILABLE}")
        lines.append(f"- **Performance:** {p.get('performance') or NOT_AVAILABLE}")
        lines.append(f"- **Battery Life:** {p.get('battery_life') or NOT_AVAILABLE}")
        lines.append(f"- **Durability:** {p.get('durability') or NOT_AVAILABLE}")
        lines.append(f"- **Advantages:** {', '.join(p.get('advantages') or []) or NOT_AVAILABLE}")
        lines.append(f"- **Disadvantages:** {', '.join(p.get('disadvantages') or []) or NOT_AVAILABLE}")
        rs = item["review_summary"]
        lines.append(
            f"- **Review Sentiment:** {rs['overall_sentiment']} "
            f"(Positive: {rs['positive_count']}, Neutral: {rs['neutral_count']}, Negative: {rs['negative_count']})"
        )
        lines.append("")

    rec = report.get("recommendation") or {}
    lines.extend(
        [
            "## 5. Final AI Recommendation",
            f"**Recommended Product:** {rec.get('recommended_product_name', NOT_AVAILABLE)} ({rec.get('score', 0)}/10)",
            "",
            rec.get("summary", ""),
            "",
            "**Supporting Reasons:**",
        ]
    )
    for r in rec.get("reasons") or []:
        lines.append(f"- {r}")
    lines.extend(["", "**Limitations & Considerations:**"])
    for lim in rec.get("limitations") or []:
        lines.append(f"- {lim}")

    conflicts = report.get("conflicts") or []
    if conflicts:
        lines.extend(["", "## 6. Missing or Conflicting Information"])
        for c in conflicts:
            lines.append(f"- {c}")

    return "\n".join(lines) + "\n"
