"""Groq Cloud API service with strict factual grounding and Langfuse tracing."""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from app.config import settings
from app.models import NOT_AVAILABLE
from app.services.comparison_service import analyze_reviews
from app.services.monitoring_service import trace_ai_call

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are the Smart Product Research and Comparison Agent.
Your strict rules:
1. Base EVERY price, specification, feature, rating, and customer review claim ONLY on the provided product context.
2. NEVER invent, guess, or fabricate prices, specs, benchmarks, or customer reviews.
3. If a detail is missing from the provided context, explicitly write "Information not available".
4. Be concise, structured, and objective. Explain trade-offs clearly.
5. Never automatically pick the cheapest product — consider the user's budget, use case, and weighted feature priorities.
6. Acknowledge data sources and any missing or conflicting information."""


def _format_context(products: List[Dict[str, Any]]) -> str:
    if not products:
        return "No matching products found in the database."
    chunks: List[str] = []
    for i, p in enumerate(products, start=1):
        price = f"${p['price']:,.2f} {p.get('currency', 'USD')}" if p.get("price") is not None else NOT_AVAILABLE
        specs = ", ".join(f"{k}: {v}" for k, v in (p.get("specifications") or {}).items()) or NOT_AVAILABLE
        features = ", ".join(p.get("features") or []) or NOT_AVAILABLE
        pros = ", ".join(p.get("advantages") or []) or NOT_AVAILABLE
        cons = ", ".join(p.get("disadvantages") or []) or NOT_AVAILABLE
        reviews = " | ".join((p.get("reviews") or [])[:5]) or NOT_AVAILABLE
        chunks.append(
            f"[Product {i}] {p.get('name', NOT_AVAILABLE)} (Brand: {p.get('brand') or NOT_AVAILABLE}, "
            f"Category: {p.get('category') or NOT_AVAILABLE}, Source: {p.get('source', NOT_AVAILABLE)})\n"
            f"- Price: {price}\n"
            f"- Description: {p.get('description') or NOT_AVAILABLE}\n"
            f"- Specs: {specs}\n"
            f"- Features: {features}\n"
            f"- Performance: {p.get('performance') or NOT_AVAILABLE}\n"
            f"- Battery life: {p.get('battery_life') or NOT_AVAILABLE}\n"
            f"- Durability: {p.get('durability') or NOT_AVAILABLE}\n"
            f"- Advantages: {pros}\n"
            f"- Disadvantages: {cons}\n"
            f"- Reviews: {reviews}"
        )
    return "\n\n".join(chunks)


def _extract_usage_details(completion: Any) -> Optional[Dict[str, int]]:
    """Extract normalized token usage details from a Groq chat completion response."""
    usage = getattr(completion, "usage", None)
    if usage is None:
        return None
    details: Dict[str, int] = {}
    prompt_tokens = getattr(usage, "prompt_tokens", None)
    completion_tokens = getattr(usage, "completion_tokens", None)
    total_tokens = getattr(usage, "total_tokens", None)
    if prompt_tokens is not None:
        details["input"] = int(prompt_tokens)
    if completion_tokens is not None:
        details["output"] = int(completion_tokens)
    if total_tokens is not None:
        details["total"] = int(total_tokens)
    return details or None


class AIService:
    def __init__(self) -> None:
        self._client = None
        if settings.has_groq:
            try:
                from groq import Groq

                self._client = Groq(api_key=settings.groq_api_key)
                logger.info("Groq Cloud API client initialized (model=%s).", settings.groq_model)
            except Exception as exc:
                self._client = None
                logger.warning("Groq client initialization failed: %s", exc)

    def status(self) -> Dict[str, Any]:
        return {
            "provider": "groq-cloud" if self._client is not None else "factual-demo-fallback",
            "model": settings.groq_model,
            "configured": self._client is not None,
            "ready": True,
        }

    def generate_chat_response(
        self,
        user_message: str,
        retrieved_products: List[Dict[str, Any]],
        budget: Optional[float] = None,
        use_case: Optional[str] = None,
        weights: Optional[Dict[str, float]] = None,
    ) -> Dict[str, Any]:
        context_text = _format_context(retrieved_products)
        pref_lines = []
        if budget is not None:
            pref_lines.append(f"Budget: ${budget:,.2f}")
        if use_case:
            pref_lines.append(f"Intended use case: {use_case}")
        if weights:
            pref_lines.append(
                "Feature weights: " + ", ".join(f"{k}: {round(v*100,1)}%" for k, v in weights.items())
            )
        prefs_text = "\n".join(pref_lines) if pref_lines else "None specified"

        user_prompt = (
            f"User Question / Requirements:\n{user_message}\n\n"
            f"User Preferences:\n{prefs_text}\n\n"
            f"Retrieved Product Context (ONLY factual source):\n{context_text}\n\n"
            "Provide a helpful, structured answer using bullet points where appropriate. "
            "Highlight missing information as 'Information not available'."
        )

        if self._client is not None:
            messages = [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ]
            model_params = {"temperature": 0.2, "max_tokens": 1500}
            with trace_ai_call(
                operation="chat_completion",
                provider=f"groq:{settings.groq_model}",
                model=settings.groq_model,
                model_parameters=model_params,
                prompt_input=messages,
                metadata={
                    "user_message": user_message,
                    "product_count": len(retrieved_products),
                    "use_case": use_case,
                    "budget": budget,
                },
            ) as span:
                try:
                    completion = self._client.chat.completions.create(
                        model=settings.groq_model,
                        messages=messages,
                        temperature=model_params["temperature"],
                        max_tokens=model_params["max_tokens"],
                    )
                    answer = completion.choices[0].message.content or ""
                    span["output"] = answer.strip()
                    span["usage_details"] = _extract_usage_details(completion)
                    return {
                        "answer": answer.strip(),
                        "provider": f"groq ({settings.groq_model})",
                        "mode": "live",
                    }
                except Exception as exc:
                    span["status"] = "error"
                    span["error"] = str(exc)
                    logger.warning("Groq API call failed (%s); using factual fallback.", exc)

        # Deterministic, strictly factual fallback when GROQ_API_KEY is not configured or unreachable
        fallback_answer = self._build_fallback_chat_answer(
            user_message, retrieved_products, budget, use_case
        )
        return {
            "answer": fallback_answer,
            "provider": "factual-demo-fallback (set GROQ_API_KEY for live Groq responses)",
            "mode": "demo",
        }

    def enhance_recommendation_text(
        self,
        comparison_result: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Use Groq Cloud API to refine the recommendation explanation while preserving factual scores."""
        rec = comparison_result["recommendation"]
        if self._client is None or not comparison_result.get("rankings"):
            return rec

        products = [r["product"] for r in comparison_result["rankings"]]
        score_lines = [
            f"- {r['product']['name']}: {r['weighted_score']}/10 (within_budget={r['within_budget']}, "
            f"price={r['product'].get('price', NOT_AVAILABLE)}, sentiment={r['review_summary']['overall_sentiment']})"
            for r in comparison_result["rankings"]
        ]
        user_prompt = (
            f"Use Case: {comparison_result.get('use_case')}\n"
            f"Budget: {comparison_result.get('budget')}\n"
            f"Normalized Weights: {comparison_result.get('weights_normalized')}\n"
            f"Weighted Rankings:\n" + "\n".join(score_lines) + "\n\n"
            f"Product Context:\n{_format_context(products)}\n\n"
            f"Write a clear 3-4 sentence executive recommendation explaining why "
            f"{rec['recommended_product_name']} ranks #1 and note its key limitations. "
            "Do NOT invent any specs, prices, or reviews."
        )

        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ]
        model_params = {"temperature": 0.2, "max_tokens": 700}
        with trace_ai_call(
            operation="recommendation_summary",
            provider=f"groq:{settings.groq_model}",
            model=settings.groq_model,
            model_parameters=model_params,
            prompt_input=messages,
            metadata={
                "recommended": rec["recommended_product_name"],
                "use_case": comparison_result.get("use_case"),
                "budget": comparison_result.get("budget"),
            },
        ) as span:
            try:
                completion = self._client.chat.completions.create(
                    model=settings.groq_model,
                    messages=messages,
                    temperature=model_params["temperature"],
                    max_tokens=model_params["max_tokens"],
                )
                text = (completion.choices[0].message.content or "").strip()
                span["usage_details"] = _extract_usage_details(completion)
                if text:
                    rec = {**rec, "summary": text, "generated_by": f"groq ({settings.groq_model})"}
                    span["output"] = text
            except Exception as exc:
                span["status"] = "error"
                span["error"] = str(exc)
                logger.warning("Groq recommendation enhancement failed: %s", exc)
        return rec

    def _build_fallback_chat_answer(
        self,
        user_message: str,
        products: List[Dict[str, Any]],
        budget: Optional[float],
        use_case: Optional[str],
    ) -> str:
        if not products:
            return (
                "No matching products were found in the database for your request. "
                "Try adding a product by name/URL or uploading a CSV/JSON dataset on the **Product Research** page."
            )

        lines: List[str] = [
            f"Based on the available product data for **\"{user_message}\"**"
            + (f" (Budget: ${budget:,.2f})" if budget is not None else "")
            + (f" (Use case: {use_case})" if use_case else "")
            + ":"
        ]
        lines.append("")

        for p in products[:4]:
            price_val = p.get("price")
            price_str = f"${price_val:,.2f} {p.get('currency', 'USD')}" if price_val is not None else NOT_AVAILABLE
            budget_note = ""
            if budget is not None and price_val is not None:
                budget_note = " *(within budget)*" if price_val <= budget else " *(over budget)*"
            rs = analyze_reviews(p.get("reviews") or [], p.get("name", ""))
            lines.append(f"### {p.get('name', NOT_AVAILABLE)} — {price_str}{budget_note}")
            lines.append(f"- **Brand / Category:** {p.get('brand') or NOT_AVAILABLE} / {p.get('category') or NOT_AVAILABLE}")
            lines.append(f"- **Performance:** {p.get('performance') or NOT_AVAILABLE}")
            lines.append(f"- **Battery Life:** {p.get('battery_life') or NOT_AVAILABLE}")
            lines.append(f"- **Advantages:** {', '.join(p.get('advantages') or []) or NOT_AVAILABLE}")
            lines.append(f"- **Limitations:** {', '.join(p.get('disadvantages') or []) or NOT_AVAILABLE}")
            lines.append(f"- **Customer Sentiment:** {rs['overall_sentiment']}" + (f" ({rs['sentiment_score']}% positive)" if rs['sentiment_score'] is not None else ""))
            lines.append(f"- **Source:** {p.get('source', NOT_AVAILABLE)}")
            lines.append("")

        lines.append(
            "> *Demo mode note:* Configure `GROQ_API_KEY` in `.env` to enable live Groq Cloud LLM reasoning. "
            "All details above come strictly from stored product records with no fabricated values."
        )
        return "\n".join(lines)


ai_service = AIService()
