"""Pydantic schemas for request validation and API responses."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

NOT_AVAILABLE = "Information not available"


class ProductScores(BaseModel):
    price: Optional[float] = Field(None, ge=0, le=10)
    performance: Optional[float] = Field(None, ge=0, le=10)
    battery_life: Optional[float] = Field(None, ge=0, le=10)
    durability: Optional[float] = Field(None, ge=0, le=10)
    features: Optional[float] = Field(None, ge=0, le=10)


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    brand: Optional[str] = None
    category: Optional[str] = "General"
    price: Optional[float] = Field(None, ge=0)
    currency: str = "USD"
    url: Optional[str] = None
    description: Optional[str] = None
    specifications: Dict[str, Any] = Field(default_factory=dict)
    features: List[str] = Field(default_factory=list)
    performance: Optional[str] = None
    durability: Optional[str] = None
    battery_life: Optional[str] = None
    advantages: List[str] = Field(default_factory=list)
    disadvantages: List[str] = Field(default_factory=list)
    reviews: List[str] = Field(default_factory=list)
    review_source_type: Optional[str] = None
    review_sources: List[Dict[str, Any]] = Field(default_factory=list)
    scores: Optional[ProductScores] = None
    source: str = "Manual Entry"
    rating: Optional[float] = Field(None, ge=0, le=5)


class ProductRecord(ProductCreate):
    id: str
    created_at: str
    updated_at: Optional[str] = None
    missing_fields: List[str] = Field(default_factory=list)
    is_sample: bool = False


class ResearchRequest(BaseModel):
    query: Optional[str] = None
    product_name: Optional[str] = None
    product_url: Optional[str] = None
    requirements: Optional[str] = None
    save_if_new: bool = True

    @field_validator("product_url")
    @classmethod
    def validate_url(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if not (v.startswith("http://") or v.startswith("https://")):
            raise ValueError("Product URL must start with http:// or https://")
        return v


class FeatureWeights(BaseModel):
    price: float = Field(30.0, ge=0, le=100)
    performance: float = Field(30.0, ge=0, le=100)
    battery_life: float = Field(20.0, ge=0, le=100)
    durability: float = Field(10.0, ge=0, le=100)
    features: float = Field(10.0, ge=0, le=100)

    def normalized(self) -> Dict[str, float]:
        raw = {
            "price": self.price,
            "performance": self.performance,
            "battery_life": self.battery_life,
            "durability": self.durability,
            "features": self.features,
        }
        total = sum(raw.values())
        if total <= 0:
            return {k: 0.2 for k in raw}
        return {k: round(v / total, 4) for k, v in raw.items()}


class CompareRequest(BaseModel):
    product_ids: List[str] = Field(..., min_length=2)
    weights: FeatureWeights = Field(default_factory=FeatureWeights)
    budget: Optional[float] = Field(None, ge=0)
    use_case: Literal["general", "student", "professional", "gamer"] = "general"
    required_features: List[str] = Field(default_factory=list)
    title: Optional[str] = None
    save_history: bool = True


class RecommendationRequest(BaseModel):
    product_ids: Optional[List[str]] = None
    budget: Optional[float] = Field(None, ge=0)
    use_case: Literal["general", "student", "professional", "gamer"] = "general"
    required_features: List[str] = Field(default_factory=list)
    requirements_text: Optional[str] = None
    weights: FeatureWeights = Field(default_factory=FeatureWeights)


class ReviewAnalysisRequest(BaseModel):
    product_ids: Optional[List[str]] = None
    custom_reviews: Optional[List[str]] = None
    product_name: Optional[str] = None


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    product_ids: Optional[List[str]] = None
    budget: Optional[float] = Field(None, ge=0)
    use_case: Optional[str] = None
    weights: Optional[FeatureWeights] = None
    top_k: int = Field(5, ge=1, le=20)


class ReportGenerateRequest(BaseModel):
    comparison_id: Optional[str] = None
    product_ids: Optional[List[str]] = None
    weights: FeatureWeights = Field(default_factory=FeatureWeights)
    budget: Optional[float] = Field(None, ge=0)
    use_case: Literal["general", "student", "professional", "gamer"] = "general"
    required_features: List[str] = Field(default_factory=list)
    title: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    timestamp: str
    components: Dict[str, Any]


# ------------------------------------------------------------------------------
# Authentication Models
# ------------------------------------------------------------------------------
class SignUpRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: Optional[str] = Field(None, min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class UserPublic(BaseModel):
    id: str
    email: str
    created_at: Optional[str] = None


class AuthResponse(BaseModel):
    user: UserPublic
    message: str
