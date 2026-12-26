# AgriAssist (AgriTech) — AI Smart Farming & Direct-to-Consumer Platform

Full-stack agricultural platform connecting **farmers**, **spray/drone service providers**, and **consumers / B2B buyers**. Built with **React + TypeScript + Vite**, **Python FastAPI**, **MongoDB Atlas**, **Supabase (Auth/Realtime/Edge Functions)**, and **Groq LLM/Vision APIs**.

- **Live Frontend:** https://agritech-drab-three.vercel.app
- **Live Backend API Health:** https://agritech-l40h.onrender.com/health *(Render free tier; initial request may take 30–60s to wake from cold start)*

---

## Problem Statement

Smallholder farmers face delayed crop-disease guidance, unpredictable weather windows for pesticide spraying, difficulty scheduling mechanized spraying services, and fragmented direct-to-consumer trade. AgriAssist brings advisory tools, spray-service booking, weather alerts, and a marketplace workflow into a single role-based web portal with English and Telugu UI support.

---

## Architecture

```text
React 18 + TypeScript + Vite (Vercel)
   ├── Direct REST + WebSocket (/ws/db-events) ──► FastAPI Backend (Render: crop_guidance_ai)
   │                                                  ├── MongoDB Atlas (primary) + local SQLite/in-memory fallback
   │                                                  ├── Redis cache (optional; passthrough if unconfigured)
   │                                                  ├── Groq API (fertilizer chat, disease scan, explanations)
   │                                                  └── OpenWeather / geocoding + Brevo email alerts
   └── Supabase Client (optional/edge features) ──► Supabase (PostgreSQL migrations, Realtime delivery_tracking, Edge Functions)
```

---

## Verified Feature Status

This README intentionally distinguishes live/implemented functionality from seeded datasets and prototype stubs based on direct source-code and deployment inspection (Dec 2026):

| Feature | Status | Data Source / Implementation Notes |
|---|---|---|
| **Weather & Spray Suitability** | Working | `POST /api/weather` returns live forecast data & wind/rain spray guidance (verified on Render). Email alerts via `POST /api/weather/alert-email` require Brevo/SMTP credentials. |
| **AI Fertilizer & Soil Chatbot** | Working | `POST /api/fertilizer-chat` calls Groq (`qwen/qwen3.8-27b` with fallbacks) and returns live LLM answers. |
| **AI Crop Disease Scanner** | Partially Working | `CropScanner.tsx` calls `POST /api/crop-disease-scan` (and Supabase Edge Function `crop-disease-scan`). Primary path sends base64 image to Groq vision (`qwen/qwen3.8-27b`). **Limitation:** if vision fails, `edge_routes.py` falls back to a text-only prompt or hardcoded `"Leaf Blight & Spotting"` response rather than surfacing an error. |
| **Direct Marketplace, Bulk Orders & Order Management** | Working (Demo Data) | Generic FastAPI CRUD routes (`/api/{table}`) backed by MongoDB Atlas with role checks and WebSocket event broadcasts (`/ws/db-events`). Live DB currently holds seeded demo records (e.g., 3 crops). |
| **Drone & Spray Provider Booking Lifecycle** | Working (Demo Data) | `GET/POST /api/drone-bookings`, `PUT /api/drone-bookings/{id}/status`, `GET /api/spray-providers` (currently 2 seeded providers). |
| **Live Order Tracking Map** | Partially Working | `LiveTrackingMap.tsx` subscribes to Supabase Realtime (`delivery_tracking`) and fetches driving routes from OSRM (`router.project-osrm.org`). Progress bar calculation currently clamps around 30% when remaining distance >= 1 km. |
| **Crop Recommendations, Soil Analysis, Profit & Price Strategy** | Prototype / Stubbed | `crop_guidance_ai/main.py` checks for `.pkl` model files in `crop_guidance_ai/models/`, which are **not present in this repo**. Those 4 endpoints currently return hardcoded placeholder values (plus a real Groq explanation for recommendations). Trained `.pkl` artifacts exist only in an earlier project snapshot; integrating and validating them is on the roadmap. |
| **Market Prices & Historical Trends** | Seeded / Static Data | `GET /api/market_prices` (1,000 rows), `/api/historical_prices` (150 rows), `/api/market_trends` (5 rows), and `/api/demand_supply_index` (5 rows) return pre-seeded records (e.g., `2026-08-25` timestamps), **not** live scraped mandi feeds. |
| **MSP (Minimum Support Price) Insights** | Not Implemented | No MSP calculator or MSP data module exists in this repository. |
| **Government Schemes Directory** | Seeded / Static | `GET /api/government_schemes` returns 4 seeded records alongside static UI content in `GovtSchemes.tsx`. |
| **Voice Assistant & Telugu Localization** | Implemented (Client-Side) | Uses browser Web Speech API (`SpeechRecognition` / `SpeechSynthesis`) and an in-app English/Telugu dictionary (`useLanguage`). Browser support varies. |
| **Batch Traceability View** | Seeded / Demo | `GET /api/crop_traceability` currently returns 1 seeded record. |

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS, shadcn/ui (Radix UI), TanStack Query, Leaflet / React-Leaflet, Recharts, Vitest. *(Initial UI template scaffolded with Vite + shadcn/ui + `lovable-tagger`.)*
- **Backend (`crop_guidance_ai`):** Python 3.11+, FastAPI, Uvicorn, Pydantic, Motor (MongoDB async driver), SQLAlchemy/SQLite fallback, Redis (optional), bcrypt, PyJWT, Groq SDK, APScheduler, httpx, Pillow.
- **Database & Edge:** MongoDB Atlas, Supabase PostgreSQL (21 SQL migration files in `supabase/migrations/`), Supabase Edge Functions (`crop-disease-scan`, `fertilizer-chat`, `weather-api`).
- **Deployment:** Vercel (frontend, `vercel.json`), Render (backend, `render.yaml`).

---

## API Routes (Verified from Source)

| Area | Endpoints |
|---|---|
| Health & Metrics | `GET /health`, `GET /healthz`, `GET /readyz`, `GET /metrics` |
| Auth & Profile | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/profile`, `POST /api/auth/send-otp`, `POST /api/auth/verify-otp`, `POST /api/auth/reset-password` |
| Generic Data CRUD | `GET/POST/PUT/DELETE /api/{table}`, `GET /api/tables/{table}` *(allowlisted tables)* |
| Realtime | `WS /ws/db-events` |
| Weather & Alerts | `POST /api/weather`, `POST /api/weather/alert-email`, `POST /api/weather/automated-defense-scan`, `POST /api/weather/run-proactive-monitoring` |
| AI Advisory | `POST /api/fertilizer-chat`, `POST /api/crop-disease-scan`, `POST /api/crop-guidance/chat` |
| ML Stub Endpoints | `POST /api/crop-guidance/recommend`, `/soil-analysis`, `/profit-estimation`, `/market-strategy`, `/scan` *(see status table above)* |
| Spray Booking | `GET /api/spray-providers`, `GET/POST /api/drone-bookings`, `GET /api/drone-bookings/{booking_id}`, `PUT /api/drone-bookings/{booking_id}/status` |

---

## Local Setup

### Prerequisites
- **Node.js** 18+ and npm
- **Python** 3.11+
- Optional: MongoDB Atlas URI, Groq API key, OpenWeatherMap API key, Supabase project credentials

### 1. Clone the repository
```bash
git clone https://github.com/vishnumachireddy/agritech.git
cd agritech
```

### 2. Backend (`crop_guidance_ai`)
```bash
cd crop_guidance_ai
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env   # Windows: copy .env.example .env
# Edit .env with your MongoDB / JWT_SECRET / GROQ_API_KEY / WEATHER_API_KEY values

python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
- API Docs: `http://127.0.0.1:8000/docs`
- WebSocket: `ws://127.0.0.1:8000/ws/db-events`

### 3. Frontend (project root, separate terminal)
```bash
npm install
cp .env.example .env   # optional; defaults to http://localhost:8000 in dev
npm run dev
```
- Frontend runs at Vite's local URL (typically `http://localhost:8080` or `http://localhost:5173`).

### Environment Variables
See `.env.example` (frontend) and `crop_guidance_ai/.env.example` (backend). Key variables:
- **Backend:** `MONGO_URL`, `JWT_SECRET` *(required in production — do not rely on dev fallback)*, `GROQ_API_KEY`, `WEATHER_API_KEY`, `BREVO_API_KEY` / SMTP settings, `CORS_ORIGINS`, optional `REDIS_URL`.
- **Frontend:** `VITE_BACKEND_URL`, `VITE_WS_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Supabase Edge Functions:** Set `GROQ_API_KEY` and `WEATHER_API_KEY` via Supabase Edge Function secrets.

### Tests & Build
```bash
# Frontend tests & production build
npm test
npm run build

# Backend tests (from crop_guidance_ai/)
pytest tests/
```

---

## Known Limitations & Roadmap

- [ ] Replace stubbed `pass` blocks in `crop_guidance_ai/main.py` with reproducible model training/loading scripts and real evaluation metrics.
- [ ] Fix `/api/crop-disease-scan` to surface explicit errors when the vision model fails instead of falling back to text-only guesses.
- [ ] Fix missing `import base64` in `crop_guidance_ai/main.py` (`ImageProcessor.process_image`) and consolidate `/api/crop-guidance/scan` vs `/api/crop-disease-scan`.
- [ ] Connect `market_prices` to a live mandi data source (e.g., Agmarknet / data.gov.in API) instead of seeded records.
- [ ] Remove hardcoded dev fallback JWT secret in `crop_guidance_ai/auth.py` once `JWT_SECRET` is enforced in all environments.
- [ ] Fix progress percentage calculation in `LiveTrackingMap.tsx`.
- [ ] Compress `src/assets/BGIMG.png` (currently 2.61 MB) to WebP for faster first-load performance.

---

## License

MIT License — see [LICENSE](LICENSE).
