import { API_BASE } from "@/config";

export interface CurrentWeather {
  temperature: number;
  humidity: number;
  wind_speed: number;
  feels_like: number;
  precipitation?: number;
  weather_code: number;
  condition: string;
}

export interface ForecastDay {
  date: string;
  temp_max: number;
  temp_min: number;
  precipitation: number;
  wind_speed_max: number;
  weather_code: number;
  condition: string;
}

export interface LocationDetails {
  name: string;
  formatted_location?: string;
  village?: string | null;
  city?: string | null;
  mandal?: string | null;
  district?: string | null;
  state?: string | null;
  country?: string;
  latitude?: number;
  longitude?: number;
  detection_mode?: "exact_gps" | "manual";
  verified?: boolean;
  updated_at?: string;
  timezone?: string;
}

export interface WeatherData {
  location: LocationDetails;
  current: CurrentWeather;
  forecast: ForecastDay[];
  source?: string;
  observed_at?: string;
  fetched_at?: string;
  timezone?: string;
  cached?: boolean;
}

export interface WeatherSourceReading {
  provider: string;
  temperature?: number;
  humidity?: number;
  wind_speed?: number;
  condition?: string;
  observed_at?: string;
  fetched_at?: string;
  unavailable?: boolean;
  note?: string;
  error?: string;
}

export interface WeatherComparison {
  location: string;
  coordinates: { lat: number; lon: number };
  temperature_difference_c: number | null;
  sources: WeatherSourceReading[];
}

export const LAST_LOCATION_STORAGE_KEY = "agrosmart_last_location";

const STATE_CENTROIDS: Record<string, { lat: number; lon: number; label: string }> = {
  "andhra pradesh": { lat: 15.8281, lon: 78.0373, label: "Kurnool, Andhra Pradesh" },
  telangana: { lat: 17.385, lon: 78.4867, label: "Hyderabad, Telangana" },
  maharashtra: { lat: 19.076, lon: 72.8777, label: "Mumbai, Maharashtra" },
  punjab: { lat: 30.901, lon: 75.8573, label: "Ludhiana, Punjab" },
  karnataka: { lat: 12.9716, lon: 77.5946, label: "Bengaluru, Karnataka" },
  "tamil nadu": { lat: 13.0827, lon: 80.2707, label: "Chennai, Tamil Nadu" },
  "uttar pradesh": { lat: 26.8467, lon: 80.9462, label: "Lucknow, Uttar Pradesh" },
  "madhya pradesh": { lat: 23.2599, lon: 77.4126, label: "Bhopal, Madhya Pradesh" },
  gujarat: { lat: 23.0225, lon: 72.5714, label: "Ahmedabad, Gujarat" },
  delhi: { lat: 28.6139, lon: 77.209, label: "New Delhi, Delhi" },
};

export function wmoCodeToCondition(code: number): string {
  if (code === 0) return "Clear sky";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 55) return "Drizzle";
  if (code >= 56 && code <= 57) return "Freezing drizzle";
  if (code >= 61 && code <= 63) return "Rain";
  if (code === 65) return "Heavy rain";
  if (code >= 66 && code <= 67) return "Freezing rain";
  if (code >= 71 && code <= 75) return "Snowfall";
  if (code === 77) return "Snow grains";
  if (code >= 80 && code <= 81) return "Rain showers";
  if (code === 82) return "Heavy rain showers";
  if (code >= 85 && code <= 86) return "Snow showers";
  if (code === 95) return "Thunderstorm";
  if (code >= 96) return "Thunderstorm with hail";
  return "Clear";
}

export function wmoCodeToConditionTe(code: number): string {
  if (code === 0) return "స్పష్టమైన ఆకాశం";
  if (code === 1) return "ఎక్కువగా స్పష్టంగా ఉంది";
  if (code === 2) return "పాక్షికంగా మేఘావృతం";
  if (code === 3) return "మేఘావృతం";
  if (code === 45 || code === 48) return "పొగమంచు";
  if (code >= 51 && code <= 55) return "చినుకులు";
  if (code >= 61 && code <= 63) return "వర్షం";
  if (code === 65) return "భారీ వర్షం";
  if (code >= 80 && code <= 81) return "వర్షపు జల్లులు";
  if (code === 82) return "భారీ వర్షపు జల్లులు";
  if (code >= 95) return "ఉరుములతో కూడిన వర్షం";
  return "స్పష్టంగా ఉంది";
}

export function saveLastLocation(loc: {
  lat?: number;
  lon?: number;
  region?: string;
  formatted_location?: string;
  mode?: "exact_gps" | "manual";
}) {
  try {
    localStorage.setItem(LAST_LOCATION_STORAGE_KEY, JSON.stringify({ ...loc, saved_at: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function getSavedLastLocation(): {
  lat?: number;
  lon?: number;
  region?: string;
  formatted_location?: string;
  mode?: "exact_gps" | "manual";
  saved_at?: number;
} | null {
  try {
    const raw = localStorage.getItem(LAST_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function getLastLocationIfFresh(maxAgeMs = 30 * 60 * 1000) {
  const saved = getSavedLastLocation();
  if (!saved || typeof saved.saved_at !== "number") return null;
  if (Date.now() - saved.saved_at > maxAgeMs) return null;
  if (
    (typeof saved.lat === "number" && typeof saved.lon === "number") ||
    Boolean(saved.region?.trim())
  ) {
    return saved;
  }
  return null;
}

async function fetchWithTimeout(url: string, init?: RequestInit, ms = 7000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function reverseGeocodeCoords(lat: number, lon: number): Promise<Partial<LocationDetails>> {
  try {
    const res = await fetchWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      undefined,
      4500
    );
    if (!res.ok) return {};
    const data = await res.json();
    const city = data.city || data.locality || null;
    const village = data.locality && data.locality !== data.city ? data.locality : null;
    const state = data.principalSubdivision || null;
    const district =
      data.localityInfo?.administrative?.find((a: any) => a?.adminLevel === 5 || a?.description?.toLowerCase().includes("district"))?.name ||
      null;
    const parts = [village || city, district && district !== city ? district : null, state].filter(Boolean);
    const formatted = parts.length > 0 ? parts.join(", ") : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    return {
      name: formatted,
      formatted_location: formatted,
      village,
      city,
      district,
      state,
      country: data.countryCode || "IN",
      verified: true,
    };
  } catch {
    return {};
  }
}

async function geocodeRegion(query: string): Promise<{ lat: number; lon: number; details: Partial<LocationDetails> } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  try {
    const res = await fetchWithTimeout(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=1&language=en&format=json`,
      undefined,
      5000
    );
    if (res.ok) {
      const data = await res.json();
      const first = data?.results?.[0];
      if (first && typeof first.latitude === "number" && typeof first.longitude === "number") {
        const parts = [first.name, first.admin1, first.country_code].filter(Boolean);
        return {
          lat: first.latitude,
          lon: first.longitude,
          details: {
            name: parts.slice(0, 2).join(", ") || first.name,
            formatted_location: parts.slice(0, 2).join(", ") || first.name,
            city: first.name,
            state: first.admin1 || null,
            country: first.country_code || "IN",
            verified: true,
          },
        };
      }
    }
  } catch {
    // Fall through to state centroid lookup
  }

  const centroid = STATE_CENTROIDS[trimmed.toLowerCase()];
  if (centroid) {
    return {
      lat: centroid.lat,
      lon: centroid.lon,
      details: {
        name: centroid.label,
        formatted_location: centroid.label,
        state: trimmed,
        country: "IN",
        verified: false,
      },
    };
  }

  return null;
}

/**
 * Fetches REAL live weather directly via keyless Open-Meteo (with geocoding / reverse geocoding).
 * Falls back to backend /api/weather only if Open-Meteo fails; never fabricates fake 30°C values.
 */
export async function fetchLiveWeather(params: {
  lat?: number;
  lon?: number;
  region?: string;
  forceRefresh?: boolean;
}): Promise<WeatherData> {
  let lat = params.lat;
  let lon = params.lon;
  let detectionMode: "exact_gps" | "manual" = "manual";
  let geoDetails: Partial<LocationDetails> = {};

  if (typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon)) {
    detectionMode = "exact_gps";
    geoDetails = await reverseGeocodeCoords(lat, lon);
  } else {
    const query = params.region?.trim();
    if (!query) {
      throw new Error("Location is required. Allow GPS access or search your village, city, or district.");
    }
    const resolved = await geocodeRegion(query);
    if (resolved) {
      lat = resolved.lat;
      lon = resolved.lon;
      geoDetails = resolved.details;
    } else {
      throw new Error(`Could not locate "${query}". Try a city, district, or state name.`);
    }
  }

  // Primary: Open-Meteo live keyless forecast
  try {
    const cacheBust = params.forceRefresh ? `&_t=${Date.now()}` : "";
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max` +
      `&timezone=auto&forecast_days=5${cacheBust}`;

    const res = await fetchWithTimeout(
      url,
      params.forceRefresh ? { cache: "no-store" } : undefined,
      7000
    );
    if (!res.ok) throw new Error(`Open-Meteo returned HTTP ${res.status}`);
    const data = await res.json();

    if (!data?.current || typeof data.current.temperature_2m !== "number") {
      throw new Error("Open-Meteo returned incomplete current weather data");
    }

    const code = Number(data.current.weather_code ?? 0);
    const fetchedIso = new Date().toISOString();
    const observedAt = typeof data.current.time === "string" ? data.current.time : fetchedIso;
    const timezone = typeof data.timezone === "string" ? data.timezone : undefined;
    const formatted =
      geoDetails.formatted_location ||
      geoDetails.name ||
      params.region?.trim() ||
      `${lat.toFixed(3)}, ${lon.toFixed(3)}`;

    const forecast: ForecastDay[] = Array.isArray(data.daily?.time)
      ? data.daily.time.slice(0, 5).map((dateStr: string, idx: number) => {
          const dayCode = Number(data.daily.weather_code?.[idx] ?? 0);
          return {
            date: dateStr,
            temp_max: Math.round(Number(data.daily.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
            temp_min: Math.round(Number(data.daily.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
            precipitation: Math.round(Number(data.daily.precipitation_sum?.[idx] ?? 0) * 10) / 10,
            wind_speed_max: Math.round(Number(data.daily.wind_speed_10m_max?.[idx] ?? 0) * 10) / 10,
            weather_code: dayCode,
            condition: wmoCodeToCondition(dayCode),
          };
        })
      : [];

    const payload: WeatherData = {
      location: {
        name: formatted,
        formatted_location: formatted,
        village: geoDetails.village ?? null,
        city: geoDetails.city ?? null,
        mandal: geoDetails.mandal ?? null,
        district: geoDetails.district ?? null,
        state: geoDetails.state ?? null,
        country: geoDetails.country ?? "IN",
        latitude: lat,
        longitude: lon,
        detection_mode: detectionMode,
        verified: Boolean(geoDetails.verified),
        updated_at: fetchedIso,
        timezone,
      },
      current: {
        temperature: Math.round(Number(data.current.temperature_2m) * 10) / 10,
        humidity: Math.round(Number(data.current.relative_humidity_2m ?? 0)),
        wind_speed: Math.round(Number(data.current.wind_speed_10m ?? 0) * 10) / 10,
        feels_like: Math.round(Number(data.current.apparent_temperature ?? data.current.temperature_2m) * 10) / 10,
        precipitation: Math.round(Number(data.current.precipitation ?? 0) * 10) / 10,
        weather_code: code,
        condition: wmoCodeToCondition(code),
      },
      forecast,
      source: "open-meteo",
      observed_at: observedAt,
      fetched_at: fetchedIso,
      timezone,
      cached: false,
    };

    saveLastLocation({
      lat,
      lon,
      region: params.region?.trim(),
      formatted_location: formatted,
      mode: detectionMode,
    });
    return payload;
  } catch (meteoErr) {
    console.warn("Open-Meteo fetch failed, trying backend /api/weather:", meteoErr);
  }

  // Secondary fallback: backend endpoint (only accepted if valid numeric payload)
  const bodyPayload =
    detectionMode === "exact_gps"
      ? { lat, lon, force_refresh: Boolean(params.forceRefresh) }
      : { region: params.region?.trim(), force_refresh: Boolean(params.forceRefresh) };

  const backendRes = await fetchWithTimeout(
    `${API_BASE}/weather`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
    },
    7000
  );

  if (!backendRes.ok) {
    throw new Error(`Weather service unavailable (HTTP ${backendRes.status})`);
  }

  const backendData: WeatherData = await backendRes.json();
  if (!backendData?.current || typeof backendData.current.temperature !== "number") {
    throw new Error("Weather service returned invalid data");
  }

  // Reject silent unverified backend mock payload (temperature=29.5, humidity=62, wind=12.8)
  const looksLikeBackendMock =
    backendData.current.temperature === 29.5 &&
    backendData.current.humidity === 62 &&
    backendData.current.wind_speed === 12.8;
  if (looksLikeBackendMock) {
    throw new Error("Live weather API is unreachable right now");
  }

  const fetchedIso = backendData.fetched_at || new Date().toISOString();
  saveLastLocation({
    lat: backendData.location?.latitude ?? lat,
    lon: backendData.location?.longitude ?? lon,
    region: params.region?.trim(),
    formatted_location: backendData.location?.formatted_location || backendData.location?.name,
    mode: detectionMode,
  });

  return {
    ...backendData,
    source: backendData.source || "backend",
    observed_at: backendData.observed_at || backendData.location?.updated_at || fetchedIso,
    fetched_at: fetchedIso,
  };
}

/**
 * Compares raw, unadjusted readings from independent weather providers (Open-Meteo vs OpenWeatherMap)
 * via backend /api/weather/compare so differences are transparently reported.
 */
export async function compareWeatherSources(lat: number, lon: number): Promise<WeatherComparison> {
  const res = await fetchWithTimeout(
    `${API_BASE}/weather/compare`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat, lon }),
    },
    8000
  );
  if (!res.ok) {
    throw new Error(`Source comparison endpoint unavailable (HTTP ${res.status})`);
  }
  return (await res.json()) as WeatherComparison;
}
