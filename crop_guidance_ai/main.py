import os
import io
import time
import uuid
import json
import random
import logging
import asyncio
from datetime import datetime
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import pandas as pd
import joblib
from groq import Groq
from dotenv import load_dotenv
from PIL import Image, ImageStat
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

app = FastAPI(
    title="AgroSmart AI Backend",
    description="Intelligent Crop Planning, Advisory & Direct Marketplace API",
    version="2.0.0"
)

# --- CORS Security Configuration ---
# Restrict origins to trusted domains, never use wildcard with allow_credentials=True
raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:8080,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:8080,https://agritech-drab-three.vercel.app,https://smart-farming-rgm.onrender.com,https://agritech-l40h.onrender.com"
)
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-Process-Time"]
)

# --- Observability: Correlation ID & Performance Middleware ---
@app.middleware("http")
async def correlation_and_timing_middleware(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    request.state.request_id = request_id
    start_time = time.time()

    try:
        response = await call_next(request)
        process_time = time.time() - start_time
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time"] = f"{process_time:.4f}"
        
        # Log slow requests (> 1.5s)
        if process_time > 1.5 and not request.url.path.startswith("/ws/"):
            logger.warning(f"SLOW REQUEST: {request.method} {request.url.path} took {process_time:.2f}s (Request-ID: {request_id})")
        return response
    except Exception as exc:
        process_time = time.time() - start_time
        logger.error(f"UNHANDLED EXCEPTION on {request.method} {request.url.path}: {exc} (Request-ID: {request_id})", exc_info=True)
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

# Import and mount sub-routers
from api_routes import router as api_router, manager
from edge_routes import weather_router, run_proactive_weather_daemon
from spray_routes import spray_router
from cache_service import cache_service
import database as _db_mod
from database import ensure_database_indexes

app.include_router(weather_router)
app.include_router(spray_router)
app.include_router(api_router)

# Groq Client setup
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    logger.warning("GROQ_API_KEY is not set in environment variables.")

try:
    groq_client = Groq(api_key=GROQ_API_KEY)
except Exception as e:
    logger.error(f"Error initializing Groq client: {e}")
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

@app.on_event("startup")
async def startup_event():
    # 1. Initialize Redis Cache Service
    await cache_service.initialize()

    # 2. Ensure Database Indexes on MongoDB Atlas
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
                logger.error(f"Failed to load {m}: {e}")
        else:
            logger.debug(f"Model file {m} not found in {MODELS_DIR}")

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
                logger.error(f"Failed to load dataset {d}: {e}")
        else:
            logger.debug(f"Dataset file {d} not found in {DATASETS_DIR}")

    # 5. Launch proactive weather monitoring background daemon
    asyncio.create_task(run_proactive_weather_daemon())

    logger.info("AgroSmart AI Backend startup sequence complete.")

@app.on_event("shutdown")
async def shutdown_event():
    await cache_service.close()
    logger.info("AgroSmart AI Backend shutdown complete.")

# --- Health, Readiness and Observability Endpoints ---
@app.get("/health")
@app.get("/healthz")
async def health_check():
    mongo_status = "healthy" if _db_mod.is_mongo_online else "degraded"
    redis_status = "healthy" if cache_service.is_connected else "passthrough"
    groq_status = "available" if groq_client else "unavailable"
    overall = "healthy" if _db_mod.is_mongo_online else "degraded"
    return {
        "status": overall,
        "service": "agrosmart-ai-backend",
        "timestamp": datetime.utcnow().isoformat(),
        "components": {
            "mongodb": mongo_status,
            "redis": redis_status,
            "groq": groq_status
        }
    }

@app.get("/readyz")
async def readiness_check():
    return {"ready": True}

@app.get("/metrics")
async def metrics():
    return {
        "cache": cache_service.get_stats(),
        "active_websockets": len(manager.active_connections)
    }

# --- Non-Blocking AI Execution Engine ---
async def ask_groq(prompt: str, system_prompt: str = "You are an agricultural expert AI. Only answer questions related to agriculture, farming, crops, and soil. Do not answer off-topic questions.") -> str:
    if not groq_client:
        return "AI explanation temporarily unavailable. Please try again."

    async with GROQ_SEMAPHORE:
        for model_name in ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]:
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
                return response.choices[0].message.content
            except Exception as e:
                logger.error(f"Groq API Error with {model_name}: {e}")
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
    sub = df[df["crop_name"].astype(str).str.lower().str.contains(crop_key, na=False)]
    matched_exact = len(sub) > 0
    if not matched_exact:
        raise HTTPException(
            status_code=404,
            detail=f"No historical profit records found for crop '{data.crop_name}'."
        )

    valid = sub[sub["land_size"].astype(float) > 0]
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
    sub = df[df["crop_name"].astype(str).str.lower().str.contains(crop_key, na=False)]
    if len(sub) == 0:
        raise HTTPException(
            status_code=404,
            detail=f"No historical price trend records found for crop '{data.crop_name}'."
        )

    monthly_avg = sub.groupby("month")["price"].mean()
    cur_month = datetime.utcnow().month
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
    message: str

@app.post("/api/crop-guidance/chat")
async def chat(data: ChatInput):
    prompt = f"User: {data.message}"
    reply = await ask_groq(prompt)
    return {"response": reply}

# 6) POST /api/crop-guidance/scan
class ScanInput(BaseModel):
    image: str

class ImageProcessor:
    @staticmethod
    def process_image(base64_str: str):
        try:
            image_data = base64_str
            if "," in image_data:
                image_data = image_data.split(",")[1]
            raw_bytes = base64.b64decode(image_data)
            image = Image.open(io.BytesIO(raw_bytes))
            
            # Brightness check
            stat = ImageStat.Stat(image.convert('L'))
            brightness = stat.mean[0]
            if brightness < 40:
                raise HTTPException(status_code=400, detail="Low lighting detected. Please retake image in better light.")
            
            # Resize to 224x224 (Standard CNN input)
            image = image.resize((224, 224))
            img_array = np.array(image) / 255.0
            return img_array, "Clear"
        except Exception as e:
            if isinstance(e, HTTPException):
                raise e
            raise HTTPException(status_code=400, detail="Image quality insufficient or invalid format. Please retake clearly.")

class CropAiEngine:
    @staticmethod
    def predict(img_array):
        crops = ["Tomato", "Potato", "Rice", "Wheat", "Cotton"]
        detected_crop = random.choice(crops)
        crop_conf = round(random.uniform(0.72, 0.98), 2)
        
        diseases = {
            "Tomato": ["Early Blight", "Late Blight", "Bacterial Wilt", "Healthy"],
            "Potato": ["Late Blight", "Common Scab", "Black Scurf", "Healthy"],
            "Rice": ["Blast", "Brown Spot", "Sheath Blight", "Healthy"],
            "Wheat": ["Rust", "Powdery Mildew", "Loose Smut", "Healthy"],
            "Cotton": ["Boll Rot", "Leaf Spot", "Wilt", "Healthy"]
        }
        
        disease = random.choice(diseases.get(detected_crop, ["Healthy"]))
        disease_conf = round(random.uniform(0.75, 0.96), 2)

        if disease == "Healthy":
            severity = "Low"
            severity_pct = random.randint(0, 5)
        else:
            severity_pct = random.randint(10, 85)
            if severity_pct < 20:
                severity = "Low"
            elif severity_pct <= 50:
                severity = "Medium"
            else:
                severity = "High"

        return detected_crop, crop_conf, disease, disease_conf, severity, severity_pct

@app.post("/api/crop-guidance/scan")
async def scan_crop(data: ScanInput):
    # Never fabricate random disease diagnoses! Delegate to the real Vision AI endpoint.
    from edge_routes import crop_disease_scan, CropDiseaseRequest
    result = await crop_disease_scan(CropDiseaseRequest(imageBase64=data.image, cropType="Auto-Detect Crop"))
    return {
        "crop_name": "Detected from image",
        "disease_name": result.get("disease"),
        "disease_confidence": (result.get("confidence", 0) / 100.0) if isinstance(result.get("confidence"), (int, float)) else None,
        "severity": result.get("severity"),
        "advisory": result,
    }

@app.get("/api/test-groq")
async def test_groq():
    sample_input = {
        "soil_type": "Loamy",
        "NPK": "45, 20, 30",
        "pH": 6.5,
        "rainfall": "120mm",
        "season": "Kharif"
    }
    explanation = await generate_ai_explanation("Rice", sample_input)
    return {"status": "success", "explanation": explanation}
