import httpx
import asyncio
import logging
from fastapi import APIRouter, HTTPException, Depends, Header, UploadFile, File, Form
from pydantic import BaseModel
import os
from groq import Groq
from typing import Optional
import datetime
import json
import re
import time
import uuid
import io
from email_service import send_weather_alert_email
from cache_service import cache_service
from soft_delete import not_deleted_mongo_filter, is_active_record

logger = logging.getLogger("agrosmart.edge")
weather_router = APIRouter()

# Limit concurrent AI calls to protect upstream Groq API and worker thread pool
GROQ_SEMAPHORE = asyncio.Semaphore(10)
_MAX_BASE64_BYTES = 8_000_000  # ~6 MB binary payload limit
_SHARED_GROQ_CLIENT = None
_SHARED_GROQ_KEY = None

def _get_groq_client(api_key: str) -> Groq:
    global _SHARED_GROQ_CLIENT, _SHARED_GROQ_KEY
    if _SHARED_GROQ_CLIENT is None or _SHARED_GROQ_KEY != api_key:
        _SHARED_GROQ_CLIENT = Groq(api_key=api_key, timeout=20.0)
        _SHARED_GROQ_KEY = api_key
    return _SHARED_GROQ_CLIENT

from dotenv import load_dotenv

# Load backend environment variables
backend_env = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
if os.path.exists(backend_env):
    load_dotenv(backend_env)
else:
    load_dotenv()

WEATHER_API_KEY = os.getenv("WEATHER_API_KEY", "")

def owm_to_meteo_code(id: int):
    if 200 <= id < 300: return 95
    if 300 <= id < 400: return 51
    if 500 <= id < 600:
        if id in (502, 503, 504): return 65
        return 61
    if 600 <= id < 700:
        if id == 602: return 75
        return 71
    if 700 <= id < 800: return 45
    if id == 800: return 0
    if id == 801: return 1
    if id == 802: return 2
    if id in (803, 804): return 3
    return 0

async def reverse_geocode(lat: float, lon: float) -> dict:
    """
    Resolve coordinates into administrative areas:
    village/city, mandal/taluk, district, and state.
    Strictly reports only verified details without fabricating nonexistent mandals or villages.
    """
    geo_key = f"{round(lat, 3)}_{round(lon, 3)}"
    cached = await cache_service.get("geocode", geo_key)
    if cached is not None:
        return cached

    result = None
    # 1. OpenStreetMap Nominatim with agricultural User-Agent
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            headers = {"User-Agent": "AgroSmartAI/1.0 (contact@smartfarming.ai)"}
            res = await client.get(
                f"https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat={lat}&lon={lon}",
                headers=headers
            )
            if res.status_code == 200:
                data = res.json()
                address = data.get("address", {})
                village = address.get("village") or address.get("hamlet") or address.get("suburb") or address.get("neighbourhood")
                mandal = address.get("county") or address.get("subdistrict") or address.get("tehsil")
                district = address.get("state_district") or address.get("district")
                state = address.get("state")
                city = address.get("city") or address.get("town") or address.get("municipality")
                country = address.get("country", "India")
                
                parts = [p for p in [village or city, mandal, district, state] if p]
                formatted = ", ".join(parts) if parts else data.get("display_name", f"{lat:.4f}, {lon:.4f}")
                
                result = {
                    "village": village,
                    "city": city,
                    "mandal": mandal,
                    "district": district,
                    "state": state,
                    "country": country,
                    "formatted_location": formatted,
                    "verified": True,
                    "source": "gps_reverse_geocoded"
                }
                await cache_service.set("geocode", geo_key, result, ttl_seconds=86400)
                return result
    except Exception as e:
        logger.debug("Nominatim reverse geocode exception: %s", e)

    # 2. OpenWeather reverse geocoding fallback (HTTPS with safe query params)
    if WEATHER_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                res = await client.get(
                    "https://api.openweathermap.org/geo/1.0/reverse",
                    params={"lat": lat, "lon": lon, "limit": 1, "appid": WEATHER_API_KEY},
                )
                if res.status_code == 200:
                    items = res.json()
                    if items and len(items) > 0:
                        item = items[0]
                        city = item.get("name")
                        state = item.get("state")
                        country = item.get("country", "IN")
                        parts = [p for p in [city, state] if p]
                        result = {
                            "village": None,
                            "city": city,
                            "mandal": None,
                            "district": None,
                            "state": state,
                            "country": country,
                            "formatted_location": ", ".join(parts) if parts else f"{lat:.4f}, {lon:.4f}",
                            "verified": True,
                            "source": "openweather_reverse_geocoded"
                        }
                        await cache_service.set("geocode", geo_key, result, ttl_seconds=86400)
                        return result
        except Exception as e:
            logger.debug("OpenWeather reverse geocode fallback exception: %s", e)

    return {
        "village": None,
        "city": None,
        "mandal": None,
        "district": None,
        "state": None,
        "country": "India",
        "formatted_location": f"Coordinates ({lat:.4f}, {lon:.4f})",
        "verified": False,
        "source": "coordinates_only"
    }

async def fetch_open_meteo_live(lat: float, lon: float, geo_info: dict, region_label: Optional[str] = None) -> dict:
    """Fetch REAL live weather from Open-Meteo (keyless). Never fabricates temperatures."""
    url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m"
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max"
        "&timezone=auto&forecast_days=5"
    )
    async with httpx.AsyncClient(timeout=7.0) as client:
        res = await client.get(url)
        if res.status_code != 200:
            raise RuntimeError(f"Open-Meteo HTTP {res.status_code}")
        data = res.json()

    cur = data.get("current") or {}
    if not isinstance(cur.get("temperature_2m"), (int, float)):
        raise RuntimeError("Open-Meteo returned incomplete current weather data")

    def wmo_label(code: int) -> str:
        if code == 0: return "Clear sky"
        if code == 1: return "Mainly clear"
        if code == 2: return "Partly cloudy"
        if code == 3: return "Overcast"
        if code in (45, 48): return "Foggy"
        if 51 <= code <= 55: return "Drizzle"
        if 56 <= code <= 57: return "Freezing drizzle"
        if 61 <= code <= 63: return "Rain"
        if code == 65: return "Heavy rain"
        if 66 <= code <= 67: return "Freezing rain"
        if 71 <= code <= 75: return "Snowfall"
        if 80 <= code <= 81: return "Rain showers"
        if code == 82: return "Heavy rain showers"
        if code >= 95: return "Thunderstorm"
        return "Clear"

    daily = data.get("daily") or {}
    times = daily.get("time") or []
    forecast = []
    for idx, date_str in enumerate(times[:5]):
        d_code = int((daily.get("weather_code") or [0])[idx] if idx < len(daily.get("weather_code") or []) else 0)
        forecast.append({
            "date": date_str,
            "temp_max": round(float((daily.get("temperature_2m_max") or [0])[idx]), 1),
            "temp_min": round(float((daily.get("temperature_2m_min") or [0])[idx]), 1),
            "precipitation": round(float((daily.get("precipitation_sum") or [0])[idx]), 1),
            "wind_speed_max": round(float((daily.get("wind_speed_10m_max") or [0])[idx]), 1),
            "weather_code": d_code,
            "condition": wmo_label(d_code),
        })

    code = int(cur.get("weather_code", 0))
    fetched_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    observed_at = cur.get("time") or fetched_iso
    tz_name = data.get("timezone") or "auto"
    loc_name = geo_info.get("formatted_location") or region_label or f"{lat:.4f}, {lon:.4f}"

    return {
        "location": {
            "name": loc_name,
            "formatted_location": loc_name,
            "village": geo_info.get("village"),
            "city": geo_info.get("city"),
            "mandal": geo_info.get("mandal"),
            "district": geo_info.get("district"),
            "state": geo_info.get("state"),
            "country": geo_info.get("country") or "IN",
            "latitude": lat,
            "longitude": lon,
            "detection_mode": "exact_gps" if geo_info.get("verified") else "manual",
            "verified": bool(geo_info.get("verified")),
            "updated_at": fetched_iso,
            "timezone": tz_name,
        },
        "current": {
            "temperature": round(float(cur["temperature_2m"]), 1),
            "humidity": round(float(cur.get("relative_humidity_2m", 0))),
            "wind_speed": round(float(cur.get("wind_speed_10m", 0)), 1),
            "feels_like": round(float(cur.get("apparent_temperature", cur["temperature_2m"])), 1),
            "precipitation": round(float(cur.get("precipitation", 0)), 1),
            "weather_code": code,
            "condition": wmo_label(code),
            "observed_at": observed_at,
        },
        "forecast": forecast,
        "source": "open-meteo",
        "observed_at": observed_at,
        "fetched_at": fetched_iso,
        "cached": False,
    }


async def geocode_region_open_meteo(query: str) -> Optional[dict]:
    async with httpx.AsyncClient(timeout=5.0) as client:
        res = await client.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": query, "count": 1, "language": "en", "format": "json"},
        )
        if res.status_code != 200:
            return None
        items = (res.json() or {}).get("results") or []
        if not items:
            return None
        first = items[0]
        parts = [p for p in [first.get("name"), first.get("admin1")] if p]
        formatted = ", ".join(parts) or first.get("name")
        return {
            "lat": first["latitude"],
            "lon": first["longitude"],
            "geo_info": {
                "village": None,
                "city": first.get("name"),
                "mandal": None,
                "district": first.get("admin2"),
                "state": first.get("admin1"),
                "country": first.get("country_code", "IN"),
                "formatted_location": formatted,
                "verified": True,
                "source": "open_meteo_geocoded",
            },
        }


class WeatherRequest(BaseModel):
    region: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    force_refresh: Optional[bool] = False


@weather_router.post("/api/weather")
async def get_weather(req: WeatherRequest):
    region_query = req.region.strip() if req.region else ""
    has_coords = req.lat is not None and req.lon is not None
    if not has_coords and not region_query:
        raise HTTPException(
            status_code=400,
            detail="Either coordinates (lat, lon) or a non-empty region/city name is required. Location is never silently defaulted.",
        )

    fetched_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    weather_key = f"{round(req.lat, 3)}_{round(req.lon, 3)}" if has_coords else f"q_{region_query.lower().replace(' ', '_')}"

    if not req.force_refresh:
        cached_weather = await cache_service.get("weather", weather_key)
        if cached_weather is not None:
            return {**cached_weather, "cached": True}

    geo_info = {}
    lat = req.lat
    lon = req.lon
    if has_coords:
        geo_info = await reverse_geocode(req.lat, req.lon)
    else:
        resolved = await geocode_region_open_meteo(region_query)
        if resolved:
            lat = resolved["lat"]
            lon = resolved["lon"]
            geo_info = resolved["geo_info"]

    # 1. Try OpenWeatherMap when WEATHER_API_KEY is configured
    if WEATHER_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                if has_coords or (lat is not None and lon is not None):
                    cur_url = f"https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={WEATHER_API_KEY}&units=metric"
                    fore_url = f"https://api.openweathermap.org/data/2.5/forecast?lat={lat}&lon={lon}&appid={WEATHER_API_KEY}&units=metric"
                else:
                    cur_url = f"https://api.openweathermap.org/data/2.5/weather?q={region_query}&appid={WEATHER_API_KEY}&units=metric"
                    fore_url = f"https://api.openweathermap.org/data/2.5/forecast?q={region_query}&appid={WEATHER_API_KEY}&units=metric"

                current_res, forecast_res = await asyncio.gather(
                    client.get(cur_url), client.get(fore_url)
                )

                if current_res.status_code == 200 and forecast_res.status_code == 200:
                    current_data = current_res.json()
                    forecast_data = forecast_res.json()

                    name = geo_info.get("formatted_location") or current_data.get("name") or region_query
                    country = geo_info.get("country") or current_data.get("sys", {}).get("country", "IN")
                    latitude = current_data.get("coord", {}).get("lat", lat)
                    longitude = current_data.get("coord", {}).get("lon", lon)
                    current_condition = (current_data.get("weather") or [{}])[0]
                    obs_epoch = current_data.get("dt")
                    observed_at = (
                        datetime.datetime.fromtimestamp(obs_epoch, tz=datetime.timezone.utc).isoformat().replace("+00:00", "Z")
                        if isinstance(obs_epoch, (int, float))
                        else fetched_iso
                    )

                    daily_forecasts = {}
                    for item in forecast_data.get("list", []):
                        date = item.get("dt_txt", "").split(" ")[0]
                        if not date:
                            continue
                        precipitation = item.get("rain", {}).get("3h", 0)
                        wind_speed_kmh = item.get("wind", {}).get("speed", 0) * 3.6
                        w0 = (item.get("weather") or [{}])[0]

                        if date not in daily_forecasts:
                            daily_forecasts[date] = {
                                "date": date,
                                "temp_max": round(float(item["main"]["temp_max"]), 1),
                                "temp_min": round(float(item["main"]["temp_min"]), 1),
                                "precipitation": round(float(precipitation), 1),
                                "wind_speed_max": round(float(wind_speed_kmh), 1),
                                "weather_code": owm_to_meteo_code(w0.get("id", 800)),
                                "condition": w0.get("main", "Clear"),
                            }
                        else:
                            day = daily_forecasts[date]
                            day["temp_max"] = round(max(day["temp_max"], float(item["main"]["temp_max"])), 1)
                            day["temp_min"] = round(min(day["temp_min"], float(item["main"]["temp_min"])), 1)
                            day["precipitation"] = round(day["precipitation"] + float(precipitation), 1)
                            day["wind_speed_max"] = round(max(day["wind_speed_max"], float(wind_speed_kmh)), 1)

                    weather_payload = {
                        "location": {
                            "name": name,
                            "formatted_location": name,
                            "village": geo_info.get("village"),
                            "city": geo_info.get("city") or current_data.get("name"),
                            "mandal": geo_info.get("mandal"),
                            "district": geo_info.get("district"),
                            "state": geo_info.get("state"),
                            "country": country,
                            "latitude": latitude,
                            "longitude": longitude,
                            "detection_mode": "exact_gps" if has_coords else "manual",
                            "verified": bool(geo_info.get("verified")) if has_coords else bool(geo_info.get("verified")),
                            "updated_at": fetched_iso,
                        },
                        "current": {
                            "temperature": round(float(current_data["main"]["temp"]), 1),
                            "humidity": current_data["main"]["humidity"],
                            "wind_speed": round(float(current_data["wind"]["speed"]) * 3.6, 1),
                            "feels_like": round(float(current_data["main"]["feels_like"]), 1),
                            "precipitation": round(float((current_data.get("rain") or {}).get("1h", 0)), 1),
                            "weather_code": owm_to_meteo_code(current_condition.get("id", 800)),
                            "condition": current_condition.get("main", "Clear"),
                            "observed_at": observed_at,
                        },
                        "forecast": list(daily_forecasts.values())[:5],
                        "source": "openweathermap",
                        "observed_at": observed_at,
                        "fetched_at": fetched_iso,
                        "cached": False,
                    }
                    await cache_service.set("weather", weather_key, weather_payload, ttl_seconds=300)
                    return weather_payload
        except Exception as e:
            print(f"OpenWeather fetch exception: {e}")

    # 2. Live keyless Open-Meteo fallback (real data, never fabricated!)
    if lat is not None and lon is not None:
        try:
            om_payload = await fetch_open_meteo_live(lat, lon, geo_info, region_query or None)
            if not has_coords:
                om_payload["location"]["detection_mode"] = "manual"
            await cache_service.set("weather", weather_key, om_payload, ttl_seconds=300)
            return om_payload
        except Exception as e:
            print(f"Open-Meteo backend fetch exception: {e}")

    # 3. Honest failure — never fabricate fake 29.5°C / 31°C weather!
    raise HTTPException(
        status_code=503,
        detail="Live weather data could not be retrieved from OpenWeatherMap or Open-Meteo. Please check connectivity and try again.",
    )


@weather_router.post("/api/weather/compare")
async def compare_weather_sources(req: WeatherRequest):
    """Compare raw unadjusted live weather readings from Open-Meteo and OpenWeatherMap."""
    if req.lat is None or req.lon is None:
        if not req.region or not req.region.strip():
            raise HTTPException(status_code=400, detail="Coordinates or region name required for weather comparison.")
        resolved = await geocode_region_open_meteo(req.region.strip())
        if not resolved:
            raise HTTPException(status_code=404, detail=f"Could not locate '{req.region}'.")
        lat, lon = resolved["lat"], resolved["lon"]
        geo_info = resolved["geo_info"]
    else:
        lat, lon = req.lat, req.lon
        geo_info = await reverse_geocode(lat, lon)

    sources = []
    try:
        om = await fetch_open_meteo_live(lat, lon, geo_info, req.region)
        sources.append({
            "provider": "Open-Meteo",
            "temperature": om["current"]["temperature"],
            "humidity": om["current"]["humidity"],
            "wind_speed": om["current"]["wind_speed"],
            "condition": om["current"]["condition"],
            "observed_at": om["observed_at"],
            "fetched_at": om["fetched_at"],
        })
    except Exception as e:
        sources.append({"provider": "Open-Meteo", "error": str(e)})

    if WEATHER_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                r = await client.get(
                    f"https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={WEATHER_API_KEY}&units=metric"
                )
                if r.status_code == 200:
                    d = r.json()
                    obs_epoch = d.get("dt")
                    obs_iso = (
                        datetime.datetime.fromtimestamp(obs_epoch, tz=datetime.timezone.utc).isoformat().replace("+00:00", "Z")
                        if isinstance(obs_epoch, (int, float))
                        else datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
                    )
                    sources.append({
                        "provider": "OpenWeatherMap",
                        "temperature": round(float(d["main"]["temp"]), 1),
                        "humidity": d["main"]["humidity"],
                        "wind_speed": round(float(d["wind"]["speed"]) * 3.6, 1),
                        "condition": (d.get("weather") or [{}])[0].get("main", "Clear"),
                        "observed_at": obs_iso,
                        "fetched_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
                    })
                else:
                    sources.append({"provider": "OpenWeatherMap", "error": f"HTTP {r.status_code}"})
        except Exception as e:
            sources.append({"provider": "OpenWeatherMap", "error": str(e)})
    else:
        sources.append({"provider": "OpenWeatherMap", "unavailable": True, "note": "WEATHER_API_KEY not configured on backend."})

    temps = [s["temperature"] for s in sources if isinstance(s.get("temperature"), (int, float))]
    delta = round(max(temps) - min(temps), 1) if len(temps) >= 2 else None
    return {
        "location": geo_info.get("formatted_location") or f"{lat:.4f}, {lon:.4f}",
        "coordinates": {"lat": lat, "lon": lon},
        "sources": sources,
        "temperature_difference_c": delta,
    }

class WeatherAlertEmailRequest(BaseModel):
    email: str
    user_id: Optional[str] = None
    farmer_name: Optional[str] = "Verified Farmer"
    location_name: Optional[str] = "Your Farm Location"
    alert_title: Optional[str] = "Sudden Weather Change Detected"
    alert_type: Optional[str] = "severe_weather"
    severity: Optional[str] = "WARNING"
    current_temp: Optional[float] = 32.0
    wind_speed: Optional[float] = 20.0
    precipitation: Optional[float] = 10.0
    condition: Optional[str] = "Storm Warning"
    advisory: Optional[str] = "Heavy precipitation and gusty winds detected. Ensure field drainage channels are open and suspend spraying."

@weather_router.post("/api/weather/alert-email")
async def trigger_weather_alert_email(req: WeatherAlertEmailRequest, authorization: Optional[str] = Header(None)):
    from api_routes import require_token_user
    require_token_user(authorization)
    if not req.email or "@" not in req.email:
        raise HTTPException(status_code=400, detail="Valid recipient email address is required")

    # 1. Dispatch Email (via Resend, SMTP, or Resilient Simulated Log)
    email_result = await send_weather_alert_email(
        to_email=req.email,
        farmer_name=req.farmer_name or "Verified Farmer",
        location_name=req.location_name or "Your Farm Location",
        alert_title=req.alert_title or "Sudden Weather Change Detected",
        alert_type=req.alert_type or "severe_weather",
        severity=req.severity or "WARNING",
        current_temp=req.current_temp or 32.0,
        wind_speed=req.wind_speed or 20.0,
        precipitation=req.precipitation or 10.0,
        condition=req.condition or "Storm Warning",
        advisory=req.advisory or "Take immediate preventive steps for crop protection."
    )

    # 2. Persist notification in database & in-memory for user_id
    notif_id = f"notif-{uuid.uuid4().hex[:8]}"
    notif_data = {
        "id": notif_id,
        "user_id": req.user_id,
        "title": req.alert_title,
        "message": f"[{req.severity}] {req.condition} at {req.location_name}. {req.advisory}",
        "type": "weather_alert",
        "severity": req.severity.lower() if req.severity else "warning",
        "read": False,
        "email_sent_to": req.email,
        "created_at": datetime.datetime.utcnow().isoformat()
    }

    try:
        from database import notifications_collection, is_mongo_online
        if is_mongo_online:
            await notifications_collection.insert_one(dict(notif_data))
    except Exception as e:
        print(f"MongoDB notification insert exception: {e}")

    try:
        from api_routes import IN_MEMORY_TABLES, manager
        if "notifications" not in IN_MEMORY_TABLES:
            IN_MEMORY_TABLES["notifications"] = []
        IN_MEMORY_TABLES["notifications"].insert(0, dict(notif_data))
        await manager.broadcast("notifications", "INSERT", notif_data)
    except Exception as e:
        print(f"Memory notification sync exception: {e}")

    return {
        "status": "success",
        "notification": notif_data,
        "email_dispatch": email_result
    }

class AutomatedDefenseScanRequest(BaseModel):
    email: Optional[str] = None
    location_name: Optional[str] = "Kurnool, Andhra Pradesh"
    lat: Optional[float] = 15.8281
    lon: Optional[float] = 78.0373
    force_alert: Optional[bool] = False

@weather_router.post("/api/weather/automated-defense-scan")
async def automated_defense_scan(req: AutomatedDefenseScanRequest, authorization: Optional[str] = Header(None)):
    """
    Real-time automated agro-meteorological monitoring scanner.
    Analyzes atmospheric conditions and dispatches high-priority email alerts
    automatically if heavy rain or high wind speeds threaten crops.
    """
    from api_routes import require_token_user
    require_token_user(authorization)
    recipient_email = req.email or os.getenv("DEFAULT_ALERT_EMAIL", "").strip()
    if not recipient_email or "@" not in recipient_email:
        raise HTTPException(status_code=400, detail="Recipient email is required for weather defense alerts.")

    weather_payload = await get_weather(WeatherRequest(region=req.location_name, lat=req.lat, lon=req.lon))
    current = weather_payload.get("current", {})
    temp = current.get("temperature", 30.0)
    wind = current.get("wind_speed", 12.0)
    condition = current.get("condition", "Normal")

    forecast = weather_payload.get("forecast", [])
    max_rain = 0.0
    for day in forecast[:3]:
        rain_val = day.get("precipitation") or day.get("rain_mm") or 0.0
        if isinstance(rain_val, (int, float)) and rain_val > max_rain:
            max_rain = float(rain_val)

    is_critical = wind > 28.0 or max_rain > 20.0
    is_warning = wind > 18.0 or max_rain > 5.0 or req.force_alert

    if is_warning or is_critical:
        severity = "CRITICAL" if is_critical else "WARNING"
        title = "Severe Storm & Wind Threat" if is_critical else "Adverse Weather Spray Warning"
        advisory = (
            "Imminent high wind velocities and precipitation detected. Halt all pesticide and foliar fertilizer spraying. "
            "Clear field drainage trenches immediately to prevent root rot and waterlogging."
        )

        email_result = await send_weather_alert_email(
            to_email=recipient_email,
            farmer_name="Verified Farmer",
            location_name=req.location_name,
            alert_title=title,
            alert_type="automated_defense",
            severity=severity,
            current_temp=temp,
            wind_speed=wind,
            precipitation=max_rain,
            condition=condition,
            advisory=advisory
        )

        return {
            "automated_alert_triggered": True,
            "severity": severity,
            "condition": condition,
            "wind_speed": wind,
            "precipitation": max_rain,
            "email_dispatched_to": recipient_email,
            "dispatch_status": email_result
        }

    return {
        "automated_alert_triggered": False,
        "status": "Atmospheric conditions are stable. Safe for crop spraying and field operations.",
        "wind_speed": wind,
        "temperature": temp
    }


# ==============================================================================
# PROACTIVE WEATHER MONITORING DAEMON & AUTOMATED ALERTS
# ==============================================================================

async def execute_proactive_weather_monitoring(force_check: bool = False) -> dict:
    """
    Proactively monitors hyper-local weather conditions across all registered farmers' agricultural locations.
    Detects heavy rainfall, thunderstorms, strong winds, heatwaves, or extreme temperatures.
    Dispatches automated email alerts and in-app notifications with persistent deduplication.
    """
    from database import db, profiles_collection, weather_alert_logs_collection, is_mongo_online
    import logging
    logger = logging.getLogger("uvicorn")

    scanned_farmers = 0
    alerts_triggered = 0
    alerts_suppressed = 0
    dispatched_details = []

    # 1. Fetch registered farmers (include coordinates & exclude soft-deleted records)
    farmers_to_scan = []
    if is_mongo_online:
        try:
            cursor = profiles_collection.find(
                not_deleted_mongo_filter({"role": "farmer"}),
                {"id": 1, "email": 1, "full_name": 1, "region": 1, "location": 1, "lat": 1, "lon": 1, "latitude": 1, "longitude": 1, "_id": 0},
            )
            farmers_to_scan = await cursor.to_list(length=200)
        except Exception as e:
            logger.warning("Error querying farmers for proactive weather scan: %s", e)

    # Fall back only when an explicit DEFAULT_ALERT_EMAIL is configured in env (never fabricate demo farmers)
    if not farmers_to_scan:
        fallback_email = os.getenv("DEFAULT_ALERT_EMAIL", "").strip()
        if fallback_email and "@" in fallback_email:
            farmers_to_scan = [
                {
                    "id": "configured-alert-recipient",
                    "email": fallback_email,
                    "full_name": "Configured Alert Recipient",
                    "region": "Andhra Pradesh",
                    "lat": 15.8281,
                    "lon": 78.0373,
                }
            ]

    for farmer in farmers_to_scan:
        farmer_email = farmer.get("email")
        if not farmer_email or "@" not in farmer_email:
            continue

        scanned_farmers += 1
        farmer_id = farmer.get("id", str(uuid.uuid4()))
        farmer_name = farmer.get("full_name", "Farmer")
        location_name = farmer.get("region") or farmer.get("location") or "Andhra Pradesh"
        lat = farmer.get("lat") if farmer.get("lat") is not None else farmer.get("latitude")
        lon = farmer.get("lon") if farmer.get("lon") is not None else farmer.get("longitude")

        try:
            # Query weather for this farmer's specific location
            weather_payload = await get_weather(WeatherRequest(region=location_name, lat=lat, lon=lon))
            current = weather_payload.get("current", {})
            temp = float(current.get("temperature", 30.0))
            wind = float(current.get("wind_speed", 10.0))
            condition = str(current.get("condition", "Clear"))
            weather_code = int(current.get("weather_code", 0))

            forecast = weather_payload.get("forecast", [])
            max_rain = 0.0
            has_forecast_thunder = False
            max_forecast_temp = temp

            for day in forecast[:3]:
                rain_val = day.get("precipitation") or day.get("rain_mm") or 0.0
                if isinstance(rain_val, (int, float)) and rain_val > max_rain:
                    max_rain = float(rain_val)
                cond_text = str(day.get("condition", "")).lower()
                if "thunder" in cond_text or day.get("weather_code") in (95, 96, 99):
                    has_forecast_thunder = True
                f_temp_raw = day.get("temp_max", day.get("temperature", 30.0))
                f_temp = float(f_temp_raw) if f_temp_raw is not None else 30.0
                if f_temp > max_forecast_temp:
                    max_forecast_temp = f_temp

            # Evaluate adverse conditions
            alert_type = None
            alert_title = None
            severity = "WARNING"
            advisory = ""

            # Check 1: Thunderstorm
            if has_forecast_thunder or (200 <= weather_code < 300) or ("thunder" in condition.lower()):
                alert_type = "thunderstorm"
                alert_title = "Severe Thunderstorm Warning"
                severity = "CRITICAL"
                advisory = (
                    "Severe thunderstorms forecast in your farming area. Discontinue precision drone and pump spraying immediately. "
                    "Disconnect electrical motor pumps and shelter farm equipment and livestock in secure dry sheds."
                )
            # Check 2: Heavy Rainfall (>15 mm)
            elif max_rain > 15.0 or "heavy rain" in condition.lower():
                alert_type = "heavy_rainfall"
                alert_title = f"Heavy Rainfall Advisory ({max_rain:.1f} mm Expected)"
                severity = "CRITICAL" if max_rain > 30.0 else "WARNING"
                advisory = (
                    f"Forecast predicts significant precipitation ({max_rain:.1f} mm). Ensure all field drainage canals, trenches, "
                    "and bunds are clear to avoid root zone waterlogging. Halt nitrogenous and soluble fertilizer broadcasting to prevent runoff."
                )
            # Check 3: Strong Winds (>28 km/h)
            elif wind > 28.0:
                alert_type = "strong_winds"
                alert_title = f"High Wind Warning ({wind:.1f} km/h)"
                severity = "WARNING"
                advisory = (
                    f"Strong wind gusts of {wind:.1f} km/h detected. Strictly avoid aerial drone spraying to prevent chemical drift. "
                    "Provide physical staking or earth-mounding support for standing crops (banana, maize, papaya) to avoid lodging."
                )
            # Check 4: Extreme Heat / Heatwave (>38°C)
            elif temp > 38.0 or max_forecast_temp > 40.0:
                alert_type = "heatwave"
                alert_title = f"Extreme Heat & Thermal Stress Advisory ({max(temp, max_forecast_temp):.1f}°C)"
                severity = "WARNING"
                advisory = (
                    f"High ambient temperatures reaching {max(temp, max_forecast_temp):.1f}°C. Schedule light drip irrigation during early "
                    "morning (05:00 - 08:00 AM) or post-sunset to prevent moisture shock and flower/fruit drop. Retain mulch layer on topsoil."
                )
            # Check 5: Extreme Cold / Frost (<6°C)
            elif temp < 6.0:
                alert_type = "frost"
                alert_title = f"Frost & Cold Temperature Warning ({temp:.1f}°C)"
                severity = "WARNING"
                advisory = (
                    f"Cold front with low temperatures of {temp:.1f}°C. Irrigate standing plots lightly in the evening to maintain higher soil heat "
                    "capacity. Protect vulnerable young horticultural seedlings with low-tunnel plastic or straw mulch."
                )

            # If force_check is enabled and conditions are normal, generate an advisory
            if not alert_type and force_check:
                alert_type = "proactive_advisory"
                alert_title = "Proactive Agro-Meteorological Advisory"
                severity = "INFO"
                advisory = (
                    f"Current conditions in {location_name}: {condition}, {temp:.1f}°C, Wind {wind:.1f} km/h. "
                    "Weather is favorable for standard intercultural operations and precision drone spraying."
                )

            if alert_type:
                # Persistent deduplication check in weather_alert_logs
                dedup_key = f"weather_proactive_{farmer_id}_{alert_type}_{datetime.date.today().isoformat()}"
                is_duplicate = False

                if not force_check and is_mongo_online:
                    try:
                        cutoff_18h = datetime.datetime.utcnow() - datetime.timedelta(hours=18)
                        existing_log = await weather_alert_logs_collection.find_one({
                            "farmer_id": farmer_id,
                            "alert_type": alert_type,
                            "created_at": {"$gte": cutoff_18h}
                        })
                        if existing_log:
                            is_duplicate = True
                    except Exception as e:
                        logger.warning(f"Weather alert dedup check error: {e}")

                if is_duplicate:
                    alerts_suppressed += 1
                    logger.info(f"[WEATHER PROACTIVE] Suppressed duplicate {alert_type} alert for {farmer_email}")
                    continue

                # Dispatch automated email via Brevo
                email_result = await send_weather_alert_email(
                    to_email=farmer_email,
                    farmer_name=farmer_name,
                    location_name=location_name,
                    alert_title=alert_title,
                    alert_type=alert_type,
                    severity=severity,
                    current_temp=temp,
                    wind_speed=wind,
                    precipitation=max_rain,
                    condition=condition,
                    advisory=advisory
                )

                # Record in persistent weather alert logs
                if is_mongo_online:
                    try:
                        await weather_alert_logs_collection.insert_one({
                            "farmer_id": farmer_id,
                            "farmer_email": farmer_email,
                            "farmer_name": farmer_name,
                            "location": location_name,
                            "alert_title": alert_title,
                            "alert_type": alert_type,
                            "severity": severity,
                            "temp": temp,
                            "wind_speed": wind,
                            "precipitation": max_rain,
                            "condition": condition,
                            "dispatch_mode": email_result.get("mode", "unknown"),
                            "status": email_result.get("status", "unknown"),
                            "created_at": datetime.datetime.utcnow()
                        })
                    except Exception as e:
                        logger.warning(f"Failed to record weather alert log: {e}")

                # Real-time WebSocket broadcast to notification center
                try:
                    from api_routes import manager
                    await manager.broadcast("notifications", "INSERT", {
                        "id": f"notif-w-{uuid.uuid4().hex[:8]}",
                        "user_id": farmer_id,
                        "title": alert_title,
                        "message": advisory,
                        "type": "weather_alert",
                        "severity": severity,
                        "created_at": datetime.datetime.utcnow().isoformat()
                    })
                except Exception:
                    pass

                alerts_triggered += 1
                dispatched_details.append({
                    "farmer_email": farmer_email,
                    "location": location_name,
                    "alert_title": alert_title,
                    "status": email_result.get("status")
                })
        except Exception as e:
            logger.error(f"Error scanning weather for farmer {farmer_email}: {e}")

    return {
        "scanned_farmers": scanned_farmers,
        "alerts_triggered": alerts_triggered,
        "alerts_suppressed": alerts_suppressed,
        "dispatched_details": dispatched_details,
        "timestamp": datetime.datetime.utcnow().isoformat()
    }


async def run_proactive_weather_daemon():
    """Background daemon running continuously to monitor weather for farmers."""
    import logging
    logger = logging.getLogger("uvicorn")
    logger.info("[WEATHER DAEMON] Proactive weather monitoring daemon initialized.")
    # Wait 15 seconds after startup before the first run
    await asyncio.sleep(15)
    while True:
        try:
            logger.info("[WEATHER DAEMON] Executing periodic proactive weather scan...")
            summary = await execute_proactive_weather_monitoring(force_check=False)
            logger.info(f"[WEATHER DAEMON] Scan results: triggered={summary.get('alerts_triggered')}, suppressed={summary.get('alerts_suppressed')}")
        except Exception as e:
            logger.error(f"[WEATHER DAEMON] Exception in daemon loop: {e}")
        # Sleep for 45 minutes between runs
        await asyncio.sleep(45 * 60)


class ProactiveMonitoringTriggerRequest(BaseModel):
    force_check: Optional[bool] = False

@weather_router.post("/api/weather/run-proactive-monitoring")
async def trigger_proactive_monitoring(req: Optional[ProactiveMonitoringTriggerRequest] = None, authorization: Optional[str] = Header(None)):
    """
    Administrative endpoint to trigger a proactive weather scan across all registered farmers.
    """
    from api_routes import _require_admin
    _require_admin(authorization)
    force = req.force_check if req else False
    summary = await execute_proactive_weather_monitoring(force_check=force)
    return {
        "success": True,
        "message": "Proactive weather monitoring executed successfully.",
        "summary": summary
    }

class FertilizerChatRequest(BaseModel):
    message: str
    language: Optional[str] = None
    farm_context: Optional[str] = None

@weather_router.post("/api/fertilizer-chat")
async def fertilizer_chat(req: FertilizerChatRequest):
    groq_api = os.getenv("GROQ_API_KEY")
    if not groq_api:
        raise HTTPException(status_code=503, detail="AI fertilizer advisor unavailable (GROQ_API_KEY not configured).")
    client = Groq(api_key=groq_api)

    has_telugu = bool(re.search(r"[\u0C00-\u0C7F]", req.message or ""))
    reply_lang = "te" if (req.language == "te" or has_telugu) else "en"
    lang_note = (
        "Reply naturally in clear Telugu Unicode (keep product names, chemical names, NPK ratios, and dosages exact)."
        if reply_lang == "te"
        else "Reply naturally in clear English under 150 words."
    )
    ctx_note = f"\nUse ONLY these live farm details when relevant (never invent missing records):\n{req.farm_context.strip()[:2200]}" if (req.farm_context and req.farm_context.strip()) else ""

    candidate_models = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]
    async with GROQ_SEMAPHORE:
        for model_name in candidate_models:
            try:
                def do_chat():
                    return client.chat.completions.create(
                        messages=[
                            {"role": "system", "content": f"You are an expert agricultural advisor specializing in fertilizers, soil health, and crop nutrition for Indian farmers. {lang_note}{ctx_note}"},
                            {"role": "user", "content": req.message}
                        ],
                        model=model_name,
                        max_tokens=512
                    )
                resp = await asyncio.to_thread(do_chat)
                answer = resp.choices[0].message.content or ""
                if answer.strip():
                    return {"reply": answer.strip(), "language": reply_lang, "model": model_name}
            except Exception as e:
                print(f"Fertilizer chat exception with {model_name}: {e}")

    raise HTTPException(
        status_code=503,
        detail="Could not retrieve live fertilizer advisory from the AI service. Please try again later."
    )


class VoiceAssistRequest(BaseModel):
    question: str
    language: str = "en"
    screen_context: Optional[str] = ""
    interactive_elements: Optional[str] = ""
    current_path: Optional[str] = ""
    conversation_history: Optional[list] = None
    screen_image_base64: Optional[str] = None
    include_server_snapshot: Optional[bool] = True


class VoiceTranscribeRequest(BaseModel):
    audio_base64: str
    mime_type: Optional[str] = "audio/webm"
    language: Optional[str] = "auto"  # "auto" | "te" | "en"


_UNSAFE_ACTION_RE = re.compile(
    r"\b(cancel\s+request|cancel\s+booking|cancel\s+order|delete|remove|reject|confirm\s*&\s*submit|submit\s+booking|place\s+order|logout|log\s*out|sign\s*out|pay\s+now|mark\s+spraying\s+completed)\b",
    re.IGNORECASE,
)


def _detect_telugu_script(text: str) -> bool:
    return bool(re.search(r"[\u0C00-\u0C7F]", text or ""))


async def _build_owner_scoped_live_snapshot(auth_user: Optional[dict]) -> dict:
    """
    Build a compact, non-deleted, strictly owner-scoped live backend snapshot with exact
    server-computed counts so the voice assistant never guesses counts or leaks private data.
    Always reads `_db_mod.is_mongo_online` dynamically (never a stale value import).
    """
    import database as _db_mod
    from database import (
        crops_collection,
        orders_collection,
        drone_bookings_collection,
        bulk_orders_collection,
        market_prices_collection,
        government_schemes_collection,
        spray_providers_collection,
        notifications_collection,
        crop_traceability_collection,
    )
    from api_routes import IN_MEMORY_TABLES
    import spray_routes

    uid = (auth_user or {}).get("sub")
    role = (auth_user or {}).get("role")

    snapshot: dict = {
        "authenticated": bool(uid),
        "role": role,
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "source_modes": {},
        "counts": {},
        "crops": [],
        "market_prices": [],
        "spray_providers": [],
        "government_schemes": [],
        "orders": [],
        "drone_bookings": [],
        "bulk_orders": [],
        "notifications": [],
        "traceability": [],
        "data_sources": [],
    }

    def _matches_query(rec: dict, query: dict) -> bool:
        for k, v in query.items():
            if k == "$or" and isinstance(v, list):
                if not any(_matches_query(rec, clause) for clause in v if isinstance(clause, dict)):
                    return False
            elif str(rec.get(k)) != str(v):
                return False
        return True

    def _status_counts(items: list, field: str = "status") -> dict:
        out: dict = {"total": len(items)}
        for it in items:
            st = str(it.get(field) or it.get("demand_status") or "").strip().lower()
            if st:
                out[st] = out.get(st, 0) + 1
        return out

    async def safe_fetch(col_name: str, col, query: dict, limit: int = 30, sort_field: Optional[str] = None):
        mongo_ok = False
        items = []
        if _db_mod.is_mongo_online:
            try:
                cur = col.find(not_deleted_mongo_filter(query), {"_id": 0, "password": 0})
                if sort_field:
                    cur = cur.sort(sort_field, -1)
                items = await cur.limit(limit).to_list(length=limit)
                mongo_ok = True
                snapshot["source_modes"][col_name] = "mongodb_live"
            except Exception:
                _db_mod.mark_mongo_offline()
                mongo_ok = False
        if not mongo_ok:
            snapshot["source_modes"][col_name] = "in_memory_fallback"
            mem_source = (
                spray_routes.IN_MEMORY_BOOKINGS
                if col_name == "drone_bookings"
                else (spray_routes.DEFAULT_PROVIDERS if col_name == "spray_providers" else IN_MEMORY_TABLES.get(col_name, []))
            )
            items = [r for r in mem_source if is_active_record(r)]
            if query:
                items = [r for r in items if _matches_query(r, query)]
            items = items[:limit]
        return items

    crops = await safe_fetch("crops", crops_collection, {}, limit=40)
    snapshot["crops"] = [
        {
            "id": c.get("id"),
            "name": c.get("name") or c.get("crop_name"),
            "crop_type": c.get("crop_type"),
            "price": c.get("price") or c.get("expected_price"),
            "unit": c.get("unit", "kg"),
            "quantity": c.get("available_quantity", c.get("quantity")),
            "location": c.get("location") or c.get("region"),
            "status": c.get("production_status") or c.get("status"),
            "harvest_date": c.get("expected_harvest_date") or c.get("harvest_date"),
        }
        for c in crops
    ]
    snapshot["counts"]["crops"] = len(snapshot["crops"])
    if snapshot["crops"]:
        snapshot["data_sources"].append("crops")

    market_prices = await safe_fetch("market_prices", market_prices_collection, {}, limit=40, sort_field="date")
    snapshot["market_prices"] = [
        {
            "crop_name": m.get("crop_name") or m.get("name"),
            "price": m.get("price") or m.get("modal_price"),
            "msp": m.get("msp"),
            "unit": m.get("unit", "kg"),
            "market": m.get("market") or m.get("district"),
            "state": m.get("state"),
            "date": m.get("date"),
        }
        for m in market_prices
    ]
    snapshot["counts"]["market_prices"] = len(snapshot["market_prices"])
    if snapshot["market_prices"]:
        snapshot["data_sources"].append("market_prices")

    providers = await safe_fetch("spray_providers", spray_providers_collection, {"is_available": True}, limit=20)
    snapshot["spray_providers"] = [
        {
            "id": p.get("id"),
            "provider_name": p.get("provider_name"),
            "service_type": p.get("service_type"),
            "rate_per_acre": p.get("rate_per_acre"),
            "service_region": p.get("service_region"),
            "rating": p.get("rating"),
        }
        for p in providers
    ]
    snapshot["counts"]["spray_providers"] = len(snapshot["spray_providers"])
    if snapshot["spray_providers"]:
        snapshot["data_sources"].append("spray_providers")

    schemes = await safe_fetch("government_schemes", government_schemes_collection, {}, limit=20)
    snapshot["government_schemes"] = [
        {
            "id": s.get("id"),
            "title": s.get("title"),
            "category": s.get("category"),
            "eligibility": s.get("eligibility"),
        }
        for s in schemes
    ]
    snapshot["counts"]["government_schemes"] = len(snapshot["government_schemes"])
    if snapshot["government_schemes"]:
        snapshot["data_sources"].append("government_schemes")

    trace_rows = await safe_fetch("crop_traceability", crop_traceability_collection, {}, limit=15)
    snapshot["traceability"] = [
        {
            "crop_name": t.get("crop_name"),
            "farm_location": t.get("farm_location"),
            "sowing_date": t.get("sowing_date"),
            "harvest_date": t.get("harvest_date"),
            "certification_type": t.get("certification_type"),
        }
        for t in trace_rows
    ]
    if snapshot["traceability"]:
        snapshot["data_sources"].append("crop_traceability")

    # Strictly owner-scoped private records — NEVER expose another user's records!
    if uid:
        if role == "farmer":
            ord_q = {"farmer_id": uid}
            bk_q = {"farmer_id": uid}
        elif role == "consumer":
            ord_q = {"$or": [{"consumer_id": uid}, {"customer_id": uid}]}
            # Scope consumer bookings strictly to matching provider_id or farmer_id (never expose all providers!)
            bk_q = {"$or": [{"provider_id": uid}, {"farmer_id": uid}]}
        else:
            ord_q = {"$or": [{"farmer_id": uid}, {"consumer_id": uid}, {"customer_id": uid}]}
            bk_q = {"farmer_id": uid}

        orders = await safe_fetch("orders", orders_collection, ord_q, limit=50, sort_field="created_at")
        snapshot["orders"] = [
            {
                "id": o.get("id"),
                "crop_name": o.get("crop_name"),
                "quantity": o.get("quantity"),
                "price_per_kg": o.get("price_per_kg"),
                "total_price": o.get("total_price"),
                "status": o.get("status"),
                "buyer_name": o.get("consumer_name"),
                "farmer_name": o.get("farmer_name"),
                "delivery_address": o.get("delivery_address"),
                "rejection_reason": o.get("rejection_reason"),
                "created_at": o.get("created_at"),
            }
            for o in orders
        ]
        snapshot["counts"]["orders"] = _status_counts(snapshot["orders"])
        if snapshot["orders"]:
            snapshot["data_sources"].append("orders")

        bookings = await safe_fetch("drone_bookings", drone_bookings_collection, bk_q, limit=50, sort_field="created_at")
        snapshot["drone_bookings"] = [
            {
                "booking_id": b.get("booking_id") or b.get("id"),
                "crop": b.get("crop"),
                "spray_type": b.get("spray_type"),
                "field_area": b.get("field_area"),
                "booking_date": b.get("booking_date"),
                "preferred_time": b.get("preferred_time"),
                "provider_name": b.get("provider_name"),
                "estimated_cost": b.get("estimated_cost"),
                "status": b.get("status"),
                "rejection_reason": b.get("rejection_reason"),
                "cancellation_reason": b.get("cancellation_reason"),
            }
            for b in bookings
        ]
        snapshot["counts"]["drone_bookings"] = _status_counts(snapshot["drone_bookings"])
        if snapshot["drone_bookings"]:
            snapshot["data_sources"].append("drone_bookings")

        # Filter bulk orders in the DB query itself (never drop owner records via premature limit!)
        bulk_q = {"$or": [{"farmer_id": uid}, {"customer_id": uid}, {"consumer_id": uid}, {"status": "open"}]}
        bulk = await safe_fetch("bulk_orders", bulk_orders_collection, bulk_q, limit=30, sort_field="created_at")
        snapshot["bulk_orders"] = [
            {
                "id": b.get("id"),
                "crop_name": b.get("crop_name"),
                "quantity_required": b.get("quantity_required"),
                "fulfilled_quantity": b.get("fulfilled_quantity"),
                "remaining_quantity": b.get("remaining_quantity"),
                "progress_pct": b.get("progress_pct"),
                "unit": b.get("unit", "kg"),
                "region": b.get("region"),
                "status": b.get("status"),
            }
            for b in bulk
        ]
        snapshot["counts"]["bulk_orders"] = _status_counts(snapshot["bulk_orders"])
        if snapshot["bulk_orders"]:
            snapshot["data_sources"].append("bulk_orders")

        notifs = await safe_fetch("notifications", notifications_collection, {"user_id": uid}, limit=15, sort_field="created_at")
        snapshot["notifications"] = [
            {
                "id": n.get("id"),
                "title": n.get("title"),
                "type": n.get("type"),
                "severity": n.get("severity"),
                "read": bool(n.get("read")),
                "created_at": n.get("created_at"),
            }
            for n in notifs
        ]
        snapshot["counts"]["notifications"] = {
            "total": len(snapshot["notifications"]),
            "unread": sum(1 for n in snapshot["notifications"] if not n["read"]),
        }
        if snapshot["notifications"]:
            snapshot["data_sources"].append("notifications")

    return snapshot


_TTS_CACHE: dict = {}
_TTS_CACHE_MAX = 64


class VoiceTTSRequest(BaseModel):
    text: str
    language: Optional[str] = "auto"  # "auto" | "te" | "en"
    voice: Optional[str] = None


def _is_edge_tts_available() -> bool:
    try:
        import edge_tts  # noqa: F401
        return True
    except Exception:
        return False


def _clean_text_for_tts(text: str, lang: str) -> str:
    s = re.sub(r"```[\s\S]*?```", "", text or "")
    s = re.sub(r"[*_#`~•]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if lang == "te":
        s = re.sub(r"₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*/\s*(?:kg|Kg)", r"\1 రూపాయలు కిలోకు", s)
        s = re.sub(r"₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*/\s*(?:acre|ac)", r"\1 రూపాయలు ఎకరాకు", s, flags=re.IGNORECASE)
        s = re.sub(r"₹\s*", "రూపాయలు ", s)
        s = s.replace("°C", " డిగ్రీల సెల్సియస్").replace("%", " శాతం")
        s = re.sub(r"km/h", " కిలోమీటర్లు ప్రతి గంటకు", s, flags=re.IGNORECASE)
        s = re.sub(r"\bacres?\b", "ఎకరాలు", s, flags=re.IGNORECASE)
    else:
        s = re.sub(r"₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*/\s*kg", r"\1 rupees per kg", s, flags=re.IGNORECASE)
        s = re.sub(r"₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*/\s*(?:acre|ac)", r"\1 rupees per acre", s, flags=re.IGNORECASE)
        s = re.sub(r"₹\s*", "Rupees ", s)
        s = s.replace("°C", " degrees Celsius").replace("%", " percent")
        s = re.sub(r"km/h", " kilometers per hour", s, flags=re.IGNORECASE)
    return s[:900]


@weather_router.get("/api/voice/capabilities")
async def voice_capabilities():
    groq_ok = bool(os.getenv("GROQ_API_KEY"))
    tts_ok = _is_edge_tts_available()
    return {
        "llm_available": groq_ok,
        "whisper_available": groq_ok,
        "tts_available": tts_ok,
        "tts_voices": {"te": "te-IN-ShrutiNeural", "en": "en-IN-NeerjaNeural"} if tts_ok else {},
        "supported_languages": ["en", "te", "mixed"],
    }


@weather_router.post("/api/voice/tts")
async def voice_tts(req: VoiceTTSRequest):
    """
    Server-side Neural Text-to-Speech (edge-tts) so Telugu and Indian English speak naturally
    on every desktop & mobile browser even when the OS has no Telugu voice pack installed.
    """
    from fastapi.responses import Response
    try:
        import edge_tts
    except Exception:
        raise HTTPException(status_code=503, detail="Neural TTS engine (edge-tts) is not installed on server.")

    raw_text = (req.text or "").strip()
    if not raw_text:
        raise HTTPException(status_code=400, detail="Text is required for speech synthesis.")

    req_lang = (req.language or "auto").lower()
    if req_lang == "te" or (req_lang == "auto" and _detect_telugu_script(raw_text)):
        lang = "te"
    elif req_lang == "en":
        lang = "en"
    else:
        lang = "te" if _detect_telugu_script(raw_text) else "en"

    clean_text = _clean_text_for_tts(raw_text, lang)
    if not clean_text:
        raise HTTPException(status_code=400, detail="No speakable text provided.")

    candidate_voices = (
        [req.voice] if req.voice else (["te-IN-ShrutiNeural", "te-IN-MohanNeural"] if lang == "te" else ["en-IN-NeerjaNeural", "en-IN-PrabhatNeural"])
    )
    cache_key = (lang, candidate_voices[0], clean_text)
    if cache_key in _TTS_CACHE:
        return Response(content=_TTS_CACHE[cache_key], media_type="audio/mpeg", headers={"X-TTS-Cache": "HIT", "X-TTS-Voice": candidate_voices[0]})

    last_err = None
    for idx, voice_name in enumerate(candidate_voices):
        t0 = time.perf_counter()
        try:
            async def _stream_tts():
                comm = edge_tts.Communicate(clean_text, voice_name)
                audio_chunks = []
                async for msg in comm.stream():
                    if msg.get("type") == "audio":
                        audio_chunks.append(msg["data"])
                return b"".join(audio_chunks)

            audio_bytes = await asyncio.wait_for(_stream_tts(), timeout=12.0)
            lat_ms = (time.perf_counter() - t0) * 1000.0
            if audio_bytes:
                if len(_TTS_CACHE) >= _TTS_CACHE_MAX:
                    oldest_key = next(iter(_TTS_CACHE))
                    _TTS_CACHE.pop(oldest_key, None)
                _TTS_CACHE[cache_key] = audio_bytes
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("edge_tts", voice_name, ok=True, latency_ms=lat_ms, fallback_used=(idx > 0), module="voice")
                return Response(content=audio_bytes, media_type="audio/mpeg", headers={"X-TTS-Cache": "MISS", "X-TTS-Voice": voice_name})
        except Exception as exc:
            last_err = exc
            lat_ms = (time.perf_counter() - t0) * 1000.0
            from monitoring import monitoring_service
            monitoring_service.record_ai_call("edge_tts", voice_name, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), error=str(exc), module="voice")
            logger.warning("edge-tts failed with %s: %s", voice_name, exc)

    raise HTTPException(status_code=503, detail=f"Speech synthesis unavailable: {last_err}")


@weather_router.get("/api/voice/live-summary")
async def voice_live_summary(authorization: Optional[str] = Header(None)):
    """Single compact owner-scoped live summary endpoint for cross-module voice awareness."""
    from api_routes import extract_token_user
    auth_user = extract_token_user(authorization)
    return await _build_owner_scoped_live_snapshot(auth_user)


@weather_router.post("/api/voice/transcribe")
async def voice_transcribe(req: VoiceTranscribeRequest):
    """
    Accurate Telugu / English / Code-Switched Speech-to-Text via Groq Whisper.
    Accepts base64-encoded audio (e.g., audio/webm, audio/mp4, audio/wav) and auto-detects language.
    """
    import base64

    groq_api = os.getenv("GROQ_API_KEY")
    if not groq_api:
        raise HTTPException(
            status_code=503,
            detail="Server speech transcription is not configured (missing GROQ_API_KEY). Use browser speech recognition.",
        )

    raw_b64 = (req.audio_base64 or "").strip()
    if len(raw_b64) > _MAX_BASE64_BYTES:
        raise HTTPException(status_code=413, detail="Audio payload exceeds maximum allowed size.")
    if "," in raw_b64:
        raw_b64 = raw_b64.split(",", 1)[1]
    if not raw_b64:
        raise HTTPException(status_code=400, detail="Audio payload is empty.")

    try:
        audio_bytes = base64.b64decode(raw_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 audio payload.")

    if len(audio_bytes) < 256:
        raise HTTPException(status_code=400, detail="Recorded audio clip is too short.")

    mime = (req.mime_type or "audio/webm").lower()
    ext = "webm"
    if "mp4" in mime or "m4a" in mime:
        ext = "m4a"
    elif "wav" in mime:
        ext = "wav"
    elif "ogg" in mime:
        ext = "ogg"
    elif "mpeg" in mime or "mp3" in mime:
        ext = "mp3"

    client = _get_groq_client(groq_api)
    lang_hint = req.language if req.language in ("te", "en") else None
    domain_prompt = (
        "AgriTech farming assistant. Common terms: tomato, టమాటా, rice, వరి, cotton, పత్తి, chili, మిర్చి, "
        "drone booking, డ్రోన్ బుకింగ్, status, స్టేటస్, price, ధర, MSP, weather, వాతావరణం, disease, వ్యాధి, yield, దిగుబడి."
    )

    async with GROQ_SEMAPHORE:
        for idx, model_name in enumerate(("whisper-large-v3-turbo", "whisper-large-v3")):
            t0 = time.perf_counter()
            try:
                def do_transcribe():
                    bio = io.BytesIO(audio_bytes)
                    bio.name = f"voice_input.{ext}"
                    kwargs = {
                        "file": (bio.name, bio.read()),
                        "model": model_name,
                        "prompt": domain_prompt,
                        "response_format": "verbose_json",
                        "temperature": 0.0,
                    }
                    if lang_hint:
                        kwargs["language"] = lang_hint
                    return client.audio.transcriptions.create(**kwargs)

                resp = await asyncio.to_thread(do_transcribe)
                lat_ms = (time.perf_counter() - t0) * 1000.0
                text = (getattr(resp, "text", None) or (resp.get("text") if isinstance(resp, dict) else "") or "").strip()
                det_lang = (getattr(resp, "language", None) or (resp.get("language") if isinstance(resp, dict) else "") or "").lower()
                if text:
                    from monitoring import monitoring_service
                    monitoring_service.record_ai_call("groq_whisper", model_name, ok=True, latency_ms=lat_ms, fallback_used=(idx > 0), module="voice")
                    is_te = _detect_telugu_script(text) or det_lang.startswith("te") or det_lang == "telugu"
                    return {
                        "transcript": text,
                        "language": "te" if is_te else "en",
                        "raw_language": det_lang or (lang_hint or "unknown"),
                        "provider": f"groq-{model_name}",
                    }
            except Exception as exc:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq_whisper", model_name, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), error=str(exc), module="voice")
                logger.warning("Groq Whisper exception with %s: %s", model_name, exc)

    raise HTTPException(
        status_code=503,
        detail="Could not transcribe audio right now. Please try speaking again or type your question.",
    )


def _parse_voice_agent_json(raw_text: str) -> dict:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict) and isinstance(parsed.get("reply"), str):
            raw_actions = parsed.get("actions") if isinstance(parsed.get("actions"), list) else []
            safe_actions = []
            for act in raw_actions[:4]:
                if not isinstance(act, dict):
                    continue
                act_type = str(act.get("type", "")).strip().lower()
                if act_type not in {"click", "open_dropdown", "select_option", "type_input", "clear_input", "scroll", "navigate"}:
                    continue
                label = str(act.get("label") or act.get("target") or "")
                needs_confirm = bool(act.get("requires_confirmation")) or bool(_UNSAFE_ACTION_RE.search(label))
                safe_actions.append({
                    "type": act_type,
                    "target": str(act.get("target") or ""),
                    "label": label,
                    "value": str(act.get("value") or ""),
                    "requiresConfirmation": needs_confirm,
                })
            return {"reply": parsed["reply"].strip(), "actions": safe_actions}
    except Exception:
        pass
    return {"reply": cleaned, "actions": []}


@weather_router.post("/api/voice/assist")
async def voice_assist(req: VoiceAssistRequest, authorization: Optional[str] = Header(None)):
    """
    Dynamic bilingual (Telugu / English / Tenglish) screen-reading & UI-operating voice assistant endpoint.
    Combines exact LIVE SCREEN CONTEXT with strictly owner-scoped non-deleted backend records.
    Never invents missing data or translates IDs/prices/crop names inaccurately.
    """
    groq_api = os.getenv("GROQ_API_KEY")
    if not groq_api:
        raise HTTPException(status_code=503, detail="GROQ_API_KEY is not configured on the backend.")

    from api_routes import extract_token_user
    auth_user = extract_token_user(authorization)

    lang = "te" if (req.language == "te" or _detect_telugu_script(req.question)) else "en"
    lang_instruction = (
        "Respond naturally in warm, conversational Telugu Unicode (తెలుగు), like a helpful Telugu agricultural officer. "
        "Do NOT translate literally word-for-word from English. "
        "Preserve technical values, booking/order IDs, crop names (when specific varieties), exact ₹ prices, dates, and units accurately without distortion."
        if lang == "te"
        else "Respond naturally in concise, warm spoken English (like a knowledgeable agricultural assistant). "
             "Cite exact numbers, IDs, crop names, prices, statuses, and reasons directly from the live data."
    )

    system_prompt = (
        "You are AgroSmart AI's LIVE screen-aware bilingual voice assistant inside an active farming web application.\n"
        f"{lang_instruction}\n"
        "You can BOTH answer questions from LIVE SCREEN CONTEXT + LIVE USER DATABASE SNAPSHOT AND trigger UI actions on INTERACTIVE CONTROLS.\n"
        "STRICT GROUNDING RULES:\n"
        "1. NEVER invent, guess, extrapolate, or alter any crop name, disease diagnosis, price, MSP, yield prediction, booking ID, booking status, order destination, weather reading, buyer name, count, or rejection reason.\n"
        "2. ALWAYS prioritize what is ACTUALLY displayed on the CURRENT ROUTE (LIVE SCREEN CONTEXT) and server-computed `counts`. Latest data ALWAYS overrides ANY numbers/statuses mentioned in prior conversation turns.\n"
        "3. If the requested information is NOT present in either context, explicitly say in the user's language that this information could not be retrieved or is not currently displayed on screen.\n"
        "4. On spray-booking pages, 'pending' or 'rejected' means spray bookings, NOT marketplace orders. On Demand & Supply, distinguish Production Availability, Market Demand, Regions/Shortages, and Bulk Buyers.\n"
        "5. If the user explicitly asks to click a button/tab/filter, open a dropdown, select an option, type/search, or scroll, include the matching control ref (like 'e5') in `actions`. NEVER trigger navigation or tab-switching when the user is asking a data, count, name, price, or status question!\n"
        "6. For destructive/financial/submission buttons (Cancel request, Reject, Submit, Delete, Logout, Place Order), set `requires_confirmation`: true.\n"
        "7. Avoid repeating greetings, generic descriptions, or canned disclaimers like 'Here are the details' without providing the actual values.\n"
        "8. Output ONLY valid JSON: "
        '{"reply":"...","actions":[{"type":"click|open_dropdown|select_option|type_input|clear_input|scroll|navigate","target":"e5","label":"Pending","value":"","requires_confirmation":false}]}'
    )

    messages = [{"role": "system", "content": system_prompt}]
    if isinstance(req.conversation_history, list):
        for turn in req.conversation_history[-8:]:
            if isinstance(turn, dict) and turn.get("role") in ("user", "assistant") and turn.get("text"):
                messages.append({"role": turn["role"], "content": str(turn["text"])[:500]})

    context_block = (req.screen_context or "").strip()[:9500]
    controls_block = (req.interactive_elements or "").strip()[:4000]

    server_snapshot = None
    data_sources = []
    if req.include_server_snapshot:
        try:
            server_snapshot = await _build_owner_scoped_live_snapshot(auth_user)
            data_sources = server_snapshot.get("data_sources", [])
        except Exception as exc:
            print(f"Live snapshot enrichment warning: {exc}")

    # Guarantee valid JSON serialization (never truncate JSON strings mid-object!)
    if server_snapshot:
        compact_snap = {
            **server_snapshot,
            "crops": server_snapshot["crops"][:15],
            "market_prices": server_snapshot["market_prices"][:15],
            "orders": server_snapshot["orders"][:15],
            "drone_bookings": server_snapshot["drone_bookings"][:15],
            "bulk_orders": server_snapshot["bulk_orders"][:12],
            "spray_providers": server_snapshot["spray_providers"][:10],
            "government_schemes": server_snapshot["government_schemes"][:10],
            "notifications": server_snapshot["notifications"][:8],
            "traceability": server_snapshot["traceability"][:6],
        }
        snapshot_block = json.dumps(compact_snap, ensure_ascii=False, default=str)
    else:
        snapshot_block = "(Not fetched)"
    text_prompt = (
        f"CURRENT ROUTE: {req.current_path or 'unknown'}\n"
        f"AUTHENTICATED USER: {'yes (role=' + str(auth_user.get('role')) + ')' if auth_user else 'no (do not expose any private user records)'}\n\n"
        f"LIVE SCREEN CONTEXT (HIGHEST PRIORITY — what is currently displayed):\n{context_block or '(No live context captured)'}\n\n"
        f"LIVE USER DATABASE SNAPSHOT (non-deleted, owner-scoped):\n{snapshot_block}\n\n"
        f"INTERACTIVE CONTROLS ON SCREEN:\n{controls_block or '(None indexed)'}\n\n"
        f"USER QUESTION / COMMAND: {req.question.strip()[:700]}\n\n"
        "Return strict JSON with `reply` and `actions`."
    )

    client = _get_groq_client(groq_api)

    # Optional vision pass ONLY if user explicitly enabled screen sharing
    has_image = bool(req.screen_image_base64 and len(req.screen_image_base64) > 100)
    if has_image:
        if len(req.screen_image_base64) > _MAX_BASE64_BYTES:
            raise HTTPException(status_code=413, detail="Screen image payload exceeds maximum allowed size.")
        clean_screen_b64 = req.screen_image_base64.split(",", 1)[1] if "," in req.screen_image_base64 else req.screen_image_base64
        vision_messages = messages + [{
            "role": "user",
            "content": [
                {"type": "text", "text": text_prompt},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{clean_screen_b64}"}},
            ],
        }]
        async with GROQ_SEMAPHORE:
            t0 = time.perf_counter()
            try:
                def do_vision_chat():
                    return client.chat.completions.create(
                        messages=vision_messages,
                        model="meta-llama/llama-4-scout-17b-16e-instruct",
                        max_tokens=650,
                        temperature=0.1,
                    )
                resp = await asyncio.to_thread(do_vision_chat)
                lat_ms = (time.perf_counter() - t0) * 1000.0
                raw = (resp.choices[0].message.content or "").strip() if resp.choices else ""
                if raw:
                    parsed = _parse_voice_agent_json(raw)
                    if parsed["reply"]:
                        from monitoring import monitoring_service
                        monitoring_service.record_ai_call("groq_vision", "meta-llama/llama-4-scout-17b-16e-instruct", ok=True, latency_ms=lat_ms, module="voice")
                        return {
                            "reply": parsed["reply"],
                            "actions": parsed["actions"],
                            "language": lang,
                            "model": "meta-llama/llama-4-scout-17b-16e-instruct",
                            "grounded": True,
                            "vision_used": True,
                            "data_sources": data_sources,
                        }
            except Exception as e:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq_vision", "meta-llama/llama-4-scout-17b-16e-instruct", ok=False, latency_ms=lat_ms, error=str(e), module="voice")
                logger.warning("Voice assist vision fallback to text: %s", e)

    messages.append({"role": "user", "content": text_prompt})
    candidate_models = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]
    async with GROQ_SEMAPHORE:
        for idx, model_name in enumerate(candidate_models):
            t0 = time.perf_counter()
            try:
                def do_voice_chat():
                    return client.chat.completions.create(
                        messages=messages,
                        model=model_name,
                        max_tokens=650,
                        temperature=0.1,
                    )
                resp = await asyncio.to_thread(do_voice_chat)
                lat_ms = (time.perf_counter() - t0) * 1000.0
                raw = (resp.choices[0].message.content or "").strip() if resp.choices else ""
                if raw:
                    parsed = _parse_voice_agent_json(raw)
                    if parsed["reply"]:
                        from monitoring import monitoring_service
                        monitoring_service.record_ai_call("groq", model_name, ok=True, latency_ms=lat_ms, fallback_used=(idx > 0), module="voice")
                        return {
                            "reply": parsed["reply"],
                            "actions": parsed["actions"],
                            "language": lang,
                            "model": model_name,
                            "grounded": bool(context_block or controls_block or data_sources),
                            "vision_used": False,
                            "data_sources": data_sources,
                        }
            except Exception as e:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq", model_name, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), error=str(e), module="voice")
                logger.warning("Voice assist exception with %s: %s", model_name, e)

    raise HTTPException(status_code=503, detail="AI voice assistant provider is temporarily unavailable.")

class CropDiseaseRequest(BaseModel):
    imageBase64: str
    cropType: str = "crop"

@weather_router.post("/api/crop-disease-scan")
async def crop_disease_scan(req: CropDiseaseRequest):
    groq_api = os.getenv("GROQ_API_KEY")
    if not groq_api:
        raise HTTPException(status_code=503, detail="Vision disease analysis unavailable (GROQ_API_KEY not configured).")
    if not req.imageBase64 or len(req.imageBase64) > _MAX_BASE64_BYTES:
        raise HTTPException(status_code=413 if req.imageBase64 else 400, detail="Invalid or oversized image payload.")
    client = _get_groq_client(groq_api)
    
    image_b64 = req.imageBase64
    if "," in image_b64:
        image_b64 = image_b64.split(",", 1)[1]
        
    crop_hint = req.cropType if req.cropType and req.cropType != "Auto-Detect Crop" else "Field Crop"
    
    prompt_text = (
        f"You are an expert agricultural botanist and plant pathologist. "
        f"Examine the uploaded image pixels carefully. "
        f"1. Identify the crop, plant, leaf, or fruit shown in the image (Hint: {crop_hint}). "
        f"If the photo shows a human face or non-plant object, state the object clearly in the disease field (e.g. 'Human Face Detected - No Plant'). "
        f"2. Diagnose the exact plant disease or confirm healthy state. "
        f"3. Provide output ONLY as valid JSON in this exact structure:\n"
        f"{{\n"
        f'  "disease": "Tomato Early Blight",\n'
        f'  "confidence": 95,\n'
        f'  "severity": "Medium",\n'
        f'  "symptoms": ["Concentric dark spots on leaves", "Yellowing outer margins"],\n'
        f'  "treatment": "Apply Copper Oxychloride (2.5g/L) or Chlorothalonil fungicide.",\n'
        f'  "prevention": "Ensure crop rotation, remove infected foliage, avoid overhead watering."\n'
        f"}}"
    )
    
    async with GROQ_SEMAPHORE:
        for idx, vision_model in enumerate(("meta-llama/llama-4-scout-17b-16e-instruct", "qwen/qwen3.8-27b")):
            t0 = time.perf_counter()
            try:
                def do_vision():
                    return client.chat.completions.create(
                        messages=[
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": prompt_text},
                                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}}
                                ]
                            }
                        ],
                        model=vision_model,
                        max_tokens=450,
                        response_format={"type": "json_object"}
                    )
                resp = await asyncio.to_thread(do_vision)
                lat_ms = (time.perf_counter() - t0) * 1000.0
                raw_content = resp.choices[0].message.content if resp.choices else ""
                data = json.loads(raw_content)
                if not isinstance(data, dict) or not data.get("disease"):
                    from monitoring import monitoring_service
                    monitoring_service.record_ai_call("groq_vision", vision_model, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), malformed_response=True, error="Missing required disease field", module="crop_scanner")
                    continue
                if isinstance(data.get("treatment"), list):
                    data["treatment"] = " ".join(str(x) for x in data["treatment"])
                if isinstance(data.get("prevention"), list):
                    data["prevention"] = " ".join(str(x) for x in data["prevention"])
                conf = data.get("confidence")
                if isinstance(conf, (int, float)):
                    if 0 <= float(conf) <= 1.0:
                        data["confidence"] = int(round(float(conf) * 100))
                    else:
                        data["confidence"] = max(0, min(100, int(round(float(conf)))))
                else:
                    data["confidence"] = 0
                data["model"] = vision_model
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq_vision", vision_model, ok=True, latency_ms=lat_ms, fallback_used=(idx > 0), module="crop_scanner")
                return data
            except json.JSONDecodeError as e:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq_vision", vision_model, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), malformed_response=True, error=str(e), module="crop_scanner")
            except Exception as e:
                lat_ms = (time.perf_counter() - t0) * 1000.0
                from monitoring import monitoring_service
                monitoring_service.record_ai_call("groq_vision", vision_model, ok=False, latency_ms=lat_ms, fallback_used=(idx > 0), error=str(e), module="crop_scanner")
                logger.warning("Vision API exception with %s: %s", vision_model, e)

    # Honest error — never fabricate a fake disease diagnosis when vision models fail
    raise HTTPException(
        status_code=503,
        detail="Vision disease analysis service could not process this image right now. Please check connectivity and try again."
    )
