import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import {
  Cloud,
  MapPin,
  Calendar,
  Droplets,
  Wind,
  Thermometer,
  Eye,
  AlertTriangle,
  Info,
  Navigation,
  RefreshCw,
  Search,
  CheckCircle2,
  Compass,
  Mail,
  Bell,
  Send,
  ShieldAlert,
  Clock,
  GitCompare
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE } from "@/config";
import {
  fetchLiveWeather,
  compareWeatherSources,
  getLastLocationIfFresh,
  type WeatherData,
  type WeatherComparison,
} from "@/services/weatherService";
import { contextService } from "@/services/voice/ContextService";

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
  "Delhi"
];

const getWeatherEmoji = (code: number) => {
  if (code === 0 || code === 1) return "☀️";
  if (code === 2) return "⛅";
  if (code === 3) return "☁️";
  if (code >= 45 && code <= 48) return "🌫️";
  if (code >= 51 && code <= 55) return "🌦️";
  if (code >= 61 && code <= 65) return "🌧️";
  if (code >= 71 && code <= 75) return "❄️";
  if (code >= 80 && code <= 82) return "🌧️";
  if (code >= 95) return "⛈️";
  return "🌤️";
};

const Weather = () => {
  const { user } = useAuth();
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Location detection states
  const [locationStatus, setLocationStatus] = useState<
    "idle" | "requesting" | "acquired" | "denied" | "unavailable" | "manual" | "saved"
  >("idle");
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [manualQuery, setManualQuery] = useState("");
  const [selectedRegion, setSelectedRegion] = useState("");
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [comparison, setComparison] = useState<WeatherComparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Weather alert email states
  const [sendingAlert, setSendingAlert] = useState(false);
  const [recentAlerts, setRecentAlerts] = useState<
    { title: string; severity: string; email: string; time: string; advisory: string }[]
  >([]);

  const registeredEmail = user?.email || localStorage.getItem("user_email") || "farmer@agri.com";

  const isStaleData = (() => {
    const refTs = weather?.fetched_at || weather?.location?.updated_at;
    if (!refTs) return false;
    const ms = Date.now() - new Date(refTs).getTime();
    return Number.isFinite(ms) && ms > 15 * 60 * 1000;
  })();

  const formatTimestamp = (iso?: string) => {
    if (!iso) return "Unknown";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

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

      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      if (!token) {
        return;
      }
      const res = await fetch(`${API_BASE}/weather/alert-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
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

        // Broadcast change so NotificationDropdown refreshes in the top bar
        window.dispatchEvent(
          new CustomEvent("supabase_db_change", {
            detail: { table: "notifications", event: "INSERT", data: data.notification },
          })
        );

        toast.warning(`🚨 ${alertOpts.title}!`, {
          description: `Dispatched email alert to ${registeredEmail} and updated in-app notifications.`,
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

  /**
   * Fetch weather using coordinates or regional query
   */
  const fetchWeatherData = useCallback(
    async (params: { lat?: number; lon?: number; region?: string; forceRefresh?: boolean }) => {
      setLoading(true);
      setError(null);
      setComparison(null);
      setCompareError(null);

      try {
        const data: WeatherData = await fetchLiveWeather(params);
        setWeather(data);
        if (typeof data.location?.latitude === "number" && typeof data.location?.longitude === "number") {
          setCurrentCoords({ lat: data.location.latitude, lon: data.location.longitude });
        }
        contextService.setScreenData("weather", data);

        const updateTime = data.fetched_at || data.location?.updated_at;
        setLastUpdated(
          updateTime
            ? new Date(updateTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        );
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
      } catch (err: any) {
        console.warn("Live weather fetch failed:", err);
        setWeather(null);
        setError(err?.message || "Unable to fetch live weather right now. Check your connection and retry.");
        setLoading(false);
        return null;
      }
    },
    []
  );

  /**
   * When GPS is denied or unavailable, NEVER silently substitute "Andhra Pradesh".
   * Only restore a recent user-saved location (labeled clearly as saved) or prompt the user to choose one.
   */
  const restoreSavedLocationOrPrompt = useCallback(
    (status: "denied" | "unavailable") => {
      setLocationStatus(status);
      const saved = getLastLocationIfFresh(30 * 60 * 1000);
      if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") {
        setCurrentCoords({ lat: saved.lat, lon: saved.lon });
        setLocationStatus("saved");
        fetchWeatherData({ lat: saved.lat, lon: saved.lon });
        return;
      }
      if (saved && saved.region?.trim()) {
        setManualQuery(saved.region.trim());
        setLocationStatus("saved");
        fetchWeatherData({ region: saved.region.trim() });
        return;
      }
      setWeather(null);
      setError(null);
      setLoading(false);
    },
    [fetchWeatherData]
  );

  /**
   * Request precise browser geolocation
   */
  const requestCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported by your browser. Please search your location manually.");
      restoreSavedLocationOrPrompt("unavailable");
      return;
    }

    setLocationStatus("requesting");
    setLoading(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        setCurrentCoords({ lat, lon });
        setLocationStatus("acquired");
        toast.success("Exact farm location detected!");
        await fetchWeatherData({ lat, lon, forceRefresh: true });
      },
      (geoError) => {
        console.warn("Geolocation permission error or timeout:", geoError);
        if (geoError.code === geoError.PERMISSION_DENIED) {
          toast.info("Location permission was denied. Please search or select your location manually.");
          restoreSavedLocationOrPrompt("denied");
        } else {
          toast.warning("Could not acquire GPS position. Please search or select your location manually.");
          restoreSavedLocationOrPrompt("unavailable");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  }, [fetchWeatherData, restoreSavedLocationOrPrompt]);

  // Automatically request exact location on initial component mount
  useEffect(() => {
    requestCurrentLocation();
  }, []);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQuery.trim()) return;
    setLocationStatus("manual");
    setCurrentCoords(null);
    fetchWeatherData({ region: manualQuery.trim(), forceRefresh: true });
  };

  const handleRegionSelect = (reg: string) => {
    setSelectedRegion(reg);
    if (!reg) return;
    setLocationStatus("manual");
    setCurrentCoords(null);
    fetchWeatherData({ region: reg, forceRefresh: true });
  };

  const handleRefresh = () => {
    if (currentCoords) {
      fetchWeatherData({ ...currentCoords, forceRefresh: true });
    } else if (manualQuery.trim() || selectedRegion) {
      fetchWeatherData({ region: manualQuery.trim() || selectedRegion, forceRefresh: true });
    } else {
      requestCurrentLocation();
      return;
    }
    toast.info("Refreshing live weather conditions...");
  };

  const handleCompareSources = async () => {
    const lat = weather?.location?.latitude ?? currentCoords?.lat;
    const lon = weather?.location?.longitude ?? currentCoords?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") {
      toast.error("Coordinates unavailable. Detect GPS or search a location first.");
      return;
    }
    setComparing(true);
    setCompareError(null);
    try {
      const result = await compareWeatherSources(lat, lon);
      setComparison(result);
    } catch (err: any) {
      setCompareError(
        err?.message || "Could not compare secondary weather source right now."
      );
    } finally {
      setComparing(false);
    }
  };

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="animate-fade-in space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Cloud className="w-7 h-7 text-primary" />
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground">
              Weather Intelligence Center
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Hyper-local agro-meteorological monitoring with exact GPS farm detection
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {locationStatus === "acquired" && (
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30 gap-1.5 py-1 px-3">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> Exact GPS Verified
            </Badge>
          )}
          {locationStatus === "manual" && (
            <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-amber-500/30 gap-1.5 py-1 px-3">
              Manual Location
            </Badge>
          )}
          {locationStatus === "saved" && (
            <Badge variant="outline" className="bg-blue-500/10 text-blue-600 border-blue-500/30 gap-1.5 py-1 px-3">
              Last Saved Location
            </Badge>
          )}
          {isStaleData && (
            <Badge variant="outline" className="bg-rose-500/10 text-rose-600 border-rose-500/30 gap-1.5 py-1 px-3">
              <Clock className="w-3 h-3" /> Older than 15m
            </Badge>
          )}
          {weather && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleCompareSources}
              disabled={comparing}
              className="gap-1.5 text-xs h-8"
            >
              <GitCompare className="w-3.5 h-3.5" />
              {comparing ? "Comparing..." : "Compare Sources"}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={handleRefresh}
            disabled={loading}
            className="gap-1.5 text-xs h-8"
          >
            {loading ? (
              <AgriLoaderIcon variant="weather" size="xs" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Refresh
          </Button>
        </div>
      </div>

      {/* Geolocation Status Banner if Denied / Unavailable */}
      {(locationStatus === "denied" || locationStatus === "unavailable") && (
        <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              {locationStatus === "denied"
                ? "Browser location permission was denied. No location has been assumed. Search your village/city or choose a state below."
                : "Exact GPS position could not be acquired. No location has been assumed. Search your village/city or choose a state below."}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={requestCurrentLocation}
            className="text-xs h-7 gap-1 border-amber-500/30 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200 shrink-0"
          >
            <Navigation className="w-3 h-3" /> Retry Auto-Detect
          </Button>
        </div>
      )}

      {/* Location Control & Detection Bar */}
      <div className="p-4 bg-card border border-border rounded-xl card-shadow space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Detected Location Status Display */}
          <div className="flex items-center gap-2 text-sm font-medium">
            <Compass className="w-4 h-4 text-primary shrink-0" />
            <span className="text-muted-foreground">Detected Location:</span>
            <span className="font-semibold text-foreground">
              {weather?.location?.formatted_location || weather?.location?.name || "Detecting..."}
            </span>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant={locationStatus === "acquired" ? "outline" : "default"}
              onClick={requestCurrentLocation}
              disabled={locationStatus === "requesting"}
              className="text-xs h-8 gap-1.5"
            >
              {locationStatus === "requesting" ? (
                <>
                  <AgriLoaderIcon variant="weather" size="xs" /> Detecting...
                </>
              ) : (
                <>
                  <Navigation className="w-3.5 h-3.5 text-primary" /> Auto-Detect My Location
                </>
              )}
            </Button>
            {lastUpdated && (
              <span className="text-xs text-muted-foreground">
                Last updated: <strong className="text-foreground">{lastUpdated}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Manual Fallback Search & Region Selector */}
        <div className="pt-2 border-t border-border/50 flex flex-col md:flex-row items-center gap-3">
          <form onSubmit={handleManualSearch} className="flex-1 flex items-center gap-2 w-full">
            <Input
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
              placeholder="Search specific village, taluk, mandal, or city name..."
              className="text-xs h-8 bg-muted/40 border-border"
            />
            <Button type="submit" size="sm" variant="secondary" className="text-xs h-8 px-3 gap-1 shrink-0">
              <Search className="w-3.5 h-3.5" /> Search
            </Button>
          </form>

          <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
            <span className="text-xs text-muted-foreground whitespace-nowrap">Or select State:</span>
            <select
              value={selectedRegion}
              onChange={(e) => handleRegionSelect(e.target.value)}
              aria-label="Select state"
              className="bg-muted px-3 py-1.5 rounded-lg text-xs font-medium border border-border focus:ring-2 focus:ring-primary focus:outline-none w-full md:w-auto"
            >
              <option value="">Select State...</option>
              {INDIAN_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-card rounded-xl p-10 text-center card-shadow border border-border">
          <AgriLoader
            variant="weather"
            size="lg"
            layout="stack"
            label="Fetching weather information..."
            sublabel="Resolving reverse geocoding and local atmospheric conditions"
          />
        </div>
      ) : error ? (
        <div className="bg-card rounded-xl p-8 text-center card-shadow border border-border">
          <AlertTriangle className="w-8 h-8 mx-auto mb-3 text-amber-500" />
          <p className="text-foreground font-medium mb-1">Weather Data Unavailable</p>
          <p className="text-muted-foreground text-sm">{error}</p>
          <Button onClick={requestCurrentLocation} className="mt-4 text-xs">
            Retry Detection
          </Button>
        </div>
      ) : weather ? (
        <>
          {/* Detailed Administrative Breakdown Card */}
          <div className="p-4 bg-card border border-border rounded-xl card-shadow">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <MapPin className="w-4 h-4 text-primary" />
                <span>Administrative Breakdown (Verified Location)</span>
              </div>
              {weather.location.verified ? (
                <span className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Administrative Boundaries Verified
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground italic">
                  Manual Query (Administrative area unverified)
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-muted/40 rounded-lg border border-border/50">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">Village / City</p>
                <p className="text-sm font-bold text-foreground truncate">
                  {weather.location.village || weather.location.city || "Not specified"}
                </p>
              </div>
              <div className="p-3 bg-muted/40 rounded-lg border border-border/50">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">Mandal / Taluk</p>
                <p className="text-sm font-bold text-foreground truncate">
                  {weather.location.mandal || (weather.location.verified ? "Urban Area" : "N/A")}
                </p>
              </div>
              <div className="p-3 bg-muted/40 rounded-lg border border-border/50">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">District</p>
                <p className="text-sm font-bold text-foreground truncate">
                  {weather.location.district || weather.location.city || "District Area"}
                </p>
              </div>
              <div className="p-3 bg-muted/40 rounded-lg border border-border/50">
                <p className="text-[10px] uppercase text-muted-foreground font-semibold">State / Country</p>
                <p className="text-sm font-bold text-foreground truncate">
                  {weather.location.state || "Not specified"}, {weather.location.country || "—"}
                </p>
              </div>
            </div>

            <div className="mt-3 pt-2 border-t border-border/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {typeof weather.location.latitude === "number" && typeof weather.location.longitude === "number" && (
                  <span>
                    Coordinates: <strong>{weather.location.latitude.toFixed(4)}° N, {weather.location.longitude.toFixed(4)}° E</strong>
                  </span>
                )}
                <span>
                  Source: <strong className="uppercase">{weather.source || "open-meteo"}</strong>
                  {weather.cached ? " (cached)" : ""}
                </span>
                <span>
                  Observed: <strong>{formatTimestamp(weather.observed_at)}</strong>
                  {weather.timezone ? ` (${weather.timezone})` : ""}
                </span>
                <span>
                  Fetched: <strong>{formatTimestamp(weather.fetched_at || weather.location.updated_at)}</strong>
                </span>
              </div>
              <span>Date: {today}</span>
            </div>
          </div>

          {/* Transparent Multi-Source Weather Comparison (Raw Unadjusted Readings) */}
          {(comparison || compareError) && (
            <div className="p-4 bg-card border border-border rounded-xl card-shadow space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <GitCompare className="w-4 h-4 text-primary" />
                  <span>Source Comparison (Raw Unadjusted Values)</span>
                </div>
                {comparison?.temperature_difference_c !== null && comparison?.temperature_difference_c !== undefined && (
                  <Badge variant="outline" className="text-[11px]">
                    Δ Temp: {comparison.temperature_difference_c.toFixed(1)}°C
                  </Badge>
                )}
              </div>
              {compareError ? (
                <p className="text-xs text-amber-600 dark:text-amber-400">{compareError}</p>
              ) : comparison ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {comparison.sources.map((src) => {
                      const isLive = typeof src.temperature === "number" && !src.unavailable && !src.error;
                      return (
                      <div key={src.provider} className="p-3 rounded-lg bg-muted/40 border border-border/60 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold uppercase text-foreground">{src.provider}</span>
                          <Badge variant={isLive ? "outline" : "destructive"} className="text-[10px]">
                            {isLive ? "Live" : "Unavailable"}
                          </Badge>
                        </div>
                        {isLive ? (
                          <div className="space-y-0.5 text-muted-foreground">
                            <p className="text-base font-bold text-foreground">{src.temperature}°C <span className="text-xs font-normal text-muted-foreground">({src.condition})</span></p>
                            <p>Humidity: {src.humidity}% · Wind: {src.wind_speed} km/h</p>
                            <p className="text-[10px]">Observed: {formatTimestamp(src.observed_at)}</p>
                          </div>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">{src.error || src.note || "Provider unavailable or API key not configured."}</p>
                        )}
                      </div>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Values are shown raw and unadjusted from each provider. Differences of 1–2°C are normal across weather models.
                  </p>
                </>
              ) : null}
            </div>
          )}

          {/* Current Conditions Card */}
          <div className="agri-gradient-warm rounded-2xl p-4 sm:p-6 md:p-8 text-primary-foreground grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 shadow-md">
            <div className="flex items-center gap-4 sm:gap-6">
              <span className="text-5xl sm:text-7xl shrink-0">{getWeatherEmoji(weather.current.weather_code)}</span>
              <div>
                <p className="text-xs uppercase tracking-wider opacity-80">Local Current Weather</p>
                <p className="text-4xl sm:text-6xl font-display font-bold">{Math.round(weather.current.temperature)}°C</p>
                <p className="text-xs sm:text-sm opacity-90 mt-1 font-medium">• {weather.current.condition}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 bg-primary-foreground/10 rounded-xl p-3 sm:p-4">
              {[
                { label: "Humidity", value: `${weather.current.humidity}%`, icon: Droplets },
                { label: "Wind Speed", value: `${weather.current.wind_speed} km/h`, icon: Wind },
                { label: "Feels Like", value: `${Math.round(weather.current.feels_like)}°C`, icon: Thermometer },
                {
                  label: "Exact Area",
                  value: weather.location.village || weather.location.city || weather.location.name,
                  icon: Eye,
                },
              ].map((i) => (
                <div key={i.label} className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                  <i.icon className="w-4 h-4 opacity-80 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase opacity-70 truncate">{i.label}</p>
                    <p className="font-display font-bold text-xs sm:text-sm truncate">{i.value}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 5-Day Forecast */}
          <div className="bg-card rounded-xl p-4 sm:p-6 card-shadow border border-border">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-4">
              5-Day Hyper-Local Forecast
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {weather.forecast.map((day, idx) => (
                <div key={day.date || idx} className="text-center p-3 rounded-xl border border-border bg-card/60">
                  <p className="text-[10px] text-muted-foreground font-medium">
                    {new Date(day.date).toLocaleDateString("en-IN", {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                  </p>
                  <p className="text-2xl my-2">{getWeatherEmoji(day.weather_code)}</p>
                  <p className="font-display font-bold text-sm">
                    {Math.round(day.temp_max)}° / {Math.round(day.temp_min)}°
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-1 truncate">{day.condition}</p>
                  {day.precipitation > 0 && (
                    <p className="text-[10px] text-agri-teal font-semibold mt-1">💧 {day.precipitation}mm</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Agricultural Weather Alerts */}
          <div className="bg-card rounded-xl p-6 card-shadow border border-border">
            <h2 className="text-xs font-bold uppercase tracking-wider text-agri-orange flex items-center gap-2 mb-4">
              <AlertTriangle className="w-4 h-4" /> Agricultural Operations Advisory
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {weather.current.temperature > 35 && (
                <div className="flex items-start gap-3 p-3 bg-amber-500/10 rounded-lg">
                  <span className="px-2 py-0.5 bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold rounded-full">
                    Alert
                  </span>
                  <div>
                    <p className="font-semibold text-sm">High Heat Stress Alert</p>
                    <p className="text-xs text-muted-foreground">
                      Temperature exceeds 35°C. Schedule drip irrigation during early morning or evening to avoid evapotranspiration loss.
                    </p>
                  </div>
                </div>
              )}
              {weather.forecast.some((d) => d.precipitation > 10) && (
                <div className="flex items-start gap-3 p-3 bg-blue-500/10 rounded-lg">
                  <span className="px-2 py-0.5 bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-bold rounded-full flex items-center gap-1">
                    <Info className="w-3 h-3" /> Precipitation
                  </span>
                  <div>
                    <p className="font-semibold text-sm">Heavy Rain Expected</p>
                    <p className="text-xs text-muted-foreground">
                      Rainfall above 10mm forecasted. Clear farm drainage channels and postpone chemical spraying operations.
                    </p>
                  </div>
                </div>
              )}
              {weather.current.wind_speed > 35 && (
                <div className="flex items-start gap-3 p-3 bg-rose-500/10 rounded-lg">
                  <span className="px-2 py-0.5 bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-bold rounded-full">
                    Wind Advisory
                  </span>
                  <div>
                    <p className="font-semibold text-sm">Strong Winds Detected</p>
                    <p className="text-xs text-muted-foreground">
                      Wind speed exceeds 35 km/h. Do not proceed with drone spraying as spray drift will occur.
                    </p>
                  </div>
                </div>
              )}
              {weather.current.temperature <= 35 &&
                weather.current.wind_speed <= 35 &&
                !weather.forecast.some((d) => d.precipitation > 10) && (
                  <div className="flex items-start gap-3 p-3 bg-emerald-500/10 rounded-lg">
                    <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold rounded-full">
                      Favorable
                    </span>
                    <div>
                      <p className="font-semibold text-sm">Optimal Spraying & Field Conditions</p>
                      <p className="text-xs text-muted-foreground">
                        Micro-climatic temperature and wind conditions are ideal for drone spraying, fertilizer application, and harvesting.
                      </p>
                    </div>
                  </div>
                )}
            </div>
          </div>

          {/* Sudden Weather Change Alerts & Registered Mail Defense */}
          <div className="bg-card rounded-xl p-6 card-shadow border border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                    Sudden Weather Change Alerts & Registered Email Defense
                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse mr-1" /> Active
                    </Badge>
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Automatically triggers in-app notifications and sends instant alerts to your registered email when severe weather conditions occur.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 py-1.5 px-3 rounded-lg border border-border/40">
                <Mail className="w-3.5 h-3.5 text-primary" />
                <span>Alerts Sent To:</span>
                <strong className="text-foreground">{registeredEmail}</strong>
              </div>
            </div>

            {/* Threshold Indicators */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-blue-500/5 border border-blue-500/15">
                <p className="text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-1">
                  💧 Heavy Downpour
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">&gt; 10 mm rainfall</p>
              </div>
              <div className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/15">
                <p className="text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1">
                  💨 Gale / High Winds
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">&gt; 35 km/h gusts</p>
              </div>
              <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/15">
                <p className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                  🌡️ Thermal Stress
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">&gt; 38°C or &lt; 10°C</p>
              </div>
              <div className="p-3 rounded-lg bg-purple-500/5 border border-purple-500/15">
                <p className="text-purple-600 dark:text-purple-400 font-semibold flex items-center gap-1">
                  ⛈️ Storm & Lightning
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">Meteo Code 80+ / 95+</p>
              </div>
            </div>

            {/* Interactive Dispatch Buttons */}
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="default"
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
                      "Sudden thunderstorm cloudburst detected near your field. Open drainage trenches immediately, secure nursery covers, and postpone drone spraying.",
                  })
                }
                className="text-xs h-9 sm:h-8 gap-1.5 bg-red-600 hover:bg-red-700 text-white w-full sm:w-auto"
              >
                {sendingAlert ? <AgriLoaderIcon variant="weather" size="xs" /> : <Send className="w-3.5 h-3.5" />}
                Send Sudden Weather Alert to Registered Email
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
                      "Torrential rain detected across your mandal. Check bunds and drainage outlets to avoid root suffocation.",
                  })
                }
                className="text-xs h-9 sm:h-8 gap-1 border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 w-full sm:w-auto"
              >
                💧 Test Heavy Downpour Alert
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
                    condition: "Strong Gale Winds (42.0 km/h)",
                    temp: weather.current.temperature,
                    wind: 42.0,
                    rain: 0.0,
                    advisory:
                      "Gale-force wind gusts exceeding 40 km/h detected. Halt all aerial and ground spraying immediately to prevent chemical drift.",
                  })
                }
                className="text-xs h-9 sm:h-8 gap-1 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 w-full sm:w-auto"
              >
                💨 Test Gale Wind Alert
              </Button>
            </div>

            {/* Recent Alerts Log */}
            {recentAlerts.length > 0 && (
              <div className="mt-4 pt-3 border-t border-border/50">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-primary" /> Dispatched Weather Alerts History
                </p>
                <div className="space-y-2">
                  {recentAlerts.map((alt, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg bg-muted/40 border border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                              alt.severity === "CRITICAL"
                                ? "bg-red-500/20 text-red-600"
                                : "bg-amber-500/20 text-amber-600"
                            }`}
                          >
                            {alt.severity}
                          </span>
                          <strong className="text-foreground">{alt.title}</strong>
                        </div>
                        <p className="text-muted-foreground mt-0.5">{alt.advisory}</p>
                      </div>
                      <div className="text-right sm:shrink-0 text-[11px] text-muted-foreground">
                        <p className="font-medium text-foreground">Dispatched to: {alt.email}</p>
                        <p>{alt.time}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="bg-card rounded-xl p-8 text-center card-shadow border border-border space-y-3">
          <MapPin className="w-8 h-8 mx-auto text-primary" />
          <p className="text-foreground font-medium">Location Needed for Live Weather</p>
          <p className="text-muted-foreground text-sm max-w-md mx-auto">
            Allow browser GPS permission, or search your village/city or choose a state above so we never display weather for the wrong place.
          </p>
          <Button onClick={requestCurrentLocation} className="text-xs gap-1.5">
            <Navigation className="w-3.5 h-3.5" /> Detect My Exact Location
          </Button>
        </div>
      )}
    </div>
  );
};

export default Weather;
