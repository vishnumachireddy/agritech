import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import {
  Sun,
  CloudSun,
  Cloud,
  CloudFog,
  CloudDrizzle,
  CloudRain,
  CloudLightning,
  Snowflake,
  MapPin,
  Droplets,
  Wind,
  Thermometer,
  AlertTriangle,
  Info,
  Navigation,
  RefreshCw,
  Search,
  CheckCircle2,
  Mail,
  Bell,
  Send,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE } from "@/config";

interface CurrentWeather {
  temperature: number;
  humidity: number;
  wind_speed: number;
  feels_like: number;
  weather_code: number;
  condition: string;
}

interface ForecastDay {
  date: string;
  temp_max: number;
  temp_min: number;
  precipitation: number;
  wind_speed_max: number;
  weather_code: number;
  condition: string;
}

interface LocationDetails {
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
}

interface WeatherData {
  location: LocationDetails;
  current: CurrentWeather;
  forecast: ForecastDay[];
}

const INDIAN_REGIONS = [
  "Andhra Pradesh",
  "Telangana",
  "Maharashtra",
  "Punjab",
  "Karnataka",
  "Tamil Nadu",
  "Uttar Pradesh",
  "Madhya Pradesh",
  "Gujarat",
  "Delhi",
];

const WeatherIcon = ({ code, className }: { code: number; className?: string }) => {
  const props = { className: className || "w-5 h-5", strokeWidth: 1.5 };
  if (code === 0 || code === 1) return <Sun {...props} />;
  if (code === 2) return <CloudSun {...props} />;
  if (code === 3) return <Cloud {...props} />;
  if (code >= 45 && code <= 48) return <CloudFog {...props} />;
  if (code >= 51 && code <= 55) return <CloudDrizzle {...props} />;
  if ((code >= 61 && code <= 65) || (code >= 80 && code <= 82)) return <CloudRain {...props} />;
  if (code >= 71 && code <= 75) return <Snowflake {...props} />;
  if (code >= 95) return <CloudLightning {...props} />;
  return <CloudSun {...props} />;
};

const Weather = () => {
  const { user } = useAuth();
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState(false);

  const [locationStatus, setLocationStatus] = useState<
    "idle" | "requesting" | "acquired" | "denied" | "unavailable" | "manual"
  >("idle");
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [manualQuery, setManualQuery] = useState("");
  const [selectedRegion, setSelectedRegion] = useState("Andhra Pradesh");
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const [sendingAlert, setSendingAlert] = useState(false);
  const [recentAlerts, setRecentAlerts] = useState<
    { title: string; severity: string; email: string; time: string; advisory: string }[]
  >([]);

  const registeredEmail = user?.email || localStorage.getItem("user_email") || "farmer@agri.com";

  const handleTriggerAlert = async (alertOpts: {
    title: string;
    type: string;
    severity: string;
    condition: string;
    temp?: number;
    wind?: number;
    rain?: number;
    advisory: string;
    isAuto?: boolean;
  }) => {
    if (sendingAlert) return;
    setSendingAlert(true);

    try {
      const locStr =
        weather?.location.village ||
        weather?.location.mandal ||
        weather?.location.district ||
        weather?.location.name ||
        "Detected Farm Location";

      const payload = {
        email: registeredEmail,
        user_id: user?.id || "farmer-demo-1",
        farmer_name: user?.full_name || "Verified Farmer",
        location_name: locStr,
        alert_title: alertOpts.title,
        alert_type: alertOpts.type,
        severity: alertOpts.severity,
        current_temp: alertOpts.temp ?? weather?.current.temperature ?? 32.0,
        wind_speed: alertOpts.wind ?? weather?.current.wind_speed ?? 20.0,
        precipitation: alertOpts.rain ?? weather?.forecast[0]?.precipitation ?? 10.0,
        condition: alertOpts.condition,
        advisory: alertOpts.advisory,
      };

      const res = await fetch(`${API_BASE}/weather/alert-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        const newRecord = {
          title: alertOpts.title,
          severity: alertOpts.severity,
          email: registeredEmail,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          advisory: alertOpts.advisory,
        };
        setRecentAlerts((prev) => [newRecord, ...prev.slice(0, 3)]);

        window.dispatchEvent(
          new CustomEvent("supabase_db_change", {
            detail: { table: "notifications", event: "INSERT", data: data.notification },
          })
        );

        toast.warning(alertOpts.title, {
          description: `Sent email alert to ${registeredEmail} and added an in-app notification.`,
        });
      } else {
        throw new Error(`Failed to send alert email: ${res.status}`);
      }
    } catch (err: any) {
      console.error("Alert email error:", err);
      toast.error("Failed to send weather alert email: " + (err.message || "Unknown error"));
    } finally {
      setSendingAlert(false);
    }
  };

  const fetchWeatherData = useCallback(
    async (params: { lat?: number; lon?: number; region?: string }) => {
      setLoading(true);
      setError(null);
      setIsFallback(false);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      try {
        const res = await fetch(`${API_BASE}/weather`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data: WeatherData = await res.json();
          setWeather(data);
          const updateTime = data.location?.updated_at
            ? new Date(data.location.updated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          setLastUpdated(updateTime);
          setLoading(false);

          const hasHeavyPrecip = data.forecast?.some((d) => d.precipitation > 10) || data.current.weather_code >= 80;
          const hasSevereWind = data.current.wind_speed > 35;
          const hasExtremeHeat = data.current.temperature > 38;
          const hasSuddenFrost = data.current.temperature < 10;

          if (hasHeavyPrecip || hasSevereWind || hasExtremeHeat || hasSuddenFrost) {
            const lastAuto = sessionStorage.getItem("last_weather_alert_time");
            const now = Date.now();
            if (!lastAuto || now - Number(lastAuto) > 15 * 60 * 1000) {
              sessionStorage.setItem("last_weather_alert_time", String(now));
              const title = hasHeavyPrecip
                ? "Sudden Heavy Downpour & Rain Alert"
                : hasSevereWind
                ? "High Wind & Spray Hazard Warning"
                : hasExtremeHeat
                ? "Extreme Heatwave & Crop Stress Alert"
                : "Sudden Cold & Frost Warning";
              const advisory = hasHeavyPrecip
                ? "Heavy rain detected near your farm coordinates. Open field drainage trenches and suspend pesticide spraying."
                : hasSevereWind
                ? "High winds exceed 35 km/h. Halt drone and tractor spraying to prevent chemical drift."
                : hasExtremeHeat
                ? "Thermal stress exceeds 38°C. Schedule drip irrigation during morning or evening."
                : "Freezing temperature risk. Shield delicate nursery plants.";

              handleTriggerAlert({
                title,
                type: hasHeavyPrecip ? "heavy_rain" : hasSevereWind ? "high_wind" : "heatwave",
                severity: "CRITICAL",
                condition: data.current.condition || "Severe Weather Change",
                temp: data.current.temperature,
                wind: data.current.wind_speed,
                rain: data.forecast[0]?.precipitation || 12.0,
                advisory,
                isAuto: true,
              });
            }
          }

          return data;
        } else {
          throw new Error(`Backend returned status ${res.status}`);
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        console.warn("Backend weather fetch failed, showing clearly labeled fallback:", err);
        setIsFallback(true);

        const fallbackRegion = params.region || "Andhra Pradesh";
        const fallbackData: WeatherData = {
          location: {
            name: params.lat ? `Coordinates (${params.lat.toFixed(4)}, ${params.lon?.toFixed(4)})` : fallbackRegion,
            formatted_location: params.lat ? `GPS: ${params.lat.toFixed(4)}, ${params.lon?.toFixed(4)}` : fallbackRegion,
            village: null,
            city: params.lat ? null : fallbackRegion,
            mandal: null,
            district: null,
            state: params.lat ? null : fallbackRegion,
            country: "IN",
            latitude: params.lat || 15.8281,
            longitude: params.lon || 78.0373,
            detection_mode: params.lat ? "exact_gps" : "manual",
            verified: false,
            updated_at: new Date().toISOString(),
          },
          current: {
            temperature: 30.5,
            humidity: 55,
            wind_speed: 12.0,
            feels_like: 32.0,
            weather_code: 1,
            condition: "Sunny / Clear",
          },
          forecast: [
            { date: "Day 1", temp_max: 33, temp_min: 24, precipitation: 0, wind_speed_max: 14, weather_code: 1, condition: "Clear" },
            { date: "Day 2", temp_max: 32, temp_min: 23, precipitation: 0.2, wind_speed_max: 12, weather_code: 2, condition: "Partly Cloudy" },
            { date: "Day 3", temp_max: 31, temp_min: 22, precipitation: 1.5, wind_speed_max: 16, weather_code: 61, condition: "Light Rain" },
            { date: "Day 4", temp_max: 30, temp_min: 23, precipitation: 0, wind_speed_max: 11, weather_code: 1, condition: "Sunny" },
            { date: "Day 5", temp_max: 32, temp_min: 24, precipitation: 0, wind_speed_max: 10, weather_code: 1, condition: "Clear" },
          ],
        };

        setWeather(fallbackData);
        setLastUpdated(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
        setLoading(false);
        return fallbackData;
      }
    },
    []
  );

  const requestCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationStatus("unavailable");
      toast.error("Geolocation is not supported. Using manual region selection.");
      fetchWeatherData({ region: user?.region || selectedRegion });
      return;
    }

    setLocationStatus("requesting");

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        setCurrentCoords({ lat, lon });
        setLocationStatus("acquired");
        toast.success("Farm location detected");
        await fetchWeatherData({ lat, lon });
      },
      (geoError) => {
        console.warn("Geolocation permission error or timeout:", geoError);
        if (geoError.code === geoError.PERMISSION_DENIED) {
          setLocationStatus("denied");
          toast.info("Location permission denied. Select your region manually below.");
        } else {
          setLocationStatus("unavailable");
          toast.warning("Could not acquire GPS position. Using regional fallback.");
        }
        fetchWeatherData({ region: user?.region || selectedRegion });
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  }, [user, selectedRegion, fetchWeatherData]);

  useEffect(() => {
    requestCurrentLocation();
  }, []);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQuery.trim()) return;
    setLocationStatus("manual");
    setCurrentCoords(null);
    fetchWeatherData({ region: manualQuery.trim() });
  };

  const handleRegionSelect = (reg: string) => {
    setSelectedRegion(reg);
    setLocationStatus("manual");
    setCurrentCoords(null);
    fetchWeatherData({ region: reg });
  };

  const handleRefresh = () => {
    if (currentCoords) {
      fetchWeatherData(currentCoords);
    } else {
      fetchWeatherData({ region: manualQuery.trim() || selectedRegion });
    }
    toast.info("Refreshing weather data");
  };

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const formatForecastDate = (dateStr: string) => {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  };

  return (
    <div className="animate-fade-in space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-border">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Weather
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Field conditions, 5-day forecast, and spray-window advisories.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {locationStatus === "acquired" && (
            <Badge variant="default" className="gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" /> GPS verified
            </Badge>
          )}
          {locationStatus === "manual" && (
            <Badge variant="outline">Manual region</Badge>
          )}
          {isFallback && (
            <Badge variant="outline" className="border-agri-amber/40 text-agri-amber bg-agri-amber/10">
              Offline fallback data
            </Badge>
          )}
          <Button size="sm" variant="outline" onClick={handleRefresh} disabled={loading}>
            {loading ? (
              <AgriLoaderIcon variant="weather" size="xs" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            Refresh
          </Button>
        </div>
      </div>

      {/* Geolocation warning banner */}
      {(locationStatus === "denied" || locationStatus === "unavailable") && (
        <div className="p-4 bg-card border border-agri-amber/30 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-muted-foreground">
            <AlertTriangle className="w-4 h-4 shrink-0 text-agri-amber" strokeWidth={1.5} />
            <span>
              {locationStatus === "denied"
                ? "Location permission was denied. Showing your default region."
                : "Could not acquire GPS coordinates. Showing regional fallback."}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={requestCurrentLocation} className="shrink-0">
            <Navigation className="w-3.5 h-3.5" strokeWidth={1.5} /> Retry GPS
          </Button>
        </div>
      )}

      {/* Offline fallback warning */}
      {isFallback && (
        <div className="p-4 bg-card border border-agri-amber/30 rounded-xl flex items-start gap-2.5 text-xs text-muted-foreground">
          <Info className="w-4 h-4 shrink-0 text-agri-amber mt-0.5" strokeWidth={1.5} />
          <span>
            Live weather endpoint did not respond. Placeholder values are shown temporarily until connectivity returns.
          </span>
        </div>
      )}

      {/* Location bar */}
      <div className="p-4 sm:p-5 bg-card border border-border rounded-xl card-shadow space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <MapPin className="w-4 h-4 text-primary shrink-0" strokeWidth={1.5} />
            <span className="text-muted-foreground shrink-0">Location:</span>
            <span className="font-medium text-foreground truncate">
              {weather?.location?.formatted_location || weather?.location?.name || "Detecting..."}
            </span>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <Button
              size="sm"
              variant={locationStatus === "acquired" ? "outline" : "default"}
              onClick={requestCurrentLocation}
              disabled={locationStatus === "requesting"}
            >
              {locationStatus === "requesting" ? (
                <AgriLoaderIcon variant="weather" size="xs" />
              ) : (
                <Navigation className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              {locationStatus === "requesting" ? "Detecting..." : "Use GPS"}
            </Button>
            {lastUpdated && (
              <span className="meta-mono text-xs text-muted-foreground">Updated {lastUpdated}</span>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-border flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <form onSubmit={handleManualSearch} className="flex-1 flex items-center gap-2">
            <Input
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
              placeholder="Search village, mandal, or city"
              aria-label="Search location"
              className="text-sm h-9 bg-background"
            />
            <Button type="submit" size="sm" variant="secondary" className="shrink-0">
              <Search className="w-3.5 h-3.5" strokeWidth={1.5} /> Search
            </Button>
          </form>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="region-select" className="text-xs text-muted-foreground whitespace-nowrap">
              State
            </label>
            <select
              id="region-select"
              value={selectedRegion}
              onChange={(e) => handleRegionSelect(e.target.value)}
              className="bg-background px-3 h-9 rounded-lg text-sm border border-input focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none w-full md:w-auto"
            >
              {INDIAN_REGIONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-card rounded-xl p-12 text-center card-shadow border border-border">
          <AgriLoader
            variant="weather"
            size="lg"
            layout="stack"
            label="Fetching weather information..."
            sublabel="Resolving coordinates and local forecast"
          />
        </div>
      ) : error ? (
        <div className="bg-card rounded-xl p-8 text-center card-shadow border border-border">
          <AlertTriangle className="w-6 h-6 mx-auto mb-3 text-agri-amber" strokeWidth={1.5} />
          <p className="text-foreground font-medium text-sm mb-1">Weather data unavailable</p>
          <p className="text-muted-foreground text-xs">{error}</p>
          <Button onClick={requestCurrentLocation} size="sm" className="mt-4">
            Retry detection
          </Button>
        </div>
      ) : weather ? (
        <>
          {/* Current conditions — clean calm surface */}
          <div className="bg-card border border-border rounded-xl p-5 sm:p-6 card-shadow grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 flex items-center gap-5">
              <div className="w-16 h-16 rounded-xl bg-background border border-border flex items-center justify-center text-primary shrink-0">
                <WeatherIcon code={weather.current.weather_code} className="w-8 h-8" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Current conditions</p>
                <p className="text-4xl sm:text-5xl font-medium tracking-[-0.03em] tabular-nums text-foreground leading-none mt-1">
                  {Math.round(weather.current.temperature)}°C
                </p>
                <p className="text-sm text-muted-foreground mt-1.5">{weather.current.condition}</p>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: "Humidity", value: `${weather.current.humidity}%`, icon: Droplets },
                { label: "Wind speed", value: `${weather.current.wind_speed} km/h`, icon: Wind },
                { label: "Feels like", value: `${Math.round(weather.current.feels_like)}°C`, icon: Thermometer },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-border bg-background p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                    <item.icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </div>
                  <p className="text-lg font-medium tabular-nums text-foreground">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 5-day forecast */}
          <div className="bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-medium text-foreground">5-day forecast</h2>
              <span className="meta-mono text-xs text-muted-foreground">{today}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {weather.forecast.map((day, idx) => (
                <div key={day.date || idx} className="p-4 rounded-lg border border-border bg-background flex flex-col gap-2">
                  <p className="meta-mono text-xs text-muted-foreground">{formatForecastDate(day.date)}</p>
                  <div className="flex items-center gap-2 text-foreground">
                    <WeatherIcon code={day.weather_code} className="w-5 h-5 text-primary" />
                    <span className="text-xs text-muted-foreground truncate">{day.condition}</span>
                  </div>
                  <p className="text-lg font-medium tabular-nums text-foreground">
                    {Math.round(day.temp_max)}° <span className="text-muted-foreground font-normal">/ {Math.round(day.temp_min)}°</span>
                  </p>
                  <p className="meta-mono text-[11px] text-muted-foreground inline-flex items-center gap-1">
                    <Droplets className="w-3 h-3" strokeWidth={1.5} />
                    {day.precipitation} mm
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Two-column: Administrative breakdown + Field advisory */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
            <div className="p-5 sm:p-6 bg-card border border-border rounded-xl card-shadow space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-medium text-foreground">Location breakdown</h2>
                {weather.location.verified ? (
                  <span className="inline-flex items-center gap-1 text-xs text-primary font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Verified
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">Unverified query</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  { label: "Village / city", value: weather.location.village || weather.location.city || "Not specified" },
                  { label: "Mandal / taluk", value: weather.location.mandal || (weather.location.verified ? "Urban area" : "—") },
                  { label: "District", value: weather.location.district || weather.location.city || "—" },
                  { label: "State / country", value: `${weather.location.state || selectedRegion}, ${weather.location.country || "IN"}` },
                ].map((field) => (
                  <div key={field.label} className="p-3 bg-background rounded-lg border border-border">
                    <p className="text-xs text-muted-foreground">{field.label}</p>
                    <p className="font-medium text-foreground truncate mt-0.5">{field.value}</p>
                  </div>
                ))}
              </div>

              {weather.location.latitude && weather.location.longitude && (
                <p className="meta-mono text-xs text-muted-foreground pt-2 border-t border-border">
                  {weather.location.latitude.toFixed(4)}° N, {weather.location.longitude.toFixed(4)}° E
                </p>
              )}
            </div>

            <div className="bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border space-y-4">
              <h2 className="text-base font-medium text-foreground">Operations advisory</h2>
              <div className="space-y-3">
                {weather.current.temperature > 35 && (
                  <div className="p-3.5 rounded-lg border border-agri-amber/30 bg-agri-amber/5 space-y-1">
                    <p className="text-xs font-medium text-agri-amber">Heat stress alert</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Temperature exceeds 35°C. Schedule drip irrigation in early morning or evening.
                    </p>
                  </div>
                )}
                {weather.forecast.some((d) => d.precipitation > 10) && (
                  <div className="p-3.5 rounded-lg border border-agri-blue/30 bg-agri-blue/5 space-y-1">
                    <p className="text-xs font-medium text-agri-blue">Heavy rain expected</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Rainfall above 10 mm forecasted. Clear drainage channels and postpone chemical spraying.
                    </p>
                  </div>
                )}
                {weather.current.wind_speed > 35 && (
                  <div className="p-3.5 rounded-lg border border-destructive/30 bg-destructive/5 space-y-1">
                    <p className="text-xs font-medium text-destructive">Strong winds</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Wind speed exceeds 35 km/h. Postpone drone spraying to avoid chemical drift.
                    </p>
                  </div>
                )}
                {weather.current.temperature <= 35 &&
                  weather.current.wind_speed <= 35 &&
                  !weather.forecast.some((d) => d.precipitation > 10) && (
                    <div className="p-3.5 rounded-lg border border-primary/25 bg-primary/5 space-y-1">
                      <p className="text-xs font-medium text-primary">Favorable window</p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Current temperature and wind conditions are suitable for spraying, fertilization, and field work.
                      </p>
                    </div>
                  )}
              </div>
            </div>
          </div>

          {/* Email Defense Alerts */}
          <div className="bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg border border-border bg-background flex items-center justify-center text-destructive shrink-0">
                  <ShieldAlert className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </div>
                <div>
                  <h2 className="text-base font-medium text-foreground">Severe weather email alerts</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Sends in-app and email notifications when thresholds are exceeded.
                  </p>
                </div>
              </div>
              <div className="inline-flex items-center gap-2 text-xs text-muted-foreground bg-background py-1.5 px-3 rounded-lg border border-border">
                <Mail className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span className="meta-mono text-foreground">{registeredEmail}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                { label: "Heavy rain", rule: "> 10 mm rainfall" },
                { label: "High winds", rule: "> 35 km/h gusts" },
                { label: "Thermal stress", rule: "> 38°C or < 10°C" },
                { label: "Storm codes", rule: "WMO 80+ / 95+" },
              ].map((t) => (
                <div key={t.label} className="p-3 rounded-lg bg-background border border-border">
                  <p className="font-medium text-foreground">{t.label}</p>
                  <p className="meta-mono text-[11px] text-muted-foreground mt-1">{t.rule}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="destructive"
                disabled={sendingAlert}
                onClick={() =>
                  handleTriggerAlert({
                    title: "Sudden Severe Weather Alert",
                    type: "severe_storm",
                    severity: "CRITICAL",
                    condition: "Sudden Thunderstorm & Heavy Precipitation",
                    temp: weather.current.temperature,
                    wind: Math.max(38.0, weather.current.wind_speed),
                    rain: 18.5,
                    advisory:
                      "Sudden thunderstorm detected near your field. Open drainage trenches immediately, secure nursery covers, and postpone drone spraying.",
                  })
                }
              >
                {sendingAlert ? (
                  <AgriLoaderIcon variant="weather" size="xs" />
                ) : (
                  <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
                Send test severe alert
              </Button>

              <Button
                size="sm"
                variant="outline"
                disabled={sendingAlert}
                onClick={() =>
                  handleTriggerAlert({
                    title: "Sudden Heavy Rain & Waterlogging Advisory",
                    type: "heavy_rain",
                    severity: "WARNING",
                    condition: "Heavy Rain (14.2 mm/hr)",
                    temp: weather.current.temperature,
                    wind: weather.current.wind_speed,
                    rain: 14.2,
                    advisory:
                      "Heavy rain detected across your mandal. Check bunds and drainage outlets to avoid root suffocation.",
                  })
                }
              >
                <CloudRain className="w-3.5 h-3.5" strokeWidth={1.5} />
                Test rain alert
              </Button>

              <Button
                size="sm"
                variant="outline"
                disabled={sendingAlert}
                onClick={() =>
                  handleTriggerAlert({
                    title: "High Wind & Spray Hazard Advisory",
                    type: "high_wind",
                    severity: "WARNING",
                    condition: "Strong Winds (42.0 km/h)",
                    temp: weather.current.temperature,
                    wind: 42.0,
                    rain: 0.0,
                    advisory:
                      "Wind gusts exceeding 40 km/h detected. Halt aerial and ground spraying to prevent chemical drift.",
                  })
                }
              >
                <Wind className="w-3.5 h-3.5" strokeWidth={1.5} />
                Test wind alert
              </Button>
            </div>

            {recentAlerts.length > 0 && (
              <div className="pt-4 border-t border-border space-y-2">
                <p className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" strokeWidth={1.5} /> Dispatched alerts this session
                </p>
                {recentAlerts.map((alt, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={alt.severity === "CRITICAL" ? "destructive" : "outline"} className="capitalize">
                          {alt.severity.toLowerCase()}
                        </Badge>
                        <span className="font-medium text-foreground">{alt.title}</span>
                      </div>
                      <p className="text-muted-foreground">{alt.advisory}</p>
                    </div>
                    <div className="sm:text-right shrink-0 meta-mono text-[11px] text-muted-foreground">
                      <p className="text-foreground">{alt.email}</p>
                      <p>{alt.time}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};

export default Weather;
