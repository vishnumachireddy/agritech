import os
import io
import re
import time
import uuid
import json
import math
import logging
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field
import pandas as pd
import joblib
from groq import Groq
from dotenv import load_dotenv
import numpy as np

# Load backend environment variables
backend_env = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
if os.path.exists(backend_env):
    load_dotenv(backend_env)
else:
    load_dotenv()

# Structured Logging Setup
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s"
)
logger = logging.getLogger("agrosmart.main")

from monitoring import monitoring_service, utc_now_iso
from monitoring_routes import monitoring_router
from self_healing_agent import SelfHealingAgent

_safe_req_id_re = re.compile(r"[^a-zA-Z0-9._\-]")
_weather_daemon_task: Optional[asyncio.Task] = None
_auto_heal_agent = SelfHealingAgent()

def _sanitize_request_id(raw: Optional[str]) -> str:
    if not raw:
        return str(uuid.uuid4())
    cleaned = _safe_req_id_re.sub("", str(raw))[:64]
    return cleaned or str(uuid.uuid4())

# --- CORS Security Configuration ---
# Restrict origins to trusted domains; never allow arbitrary wildcards with allow_credentials=True
raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:8080,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:8080,https://agritech-drab-three.vercel.app,https://smart-farming-rgm.onrender.com,https://agritech-l40h.onrender.com"
)
allowed_origins = [o.strip().rstrip("/") for o in raw_origins.split(",") if o.strip()]
_env_cors_regex = os.getenv("CORS_ORIGIN_REGEX", "").strip() or None
_compiled_cors_regex = re.compile(_env_cors_regex) if _env_cors_regex else None

def is_origin_allowed(origin: Optional[str]) -> bool:
    if not origin:
        return True
    clean = origin.rstrip("/")
    if clean in allowed_origins:
        return True
    if _compiled_cors_regex and _compiled_cors_regex.fullmatch(clean):
        return True
    return False

@asynccontextmanager
async def lifespan(app: FastAPI):
    global _weather_daemon_task
    # 1. Initialize Redis Cache Service
    await cache_service.initialize()

    # 2. Ensure Database Indexes & active ping on MongoDB
    await ensure_database_indexes()

    # 3. Load Models
    model_files = [
        "crop_model.pkl", "soil_npk_model.pkl", "ph_model.pkl",
        "profit_model.pkl", "price_model.pkl", "future_price_model.pkl", "encoders.pkl"
    ]
    for m in model_files:
        path = os.path.join(MODELS_DIR, m)
        if os.path.exists(path):
            try:
                models[m] = joblib.load(path)
            except Exception as e:
                logger.error("Failed to load %s: %s", m, e)
        else:
            logger.debug("Model file %s not found in %s", m, MODELS_DIR)

    # 4. Load Datasets
    dataset_files = [
        "crop_recommendation_dataset.csv", "soil_npk_dataset.csv",
        "ph_dataset.csv", "crop_profit_dataset.csv", "historical_price_dataset.csv"
    ]
    for d in dataset_files:
        path = os.path.join(DATASETS_DIR, d)
        if os.path.exists(path):
            try:
                datasets[d] = pd.read_csv(path)
            except Exception as e:
                logger.error("Failed to load dataset %s: %s", d, e)
        else:
            logger.debug("Dataset file %s not found in %s", d, DATASETS_DIR)

    # 5. Wire optional automatic investigation hook (read-only analysis + report, never auto-pushes code)
    async def _auto_investigate(incident: dict):
        if os.getenv("DISABLE_AUTO_INVESTIGATION", "false").lower() == "true":
            return
        report = await _auto_heal_agent.investigate_incident(incident, create_branch=False)
        monitoring_service.record_healing_report(report)

    monitoring_service.set_incident_hook(_auto_investigate)

    # 6. Launch proactive weather monitoring daemon (skipped in test mode)
    if os.getenv("ENVIRONMENT", "development").lower() != "test":
        _weather_daemon_task = asyncio.create_task(run_proactive_weather_daemon())

    logger.info("AgroSmart AI Backend startup sequence complete.")
    try:
        yield
    finally:
        if _weather_daemon_task and not _weather_daemon_task.done():
            _weather_daemon_task.cancel()
            try:
                await _weather_daemon_task
            except asyncio.CancelledError:
                pass
        await cache_service.close()
        logger.info("AgroSmart AI Backend shutdown complete.")

app = FastAPI(
    title="AgroSmart AI Backend",
    description="Intelligent Crop Planning, Advisory & Direct Marketplace API",
    version="2.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=_env_cors_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-Process-Time", "traceparent"]
)

# --- Observability: Correlation ID, CORS Audit & Performance Middleware ---
@app.middleware("http")
async def correlation_and_timing_middleware(request: Request, call_next):
    request_id = _sanitize_request_id(request.headers.get("X-Request-ID"))
    request.state.request_id = request_id
    start_time = time.perf_counter()

    origin = request.headers.get("origin")
    if origin and not is_origin_allowed(origin):
        monitoring_service.record_cors_rejection(origin=origin, path=request.url.path, method=request.method)

    try:
        response = await call_next(request)
        duration_ms = (time.perf_counter() - start_time) * 1000.0
        process_time = duration_ms / 1000.0
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time"] = f"{process_time:.4f}"

        user_id = None
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            try:
                from auth import decode_access_token
                decoded = decode_access_token(auth_header.split(" ", 1)[1].strip())
                user_id = decoded.get("sub") if decoded else None
            except Exception:
                user_id = None

        monitoring_service.record_request(
            method=request.method,
            path=request.url.path,
            status_code=response.status_code,
            duration_ms=duration_ms,
            request_id=request_id,
            user_id=user_id,
        )

        if process_time > 1.5 and not request.url.path.startswith("/ws/"):
            logger.warning("SLOW REQUEST: %s %s took %.2fs (Request-ID: %s)", request.method, request.url.path, process_time, request_id)
        return response
    except Exception as exc:
        duration_ms = (time.perf_counter() - start_time) * 1000.0
        process_time = duration_ms / 1000.0
        logger.error("UNHANDLED EXCEPTION on %s %s: %s (Request-ID: %s)", request.method, request.url.path, exc, request_id, exc_info=True)
        monitoring_service.record_request(
            method=request.method,
            path=request.url.path,
            status_code=500,
            duration_ms=duration_ms,
            request_id=request_id,
        )
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected server error occurred. Please contact support with the request ID.",
                    "request_id": request_id
                }
            },
            headers={"X-Request-ID": request_id, "X-Process-Time": f"{process_time:.4f}"}
        )

# Centralized Request Validation Error Handler
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    fields = [".".join(str(p) for p in err.get("loc", [])) for err in exc.errors()]
    monitoring_service.record_validation_error(request.url.path, request.method, request_id, fields)
    return JSONResponse(
        status_code=422,
        content={
            "detail": "Request validation failed.",
            "error": {
                "status_code": 422,
                "message": "Request validation failed.",
                "fields": fields,
                "request_id": request_id,
            },
        },
        headers={"X-Request-ID": request_id},
    )

# Centralized HTTP Exception Handler for predictable error envelopes
@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request: Request, exc: HTTPException):
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "detail": exc.detail,
            "error": {
                "status_code": exc.status_code,
                "message": exc.detail,
                "request_id": request_id
            }
        },
        headers={"X-Request-ID": request_id}
    )

# Import and mount sub-routers (static routes registered BEFORE generic /api/{table})
from api_routes import router as api_router, manager, _require_admin
from edge_routes import weather_router, run_proactive_weather_daemon
from spray_routes import spray_router
from cache_service import cache_service
import database as _db_mod
from database import ensure_database_indexes

# Register /api/test-groq BEFORE api_router so it is never shadowed by /api/{table}
@app.get("/api/test-groq")
async def test_groq(request: Request):
    _require_admin(request.headers.get("Authorization"))
    sample_input = {
        "soil_type": "Loamy",
        "NPK": "45, 20, 30",
        "pH": 6.5,
        "rainfall": "120mm",
        "season": "Kharif"
    }
    explanation = await generate_ai_explanation("Rice", sample_input)
    return {"status": "success", "explanation": explanation}

app.include_router(monitoring_router)
app.include_router(weather_router)
app.include_router(spray_router)
app.include_router(api_router)

# Groq Client setup with explicit timeout
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    logger.warning("GROQ_API_KEY is not set in environment variables.")

try:
    groq_client = Groq(api_key=GROQ_API_KEY, timeout=20.0) if GROQ_API_KEY else None
except Exception as e:
    logger.error("Error initializing Groq client: %s", e)
    groq_client = None

# Bounded concurrency semaphore for external AI calls
GROQ_SEMAPHORE = asyncio.Semaphore(10)

# Base path for models and datasets
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")
DATASETS_DIR = os.path.join(BASE_DIR, "datasets")

# Global Variables for Models and Datasets
models = {}
datasets = {}

# --- Health, Readiness and Observability Endpoints ---
@app.get("/health")
@app.get("/healthz")
async def health_check():
    mongo_ok, _ = await _db_mod.check_mongo_health(force=False)
    mongo_status = "healthy" if mongo_ok else "degraded"
    redis_status = "healthy" if cache_service.is_connected else "passthrough"
    groq_status = "available" if groq_client else "unavailable"
    overall = "healthy" if mongo_ok else "degraded"
    return {
        "status": overall,
        "service": "agrosmart-ai-backend",
        "version": app.version,
        "timestamp": utc_now_iso(),
        "components": {
            "mongodb": mongo_status,
            "mongodb_ping_ms": monitoring_service.db_metrics.get("last_ping_ms"),
            "redis": redis_status,
            "groq": groq_status,
            "websockets": len(manager.active_connections),
        }
    }

@app.get("/readyz")
async def readiness_check():
    mongo_ok = _db_mod.is_mongo_online
    is_prod = os.getenv("ENVIRONMENT", "development").lower() == "production"
    datasets_ready = len(datasets) > 0
    ready = (mongo_ok and datasets_ready) if is_prod else datasets_ready
    status_code = 200 if ready else 503
    return JSONResponse(
        status_code=status_code,
        content={
            "ready": ready,
            "mongodb": "healthy" if mongo_ok else "degraded",
            "datasets_loaded": len(datasets),
            "timestamp": utc_now_iso(),
        },
    )

@app.get("/metrics")
async def metrics():
    return {
        "cache": cache_service.get_stats(),
        "active_websockets": len(manager.active_connections),
        "total_requests": monitoring_service.total_requests,
        "errors_5xx": monitoring_service.total_errors_5xx,
        "errors_4xx": monitoring_service.total_errors_4xx,
        "frontend_errors": monitoring_service.frontend_error_count,
        "cors_failures": monitoring_service.cors_failures,
        "open_incidents": len([i for i in monitoring_service.incidents.values() if i["status"] != "resolved"]),
    }

@app.get("/metrics/prometheus")
async def prometheus_metrics():
    return PlainTextResponse(content=monitoring_service.to_prometheus_text(), media_type="text/plain; version=0.0.4")

# --- Non-Blocking AI Execution Engine ---
async def ask_groq(prompt: str, system_prompt: str = "You are an agricultural expert AI. Only answer questions related to agriculture, farming, crops, and soil. Do not answer off-topic questions.") -> str:
    if not groq_client:
        return "AI explanation temporarily unavailable. Please try again."

    async with GROQ_SEMAPHORE:
        candidate_models = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]
        for idx, model_name in enumerate(candidate_models):
            t0 = time.perf_counter()
            try:
                def call_api():
                    return groq_client.chat.completions.create(
                        messages=[
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": prompt}
                        ],
                        model=model_name,
                        max_tokens=512
                    )
                response = await asyncio.to_thread(call_api)
                lat_ms = (time.perf_counter() - t0) * 1000.0
                content = response.choices[0].message.content if response.choices else None
                if not content or not isinstance(content, str):
                    monitoring_service.record_ai_call("groq", model_name, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), malformed_response=True, error="Empty completion choice", module="crop_guidance")
                    continue
                monitoring_service.record_ai_call("groq", model_name, ok=True, latency_ms=lat_ms, fallback_used=(idx > 0), module="crop_guidance")
                return content
            except Exception as e:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                monitoring_service.record_ai_call("groq", model_name, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), error=str(e), module="crop_guidance")
                logger.error("Groq API Error with %s: %s", model_name, e)
    return "AI explanation temporarily unavailable. Please try again."

async def generate_ai_explanation(crop_name: str, input_data: dict) -> str:
    system_prompt = "You are an agricultural AI expert. Only give farming-related advice."
    prompt = f"""Recommended Crop: {crop_name}
Soil Data: {input_data}

Explain:
1) Why this crop is suitable
2) Soil preparation steps
3) Fertilizer schedule
4) Irrigation plan
5) Pest management advice
6) Expected yield timeline

Return clear structured bullet points."""
    return await ask_groq(prompt, system_prompt)

# 1) POST /api/crop-guidance/recommend
class RecommendInput(BaseModel):
    soil_type: str
    nitrogen: float
    phosphorus: float
    potassium: float
    temperature: float
    humidity: float
    rainfall: float
    ph: float
    season: str

@app.post("/api/crop-guidance/recommend")
async def recommend_crop(data: RecommendInput):
    recommended_crop = None
    confidence = None
    data_source = "unavailable"

    # 1. Try trained scikit-learn model if present
    if "crop_model.pkl" in models:
        try:
            clf = models["crop_model.pkl"]
            feat_df = pd.DataFrame([{
                "N": data.nitrogen,
                "P": data.phosphorus,
                "K": data.potassium,
                "temperature": data.temperature,
                "humidity": data.humidity,
                "ph": data.ph,
                "rainfall": data.rainfall,
            }])
            pred = clf.predict(feat_df)[0]
            if "encoders.pkl" in models and isinstance(models["encoders.pkl"], dict) and "label" in models["encoders.pkl"]:
                recommended_crop = str(models["encoders.pkl"]["label"].inverse_transform([pred])[0])
            else:
                recommended_crop = str(pred)
            if hasattr(clf, "predict_proba"):
                confidence = round(float(np.max(clf.predict_proba(feat_df)[0])), 2)
            else:
                confidence = 0.85
            data_source = "ml_model"
        except Exception as exc:
            logger.warning(f"crop_model.pkl prediction failed, falling back to dataset k-NN: {exc}")

    # 2. Data-driven weighted k-NN on real CSV dataset (zero hardcoded crop guesses)
    if not recommended_crop and "crop_recommendation_dataset.csv" in datasets:
        df = datasets["crop_recommendation_dataset.csv"]
        cols = ["N", "P", "K", "temperature", "humidity", "ph", "rainfall"]
        if all(c in df.columns for c in cols) and "label" in df.columns and len(df) > 0:
            mat = df[cols].astype(float)
            stds = mat.std().replace(0, 1.0)
            query_vec = np.array([
                data.nitrogen, data.phosphorus, data.potassium,
                data.temperature, data.humidity, data.ph, data.rainfall,
            ], dtype=float)
            norm_diff = ((mat.values - query_vec) / stds.values)
            dists = np.sqrt(np.sum(norm_diff ** 2, axis=1))
            k = min(15, len(df))
            top_idx = np.argsort(dists)[:k]
            weights = 1.0 / (dists[top_idx] + 1e-6)
            score_by_label = {}
            for w, idx in zip(weights, top_idx):
                lbl = str(df.iloc[idx]["label"])
                score_by_label[lbl] = score_by_label.get(lbl, 0.0) + float(w)
            recommended_crop, best_score = max(score_by_label.items(), key=lambda kv: kv[1])
            total_w = sum(score_by_label.values()) or 1.0
            confidence = round(best_score / total_w, 2)
            data_source = "dataset_knn"

    if not recommended_crop:
        raise HTTPException(
            status_code=503,
            detail="Crop recommendation model and dataset are unavailable. Cannot generate a grounded prediction."
        )

    explanation = await generate_ai_explanation(
        recommended_crop,
        {
            "soil_type": data.soil_type,
            "NPK": f"{data.nitrogen}, {data.phosphorus}, {data.potassium}",
            "pH": data.ph,
            "temperature": f"{data.temperature}C",
            "humidity": f"{data.humidity}%",
            "rainfall": f"{data.rainfall}mm",
            "season": data.season,
        }
    )

    return {
        "recommended_crop": recommended_crop,
        "confidence_score": confidence,
        "data_source": data_source,
        "ai_explanation": explanation,
    }

# 2) POST /api/crop-guidance/soil-analysis
class SoilAnalysisInput(BaseModel):
    region: str
    soil_type: str
    rainfall: float

@app.post("/api/crop-guidance/soil-analysis")
async def soil_analysis(data: SoilAnalysisInput):
    n = p = k = ph = None
    data_source = "unavailable"

    if "soil_npk_dataset.csv" in datasets:
        df = datasets["soil_npk_dataset.csv"]
        subset = df[df["soil_type"].str.lower() == data.soil_type.strip().lower()] if "soil_type" in df.columns else df
        region_sub = subset[subset["region"].str.lower().isin([data.region.strip().lower()])] if "region" in subset.columns else pd.DataFrame()
        if len(region_sub) > 0:
            subset = region_sub
        if len(subset) == 0:
            subset = df
        if len(subset) > 0 and all(c in subset.columns for c in ("N", "P", "K")):
            # Weight by rainfall proximity
            if "rainfall" in subset.columns:
                r_dist = np.abs(subset["rainfall"].astype(float) - float(data.rainfall))
                nearest = subset.iloc[np.argsort(r_dist.values)[:min(20, len(subset))]]
            else:
                nearest = subset
            n = round(float(nearest["N"].astype(float).mean()), 1)
            p = round(float(nearest["P"].astype(float).mean()), 1)
            k = round(float(nearest["K"].astype(float).mean()), 1)
            data_source = "dataset_stats"

    if "ph_dataset.csv" in datasets:
        ph_df = datasets["ph_dataset.csv"]
        sub_ph = ph_df[ph_df["soil_type"].str.lower() == data.soil_type.strip().lower()] if "soil_type" in ph_df.columns else ph_df
        if len(sub_ph) == 0:
            sub_ph = ph_df
        if len(sub_ph) > 0 and "ph" in sub_ph.columns:
            if "rainfall" in sub_ph.columns:
                r_dist = np.abs(sub_ph["rainfall"].astype(float) - float(data.rainfall))
                nearest_ph = sub_ph.iloc[np.argsort(r_dist.values)[:min(20, len(sub_ph))]]
            else:
                nearest_ph = sub_ph
            ph = round(float(nearest_ph["ph"].astype(float).mean()), 2)

    if n is None or p is None or k is None or ph is None:
        raise HTTPException(
            status_code=503,
            detail="Soil NPK/pH datasets are unavailable. Cannot compute a grounded soil estimate."
        )

    n_gap = max(0, round(60 - n, 1))
    p_gap = max(0, round(35 - p, 1))
    k_gap = max(0, round(35 - k, 1))
    notes = []
    if n_gap > 5:
        notes.append(f"Nitrogen appears below target (~{n_gap} units short); consider split Urea or vermicompost.")
    if p_gap > 5:
        notes.append(f"Phosphorus appears below target (~{p_gap} units short); consider basal SSP/DAP.")
    if k_gap > 5:
        notes.append(f"Potassium appears below target (~{k_gap} units short); consider MOP or wood ash compost.")
    if ph < 6.0:
        notes.append("Soil trends acidic; consider agricultural lime based on lab test.")
    elif ph > 7.8:
        notes.append("Soil trends alkaline; consider gypsum and organic matter.")
    rec_text = " ".join(notes) if notes else "Estimated NPK and pH are within balanced ranges. Confirm with a lab Soil Health Card test before heavy application."

    return {
        "predicted_nitrogen": n,
        "predicted_phosphorus": p,
        "predicted_potassium": k,
        "predicted_ph": ph,
        "data_source": data_source,
        "fertilizer_recommendation": rec_text,
    }

# 3) POST /api/crop-guidance/profit-estimation
class ProfitEstimationInput(BaseModel):
    crop_name: str
    land_size: float

@app.post("/api/crop-guidance/profit-estimation")
async def profit_estimation(data: ProfitEstimationInput):
    if data.land_size <= 0:
        raise HTTPException(status_code=400, detail="Land size must be greater than zero.")
    if "crop_profit_dataset.csv" not in datasets:
        raise HTTPException(status_code=503, detail="Crop profit dataset is unavailable.")

    df = datasets["crop_profit_dataset.csv"]
    crop_key = data.crop_name.strip().lower()
    sub = df[df["crop_name"].astype(str).str.lower().str.contains(crop_key, na=False, regex=False)]
    matched_exact = len(sub) > 0
    if not matched_exact:
        raise HTTPException(
            status_code=404,
            detail=f"No historical profit records found for crop '{data.crop_name}'."
        )

    valid = sub[sub["land_size"].astype(float) > 0]
    if len(valid) == 0:
        raise HTTPException(
            status_code=404,
            detail=f"No valid land-size profit records found for crop '{data.crop_name}'."
        )
    rev_per_acre = float((valid["revenue"].astype(float) / valid["land_size"].astype(float)).mean())
    cost_per_acre = float((valid["cost"].astype(float) / valid["land_size"].astype(float)).mean())
    revenue = round(rev_per_acre * data.land_size, 2)
    cost = round(cost_per_acre * data.land_size, 2)
    net_profit = round(revenue - cost, 2)

    return {
        "expected_revenue": revenue,
        "estimated_cost": cost,
        "net_profit": net_profit,
        "sample_count": int(len(valid)),
        "data_source": "dataset_stats",
        "strategic_tip": (
            f"Based on {len(valid)} historical records for {data.crop_name} "
            f"(avg cost ₹{cost_per_acre:,.0f}/acre, avg revenue ₹{rev_per_acre:,.0f}/acre)."
        ),
    }

# 4) POST /api/crop-guidance/market-strategy
class MarketStrategyInput(BaseModel):
    crop_name: str
    current_price: float
    storage_capacity_months: int

@app.post("/api/crop-guidance/market-strategy")
async def market_strategy(data: MarketStrategyInput):
    if data.current_price <= 0:
        raise HTTPException(status_code=400, detail="Current price must be positive.")
    if "historical_price_dataset.csv" not in datasets:
        raise HTTPException(status_code=503, detail="Historical price dataset is unavailable.")

    df = datasets["historical_price_dataset.csv"]
    crop_key = data.crop_name.strip().lower()
    sub = df[df["crop_name"].astype(str).str.lower().str.contains(crop_key, na=False, regex=False)]
    if len(sub) == 0:
        raise HTTPException(
            status_code=404,
            detail=f"No historical price trend records found for crop '{data.crop_name}'."
        )

    monthly_avg = sub.groupby("month")["price"].mean()
    cur_month = datetime.now(timezone.utc).month
    cur_avg = float(monthly_avg.get(cur_month, sub["price"].astype(float).mean())) or 1.0
    horizon = max(1, min(6, int(data.storage_capacity_months)))
    best_month_offset = 0
    best_ratio = 1.0
    for offset in range(1, horizon + 1):
        m = ((cur_month - 1 + offset) % 12) + 1
        m_avg = float(monthly_avg.get(m, cur_avg))
        ratio = m_avg / cur_avg
        if ratio > best_ratio:
            best_ratio = ratio
            best_month_offset = offset

    future_price = round(float(data.current_price * best_ratio), 2)
    rec = "store" if best_month_offset > 0 and best_ratio > 1.03 else "sell_now"
    delta = round(future_price - data.current_price, 2)

    return {
        "recommendation": rec,
        "future_price_prediction": future_price,
        "months_recommended": best_month_offset if rec == "store" else 0,
        "sample_count": int(len(sub)),
        "data_source": "dataset_seasonality",
        "reasoning": (
            f"Historical seasonal data ({len(sub)} rows for {data.crop_name}) shows "
            f"{'an expected gain of ₹' + f'{delta:.2f}' + f' over ~{best_month_offset} month(s).' if rec == 'store' else 'no strong seasonal upside within your storage window.'}"
        ),
    }

# 5) POST /api/crop-guidance/chat
class ChatInput(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)

@app.post("/api/crop-guidance/chat")
async def chat(data: ChatInput):
    prompt = f"User: {data.message}"
    reply = await ask_groq(prompt)
    return {"response": reply}

# 6) POST /api/crop-guidance/scan (delegates directly to real Vision AI; legacy random generator removed)
class ScanInput(BaseModel):
    image: str = Field(..., max_length=8_000_000)

@app.post("/api/crop-guidance/scan")
async def scan_crop(data: ScanInput):
    from edge_routes import crop_disease_scan, CropDiseaseRequest
    result = await crop_disease_scan(CropDiseaseRequest(imageBase64=data.image, cropType="Auto-Detect Crop"))
    return {
        "crop_name": "Detected from image",
        "disease_name": result.get("disease"),
        "disease_confidence": (result.get("confidence", 0) / 100.0) if isinstance(result.get("confidence"), (int, float)) else None,
        "severity": result.get("severity"),
        "advisory": result,
    }
