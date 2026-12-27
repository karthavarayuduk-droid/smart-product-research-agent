# Smart Product Research and Comparison Agent

An AI-powered full-stack web application that helps users research, compare, analyze customer reviews, and select products based on budget, intended usage, required features, and customizable feature importance weights.

## Features Implemented

- **Dashboard**: Overview metrics (products researched, comparisons completed, research reports, indexed vectors), recently compared products, recent research activity, quick access buttons, and live service status indicators.
- **Product Research**: Accept inputs via **product name**, **product URL** (respects access restrictions and never bypasses logins, paywalls, or anti-bot checks), **natural-language requirements**, **manual product entry**, or **CSV/JSON dataset uploads**.
- **Product Comparison**: Side-by-side comparison table covering price, brand, specifications, features, performance, battery life, durability, advantages, disadvantages, and customer review sentiment — with automatic **difference highlighting**, **missing/conflicting info detection**, and **weighted scoring sliders**.
- **Review Analysis**: Classifies customer reviews into positive, neutral, and negative feedback, extracts frequently mentioned advantages and limitations, and calculates overall sentiment scores. Supports both stored products and custom pasted reviews.
- **AI Recommendation**: Personalized recommendations for **Student**, **Professional**, **Gamer**, and **General** profiles based on budget, required features, weighted criteria, and customer sentiment. Explains both supporting reasons and limitations. Never automatically selects the cheapest option.
- **AI Research Chat**: Floating grounded chat assistant backed by semantic vector search (FAISS) and Groq Cloud API. Never invents prices, specs, or reviews — missing attributes display `"Information not available"`.
- **Comparison History**: Saved comparisons persisted in MongoDB (with transparent in-memory demo fallback if MongoDB is unreachable). View, reopen, generate reports, or delete saved comparisons.
- **Research Reports**: Generate structured reports with overview, weighted comparison table, specifications, review analysis, conflicts, and AI recommendation. Download as **Markdown (`.md`)**, **JSON (`.json`)**, or **Print / PDF**.
- **Monitoring & Observability**: Prometheus metrics endpoint (`/metrics`), optional Langfuse LLM tracing, and a ready-to-import Grafana dashboard (`monitoring/grafana/dashboard.json`).

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend (Vercel)** | React.js, Vite, Tailwind CSS, Lucide Icons |
| **Backend (Render)** | Python, FastAPI, REST APIs |
| **AI / LLM** | Groq Cloud API (`openai/gpt-oss-120b`) |
| **Embeddings** | Hugging Face Sentence Transformers (`all-MiniLM-L6-v2`) |
| **Vector Search** | FAISS (`IndexFlatIP`) |
| **Database** | MongoDB (`pymongo`) |
| **Monitoring** | Langfuse, Prometheus, Grafana |
| **Testing** | Pytest + FastAPI TestClient, Vitest + React Testing Library |
| **Version Control** | Git & GitHub |

> **Graceful Demo / Fallback Mode:** If `GROQ_API_KEY`, `MONGODB_URI`, or `LANGFUSE_*` credentials are not configured locally (or if heavy ML wheels like `faiss-cpu`/`sentence-transformers` are unavailable on Python 3.14), the app runs smoothly with transparent fallback modes clearly displayed in the UI and `/health` endpoint. On Render (`PYTHON_VERSION=3.12.7`), the full `sentence-transformers` + `faiss-cpu` stack installs automatically.

## Project Folder Structure

```text
smart-product-research-agent/
├── .env.example
├── .gitignore
├── README.md
├── render.yaml                     # Render backend deployment blueprint
├── vercel.json                     # Vercel frontend deployment config
├── monitoring/
│   ├── prometheus.yml              # Prometheus scrape config
│   └── grafana/
│       └── dashboard.json          # Grafana dashboard definition
├── backend/
│   ├── requirements.txt
│   ├── pytest.ini
│   ├── app/
│   │   ├── main.py                 # FastAPI app & REST endpoints
│   │   ├── config.py               # Environment settings
│   │   ├── models.py               # Pydantic schemas
│   │   ├── data/
│   │   │   └── sample_products.json
│   │   └── services/
│   │       ├── db_service.py       # MongoDB + demo fallback
│   │       ├── embedding_service.py# Hugging Face Sentence Transformers
│   │       ├── faiss_service.py    # FAISS vector search
│   │       ├── ai_service.py       # Groq Cloud API + factual grounding
│   │       ├── scraper_service.py  # Safe URL metadata reader
│   │       ├── comparison_service.py# Weighted scoring, reviews, reports
│   │       └── monitoring_service.py# Prometheus & Langfuse integration
│   └── tests/
│       └── test_api.py             # Pytest + FastAPI TestClient tests
└── frontend/
    ├── package.json
    ├── vite.config.js
    ├── vitest.config.js
    ├── tailwind.config.js
    ├── vercel.json
    ├── index.html
    └── src/
        ├── App.jsx
        ├── index.css
        ├── api/client.js           # REST API client
        ├── components/
        │   ├── Layout.jsx
        │   ├── StatusBadge.jsx
        │   ├── WeightSliders.jsx
        │   └── ChatWidget.jsx
        ├── pages/
        │   ├── Dashboard.jsx
        │   ├── ProductResearch.jsx
        │   ├── ProductComparison.jsx
        │   ├── ReviewAnalysis.jsx
        │   ├── AIRecommendation.jsx
        │   ├── ComparisonHistory.jsx
        │   └── ResearchReport.jsx
        └── tests/
            ├── setup.js
            └── App.test.jsx        # Vitest + React Testing Library tests
```

## Key Backend API Endpoints

- `GET /health` — Backend status and component readiness (MongoDB, Groq, Embeddings, FAISS, Monitoring)
- `POST /upload` — Upload CSV or JSON product datasets (validate, embed, store in MongoDB, index in FAISS)
- `POST /chat` — Natural-language product Q&A using FAISS retrieval + Groq Cloud LLM
- `POST /research` — Research products by name, URL, or natural-language requirements
- `GET /products`, `POST /products`, `DELETE /products/{id}` — Product catalog management
- `POST /compare` — Weighted side-by-side comparison & history saving
- `GET /history`, `GET /history/{id}`, `DELETE /history/{id}` — Saved comparison history
- `POST /reviews/analyze` — Customer review sentiment & theme analysis
- `POST /recommendations` — Budget- and use-case-based AI recommendations
- `POST /reports/generate`, `GET /reports`, `GET /reports/{id}/download?format=markdown|json` — Research reports
- `GET /dashboard` — Aggregate dashboard statistics
- `GET /metrics` — Prometheus metrics endpoint

## Environment Variables

Copy `.env.example` to `.env` and fill in your credentials (never commit `.env` to GitHub):

| Variable | Description | Default |
| --- | --- | --- |
| `GROQ_API_KEY` | Groq Cloud API key for live LLM analysis | *(optional locally)* |
| `GROQ_MODEL` | Groq model name | `openai/gpt-oss-120b` |
| `EMBEDDING_MODEL` | Hugging Face Sentence Transformer model | `all-MiniLM-L6-v2` |
| `ENABLE_HF_EMBEDDINGS` | Enable downloading/loading HF embeddings | `true` |
| `MONGODB_URI` | MongoDB connection string (local or Atlas) | `mongodb://localhost:27017` |
| `MONGODB_DB_NAME` | MongoDB database name | `smart_product_research` |
| `LANGFUSE_PUBLIC_KEY` | Langfuse public key (optional) | *(empty)* |
| `LANGFUSE_SECRET_KEY` | Langfuse secret key (optional) | *(empty)* |
| `LANGFUSE_HOST` | Langfuse host URL | `https://cloud.langfuse.com` |
| `ENABLE_PROMETHEUS` | Expose `/metrics` for Prometheus | `true` |
| `CORS_ORIGINS` | Allowed frontend origins (comma-separated) | `http://localhost:5173` |
| `VITE_API_BASE_URL` | Backend URL used by the React frontend | `http://localhost:8000` |

## Run Locally

### 1. Start the Backend (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

- API docs (Swagger UI): `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`
- Prometheus metrics: `http://localhost:8000/metrics`

### 2. Start the Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### 3. Optional: Prometheus & Grafana Monitoring

1. Run Prometheus with `monitoring/prometheus.yml`:
   ```bash
   prometheus --config.file=monitoring/prometheus.yml
   ```
2. Open Grafana, add Prometheus (`http://localhost:9090`) as a data source, and import `monitoring/grafana/dashboard.json`.

## Testing

### Backend (Pytest + FastAPI TestClient)

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest
```

### Frontend (Vitest + React Testing Library)

```powershell
cd frontend
npm test
```

### Production Build Check

```powershell
cd frontend
npm run build
```

## Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit: Smart Product Research and Comparison Agent"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

## Deployment

### Deploy Backend on Render

1. Create a new **Web Service** on [Render](https://render.com) connected to your GitHub repository (or use `render.yaml` as a Blueprint).
2. Set **Root Directory** to `backend`.
3. **Build Command**: `pip install -r requirements.txt`
4. **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
5. Add environment variables: `PYTHON_VERSION=3.12.7`, `GROQ_API_KEY`, `MONGODB_URI` (from MongoDB Atlas), `CORS_ORIGINS` (your Vercel URL), and optional `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`.
6. Deploy and copy your live Render HTTPS URL (e.g., `https://smart-product-research-backend.onrender.com`).

### Deploy Frontend on Vercel

1. Import your GitHub repository in [Vercel](https://vercel.com).
2. Set **Root Directory** to `frontend`.
3. **Framework Preset**: `Vite` (`Build Command`: `npm run build`, `Output Directory`: `dist`).
4. Add environment variable: `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com`.
5. Deploy and update `CORS_ORIGINS` on Render to include your live Vercel HTTPS URL.
