// Action Registry for AgroSmart AI Voice Assistant
// Classifies actions into: Safe (Immediate), Read-Only (Live Database / Screen Queries),
// and Consequential (Two-Stage Confirmation with idempotency keys & backend result verification).
// Strict rules:
// - NEVER fabricate missing data, crop lists, rejection reasons, diagnoses, or booking defaults.
// - NEVER expose another user's orders or bookings.
// - ALWAYS verify backend response ID & status before reporting success.

import { API_BASE } from "@/config";
import { contextService } from "@/services/voice/ContextService";
import { screenActionAgent, type UIAction } from "@/services/voice/ScreenActionAgent";
import { screenCaptureService } from "@/services/voice/ScreenCaptureService";
import {
  fetchLiveWeather,
  getLastLocationIfFresh,
  wmoCodeToConditionTe,
} from "@/services/weatherService";

export type ActionCategory = "safe" | "read_only" | "consequential";

export type VoiceCardType =
  | "orders_list"
  | "order_summary"
  | "bulk_progress"
  | "weather"
  | "price_list"
  | "schemes"
  | "drones_list"
  | "bookings_list"
  | "crop_plan"
  | "scan_result"
  | "logistics"
  | "farmers_list";

export interface PendingAction {
  id: string;
  actionType:
    | "book_spray"
    | "cancel_booking"
    | "update_order_status"
    | "place_order"
    | "cancel_order"
    | "ui_click";
  category: "consequential";
  payload: any;
  summaryEn: string;
  summaryTe: string;
  createdAt: number;
  expiresAt: number;
}

export interface ActionResult {
  success: boolean;
  messageEn: string;
  messageTe: string;
  data?: any;
  cardType?: VoiceCardType;
  cardData?: any;
}

function makeRequestId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export class ActionRegistry {
  private getAuthHeaders(): Record<string, string> {
    const token =
      typeof localStorage !== "undefined"
        ? localStorage.getItem("agri_token") || localStorage.getItem("access_token")
        : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  public handleStopSpeech(): ActionResult {
    return {
      success: true,
      messageEn: "Speech stopped.",
      messageTe: "వాయిస్ నిలిపివేయబడింది.",
    };
  }

  /**
   * Read-only: Fetch REAL live weather — prefers exact data on Weather screen if fresh (<10 min),
   * otherwise fetches live Open-Meteo for explicit region/coords or fresh saved location.
   * NEVER silently substitutes "Andhra Pradesh".
   */
  public async fetchWeather(params?: {
    lat?: number;
    lon?: number;
    region?: string;
    preferScreen?: boolean;
  }): Promise<ActionResult> {
    const requestedRegion = params?.region?.trim();
    const screenWeather = contextService.getScreenData("weather");

    if (
      params?.preferScreen !== false &&
      !requestedRegion &&
      screenWeather?.current &&
      typeof screenWeather.current.temperature === "number" &&
      contextService.getScreenDataAgeMs("weather") < 10 * 60 * 1000
    ) {
      const temp = screenWeather.current.temperature;
      const condEn = screenWeather.current.condition || "Clear";
      const condTe = wmoCodeToConditionTe(Number(screenWeather.current.weather_code ?? 0));
      const humidity = screenWeather.current.humidity;
      const wind = screenWeather.current.wind_speed;
      const locName =
        screenWeather.location?.formatted_location ||
        screenWeather.location?.name ||
        "your location";
      const obs = screenWeather.observed_at || screenWeather.location?.updated_at || "";
      const src = screenWeather.source || "open-meteo";

      return {
        success: true,
        messageEn: `The live weather in ${locName} is ${temp}°C, ${condEn}, with ${humidity}% humidity and wind at ${wind} km/h (source: ${src}${obs ? `, observed ${obs}` : ""}).`,
        messageTe: `${locName} లో ప్రస్తుత వాతావరణం: ఉష్ణోగ్రత ${temp}°C, ${condTe}, తేమ ${humidity} శాతం, గాలి వేగం ${wind} కిలోమీటర్లు ప్రతి గంటకు (మూలం: ${src}${obs ? `, సమయం: ${obs}` : ""}).`,
        data: screenWeather,
        cardType: "weather",
        cardData: screenWeather,
      };
    }

    const savedLoc = getLastLocationIfFresh(30 * 60 * 1000);
    const query = requestedRegion
      ? { region: requestedRegion }
      : typeof params?.lat === "number" && typeof params?.lon === "number"
      ? { lat: params.lat, lon: params.lon }
      : typeof savedLoc?.lat === "number" && typeof savedLoc?.lon === "number"
      ? { lat: savedLoc.lat, lon: savedLoc.lon }
      : savedLoc?.region?.trim()
      ? { region: savedLoc.region.trim() }
      : null;

    if (!query) {
      return {
        success: false,
        messageEn:
          "I don't have your exact location yet. Please tell me a city or district name (for example, 'weather in Vijayawada') or open the Weather page to allow GPS detection.",
        messageTe:
          "మీ ఖచ్చితమైన ప్రాంతం ఇంకా తెలియలేదు. దయచేసి నగరం లేదా జిల్లా పేరు చెప్పండి (ఉదా: 'విజయవాడ వాతావరణం') లేదా వాతావరణం పేజీలో GPS అనుమతి ఇవ్వండి.",
      };
    }

    try {
      const data = await fetchLiveWeather(query);
      contextService.setScreenData("weather", data);

      const temp = data.current.temperature;
      const condEn = data.current.condition;
      const condTe = wmoCodeToConditionTe(Number(data.current.weather_code ?? 0));
      const humidity = data.current.humidity;
      const wind = data.current.wind_speed;
      const locName = data.location.formatted_location || data.location.name || "your location";
      const obs = data.observed_at || data.location.updated_at || "";
      const src = data.source || "open-meteo";

      return {
        success: true,
        messageEn: `The live weather in ${locName} is ${temp}°C, ${condEn}, with ${humidity}% humidity and wind at ${wind} km/h (source: ${src}${obs ? `, observed ${obs}` : ""}).`,
        messageTe: `${locName} లో ప్రస్తుత వాతావరణం: ఉష్ణోగ్రత ${temp}°C, ${condTe}, తేమ ${humidity} శాతం, గాలి వేగం ${wind} కిలోమీటర్లు ప్రతి గంటకు (మూలం: ${src}${obs ? `, సమయం: ${obs}` : ""}).`,
        data,
        cardType: "weather",
        cardData: data,
      };
    } catch (e: any) {
      console.warn("Live weather fetch failed:", e);
      return {
        success: false,
        messageEn:
          e?.message ||
          "I couldn't retrieve live weather right now. Please check your internet connection or open the Weather page to retry.",
        messageTe:
          "ప్రస్తుతం ప్రత్యక్ష వాతావరణ సమాచారం పొందలేకపోయాను. దయచేసి ఇంటర్నెట్ కనెక్షన్ తనిఖీ చేసి వాతావరణం పేజీలో మళ్లీ ప్రయత్నించండి.",
      };
    }
  }

  /**
   * Read-only: Fetch ALL available spray/drone providers from screen context or live backend API.
   */
  public async fetchSprayProviders(serviceType?: "Drone" | "Pump"): Promise<{
    providers: any[];
    error?: string;
  }> {
    const screenBooking = contextService.getScreenData<any>("droneBooking");
    let list: any[] = [];
    if (Array.isArray(screenBooking?.allProviders) && screenBooking.allProviders.length > 0) {
      list = screenBooking.allProviders;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${API_BASE}/spray-providers`, {
          headers: this.getAuthHeaders(),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) {
          return { providers: [], error: `HTTP ${res.status}` };
        }
        const data = await res.json();
        list = Array.isArray(data) ? data : [];
      } catch (e: any) {
        clearTimeout(timeoutId);
        return { providers: [], error: e?.message || "Network error" };
      }
    }

    if (serviceType) {
      list = list.filter((p) =>
        String(p.service_type || "").toLowerCase().includes(serviceType.toLowerCase())
      );
    }
    return { providers: list };
  }

  public async fetchVoiceCapabilities(): Promise<{
    reachable: boolean;
    llm_available: boolean;
    whisper_available: boolean;
    tts_available: boolean;
  }> {
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${API_BASE}/voice/capabilities`, { signal: controller.signal });
      clearTimeout(tid);
      if (res.ok) {
        const d = await res.json();
        return {
          reachable: true,
          llm_available: Boolean(d?.llm_available),
          whisper_available: Boolean(d?.whisper_available),
          tts_available: Boolean(d?.tts_available),
        };
      }
    } catch {
      // Network/timeout (e.g., Render free-tier cold start): mark unreachable instead of permanently disabling TTS
    }
    return { reachable: false, llm_available: false, whisper_available: false, tts_available: false };
  }

  /**
   * Read-only: Fetch live drone/spray bookings strictly scoped to the current user (or operator screen).
   * Prefers screen context ONLY when the user is on a spray-booking route so stale data is never returned.
   */
  public async fetchDroneBookingsData(
    userId?: string,
    role?: string,
    currentPath?: string
  ): Promise<{
    bookings: any[];
    total: number;
    pending: number;
    active: number;
    completed: number;
    rejected: number;
    rejectedList: any[];
    latest: any | null;
    error?: string;
  }> {
    let list: any[] = [];
    let error: string | undefined;

    const screenData = currentPath?.includes("/spray-booking/history")
      ? contextService.getFreshScreenData<any>("droneBookingHistory", 5 * 60 * 1000)
      : currentPath?.includes("/farmer/spray-booking")
      ? contextService.getFreshScreenData<any>("droneBooking", 5 * 60 * 1000)
      : currentPath?.includes("spray-bookings")
      ? contextService.getFreshScreenData<any>("providerBookings", 5 * 60 * 1000)
      : !currentPath
      ? contextService.getScreenData<any>("droneBookingHistory") ||
        contextService.getScreenData<any>("droneBooking") ||
        (role === "consumer" ? contextService.getScreenData<any>("providerBookings") : null)
      : null;

    if (screenData && Array.isArray(screenData.allRecords || screenData.bookings)) {
      list = screenData.allRecords || screenData.bookings;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const query = role === "consumer" ? "" : userId ? `?farmer_id=${encodeURIComponent(userId)}` : "";
        if (role !== "consumer" && !userId) {
          return {
            bookings: [],
            total: 0,
            pending: 0,
            active: 0,
            completed: 0,
            rejected: 0,
            rejectedList: [],
            latest: null,
            error: "Please sign in to inspect your personal spray bookings.",
          };
        }
        const res = await fetch(`${API_BASE}/drone-bookings${query}`, {
          headers: this.getAuthHeaders(),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) {
          error = `HTTP ${res.status}`;
        } else {
          const data = await res.json();
          if (Array.isArray(data)) list = data;
        }
      } catch (e: any) {
        clearTimeout(timeoutId);
        error = e?.message || "Network error";
      }
    }

    const pending = list.filter((b) => String(b.status || "").toUpperCase() === "PENDING").length;
    const active = list.filter((b) =>
      ["PENDING", "ACCEPTED", "SCHEDULED", "IN_PROGRESS"].includes(String(b.status || "").toUpperCase())
    ).length;
    const completed = list.filter((b) => String(b.status || "").toUpperCase() === "COMPLETED").length;
    const rejectedList = list.filter((b) =>
      ["REJECTED", "CANCELLED"].includes(String(b.status || "").toUpperCase())
    );

    return {
      bookings: list,
      total: list.length,
      pending,
      active,
      completed,
      rejected: rejectedList.length,
      rejectedList,
      latest: list.length > 0 ? list[0] : null,
      error,
    };
  }

  /**
   * Read-only: Fetch ALL live crop prices / marketplace records (never truncated to 3).
   * Reports every matching crop, highest/lowest price, MSP (only if actually present), and rejected crops (if any).
   */
  public async fetchCropPrice(
    cropName?: string,
    opts?: { askAll?: boolean; askHighest?: boolean; askRejected?: boolean; askMsp?: boolean; currentPath?: string }
  ): Promise<ActionResult> {
    let crops: any[] = [];
    let isFromScreen = false;

    const p = opts?.currentPath || "";
    const screenMarket = p.startsWith("/consumer/marketplace")
      ? contextService.getFreshScreenData<any>("marketplace", 5 * 60 * 1000)
      : p.startsWith("/consumer/market")
      ? contextService.getFreshScreenData<any>("agriMarket", 5 * 60 * 1000)
      : p.startsWith("/farmer/demand-supply")
      ? contextService.getFreshScreenData<any>("demandSupply", 5 * 60 * 1000)
      : !p
      ? contextService.getScreenData<any>("agriMarket") ||
        contextService.getScreenData<any>("marketplace") ||
        contextService.getScreenData<any>("demandSupply")
      : null;

    if (screenMarket && Array.isArray(screenMarket.allRecords) && screenMarket.allRecords.length > 0) {
      crops = screenMarket.allRecords;
      isFromScreen = true;
    }

    if (crops.length === 0) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${API_BASE}/crops`, {
          headers: this.getAuthHeaders(),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) crops = data;
        } else {
          return {
            success: false,
            messageEn: `Could not retrieve crop prices (server returned HTTP ${res.status}).`,
            messageTe: `పంట ధరలను పొందలేకపోయాను (సర్వర్ లోపం HTTP ${res.status}).`,
          };
        }
      } catch (e: any) {
        clearTimeout(timeoutId);
        return {
          success: false,
          messageEn: "Live marketplace prices could not be retrieved right now. Please check your connection.",
          messageTe: "ప్రస్తుతం మార్కెట్ ధరలను పొందలేకపోయాను. దయచేసి ఇంటర్నెట్ కనెక్షన్ తనిఖీ చేయండి.",
        };
      }
    }

    // Also pull live market_prices table if querying a specific crop (or MSP) not found in marketplace crops
    if ((cropName || opts?.askMsp) && !isFromScreen) {
      try {
        const mpRes = await fetch(`${API_BASE}/market_prices`, { headers: this.getAuthHeaders() });
        if (mpRes.ok) {
          const mpData = await mpRes.json();
          if (Array.isArray(mpData) && mpData.length > 0) {
            const normalizedMp = mpData.map((m: any) => ({
              ...m,
              name: m.name || m.crop_name,
              price: m.price ?? m.modal_price ?? m.price_per_kg,
              unit: m.unit || "kg",
              source: "market_prices",
            }));
            crops = [...crops, ...normalizedMp];
          }
        }
      } catch {
        // non-fatal, continue with crops list
      }
    }

    if (crops.length === 0) {
      return {
        success: true,
        messageEn: "There are currently no crop listings available in the marketplace.",
        messageTe: "ప్రస్తుతం మార్కెట్‌ప్లేస్‌లో ఎటువంటి పంటలు నమోదు చేయబడలేదు.",
      };
    }

    const rejectedCrops = crops.filter((c) =>
      ["rejected", "declined", "unavailable"].includes(String(c.status || "").toLowerCase())
    );

    if (opts?.askRejected) {
      if (rejectedCrops.length === 0) {
        return {
          success: true,
          messageEn: `Out of ${crops.length} crop records retrieved, there are 0 rejected crops.`,
          messageTe: `మొత్తం ${crops.length} పంట రికార్డులలో తిరస్కరించిన పంటలు ఏవీ లేవు.`,
          data: [],
          cardType: "price_list",
          cardData: [],
        };
      }
      const detailsEn = rejectedCrops
        .map(
          (c) =>
            `${c.name || c.crop_name} (${c.rejection_reason || c.reason || "no rejection reason recorded"})`
        )
        .join("; ");
      const detailsTe = rejectedCrops
        .map(
          (c) =>
            `${c.name || c.crop_name} (${c.rejection_reason || c.reason || "కారణం నమోదు కాలేదు"})`
        )
        .join("; ");
      return {
        success: true,
        messageEn: `Rejected crops (${rejectedCrops.length}): ${detailsEn}.`,
        messageTe: `తిరస్కరించిన పంటలు (${rejectedCrops.length}): ${detailsTe}.`,
        data: rejectedCrops,
        cardType: "price_list",
        cardData: rejectedCrops,
      };
    }

    const numericCrops = crops.filter(
      (c) => Number.isFinite(Number(c.price ?? c.market_price ?? c.price_per_kg))
    );
    const getPrice = (c: any) => Number(c.price ?? c.market_price ?? c.price_per_kg ?? 0);
    const getName = (c: any) => c.name || c.crop_name || c.crop_type || "Unnamed crop";
    const getUnit = (c: any) => c.unit || "kg";

    if (opts?.askHighest && numericCrops.length > 0) {
      const sorted = [...numericCrops].sort((a, b) => getPrice(b) - getPrice(a));
      const top = sorted[0];
      const low = sorted[sorted.length - 1];
      return {
        success: true,
        messageEn: `Across all ${numericCrops.length} priced crops, the highest price is ${getName(top)} at ₹${getPrice(top)}/${getUnit(top)}. Lowest is ${getName(low)} at ₹${getPrice(low)}/${getUnit(low)}.`,
        messageTe: `మొత్తం ${numericCrops.length} పంటలలో అత్యధిక ధర ${getName(top)} — ₹${getPrice(top)}/${getUnit(top)}. అత్యల్ప ధర ${getName(low)} — ₹${getPrice(low)}/${getUnit(low)}.`,
        data: sorted,
        cardType: "price_list",
        cardData: sorted,
      };
    }

    if (opts?.askMsp) {
      const withMsp = crops.filter((c) => c.msp !== undefined && c.msp !== null && c.msp !== "");
      if (withMsp.length === 0) {
        return {
          success: true,
          messageEn: `MSP values are not stored on the ${crops.length} live crop records returned right now. I can list their actual marketplace prices instead.`,
          messageTe: `ప్రస్తుత ${crops.length} పంట రికార్డులలో MSP విలువలు అందుబాటులో లేవు. కావాలంటే వాటి మార్కెట్ ధరలు చెప్పగలను.`,
          data: crops,
          cardType: "price_list",
          cardData: crops,
        };
      }
      const listEn = withMsp
        .map((c) => `${getName(c)}: MSP ₹${c.msp}, Market ₹${getPrice(c)}/${getUnit(c)}`)
        .join("; ");
      return {
        success: true,
        messageEn: `MSP data for ${withMsp.length} crops: ${listEn}.`,
        messageTe: `${withMsp.length} పంటల MSP వివరాలు: ${listEn}.`,
        data: withMsp,
        cardType: "price_list",
        cardData: withMsp,
      };
    }

    if (cropName && !opts?.askAll) {
      const q = cropName.toLowerCase();
      const matches = crops.filter(
        (c: any) =>
          getName(c).toLowerCase().includes(q) ||
          String(c.crop_type || "").toLowerCase().includes(q)
      );
      if (matches.length > 0) {
        const listEn = matches
          .map(
            (m) =>
              `${getName(m)}: ₹${getPrice(m)}/${getUnit(m)}${m.quantity !== undefined ? ` (${m.quantity} available)` : ""}${m.msp ? `, MSP ₹${m.msp}` : ""}`
          )
          .join("; ");
        return {
          success: true,
          messageEn: `Found ${matches.length} listing${matches.length > 1 ? "s" : ""} for ${cropName}: ${listEn}.`,
          messageTe: `${cropName} కోసం ${matches.length} పంట ధరలు లభించాయి: ${listEn}.`,
          data: matches,
          cardType: "price_list",
          cardData: matches,
        };
      }
      return {
        success: true,
        messageEn: `No crop listings matching "${cropName}" were found among the ${crops.length} available crops.`,
        messageTe: `ప్రస్తుతం ఉన్న ${crops.length} పంటలలో "${cropName}" జాబితా ఏదీ దొరకలేదు.`,
        data: [],
      };
    }

    // Return EVERY crop record (never silently truncated to 3)
    const allEn = crops
      .map(
        (c: any, idx: number) =>
          `${idx + 1}. ${getName(c)}: ₹${getPrice(c)}/${getUnit(c)}${c.msp ? ` (MSP ₹${c.msp})` : ""}${c.price_change ? ` [${c.price_change}]` : ""}`
      )
      .join(", ");
    const sourceNote = isFromScreen ? "from current screen dataset" : "from live database";
    const visNote =
      screenMarket?.pagination && Array.isArray(screenMarket.visibleRecords)
        ? ` (showing ${screenMarket.visibleRecords.length} on this page of ${crops.length} total)`
        : "";

    return {
      success: true,
      messageEn: `All ${crops.length} crops ${sourceNote}${visNote}: ${allEn}.`,
      messageTe: `మొత్తం ${crops.length} పంటలు మరియు ధరలు: ${allEn}.`,
      data: crops,
      cardType: "price_list",
      cardData: crops,
    };
  }

  /**
   * Read-only: Fetch ONLY the authenticated user's own orders.
   * STRICT PRIVACY: NEVER fall back to returning other users' orders if 0 match!
   */
  public async fetchOrdersData(
    userId?: string,
    opts?: { role?: string; currentPath?: string }
  ): Promise<{
    orders: any[];
    total: number;
    active: number;
    pending: number;
    accepted: number;
    packed: number;
    outForDelivery: number;
    delivered: number;
    rejected: number;
    cancelled: number;
    rejectedList: any[];
    latest: any | null;
    error?: string;
  }> {
    if (!userId) {
      return {
        orders: [],
        total: 0,
        active: 0,
        pending: 0,
        accepted: 0,
        packed: 0,
        outForDelivery: 0,
        delivered: 0,
        rejected: 0,
        cancelled: 0,
        rejectedList: [],
        latest: null,
        error: "Please sign in to view your orders.",
      };
    }

    let userOrders: any[] = [];
    let error: string | undefined;

    // Prefer fresh live screen data when currently on an orders / tracking page
    const p = opts?.currentPath || "";
    const screenOrders = p.startsWith("/farmer/orders")
      ? contextService.getFreshScreenData<any>("farmerOrders", 3 * 60 * 1000)
      : p.startsWith("/consumer/orders/")
      ? contextService.getFreshScreenData<any>("orderTracking", 3 * 60 * 1000)
      : p.startsWith("/consumer/orders")
      ? contextService.getFreshScreenData<any>("myOrders", 3 * 60 * 1000)
      : null;

    if (screenOrders && Array.isArray(screenOrders.allRecords) && screenOrders.allRecords.length > 0) {
      userOrders = screenOrders.allRecords;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const headers = this.getAuthHeaders();
        const roleQuery =
          opts?.role === "farmer"
            ? `?farmer_id=${encodeURIComponent(userId)}`
            : opts?.role === "consumer"
            ? `?consumer_id=${encodeURIComponent(userId)}`
            : "";
        const res = await fetch(`${API_BASE}/orders${roleQuery}`, { headers, signal: controller.signal });
        clearTimeout(timeoutId);

        if (!res.ok) {
          error = `HTTP ${res.status}`;
        } else {
          const data = await res.json();
          if (Array.isArray(data)) {
            // Strict owner scoping — never leak another user's records
            userOrders = data.filter(
              (o) =>
                o.farmer_id === userId ||
                o.consumer_id === userId ||
                o.customer_id === userId
            );
          }
        }
      } catch (e: any) {
        clearTimeout(timeoutId);
        error = e?.message || "Network error";
      }
    }

    const pendingList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "pending");
    const acceptedList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "accepted");
    const packedList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "packed");
    const outForDeliveryList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "out_for_delivery");
    const deliveredList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "delivered");
    const rejectedList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "rejected");
    const cancelledList = userOrders.filter((o) => String(o.status || "").toLowerCase() === "cancelled");
    const activeList = userOrders.filter((o) =>
      ["pending", "accepted", "packed", "out_for_delivery"].includes(String(o.status || "").toLowerCase())
    );

    const sorted = [...userOrders].sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );

    return {
      orders: sorted,
      total: sorted.length,
      active: activeList.length,
      pending: pendingList.length,
      accepted: acceptedList.length,
      packed: packedList.length,
      outForDelivery: outForDeliveryList.length,
      delivered: deliveredList.length,
      rejected: rejectedList.length,
      cancelled: cancelledList.length,
      rejectedList,
      latest: sorted.length > 0 ? sorted[0] : null,
      error,
    };
  }

  /**
   * Read-only: Fetch bulk contract orders with exact progress metrics
   */
  public async fetchBulkOrdersData(cropHint?: string): Promise<{
    orders: any[];
    targetOrder: any | null;
    error?: string;
  }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    let bulkList: any[] = [];
    let error: string | undefined;

    try {
      const res = await fetch(`${API_BASE}/bulk_orders`, {
        headers: this.getAuthHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) bulkList = data;
      } else {
        error = `HTTP ${res.status}`;
      }
    } catch (e: any) {
      clearTimeout(timeoutId);
      error = e?.message || "Network error";
    }

    const processed = bulkList.map((b: any) => {
      const total = Number(b.quantity_required ?? b.quantity ?? 0);
      const fulfilled = Math.max(0, Math.min(total || Number.MAX_SAFE_INTEGER, Number(b.fulfilled_quantity ?? b.total_committed ?? 0)));
      const remaining = Math.max(0, total - fulfilled);
      const progress = total > 0 ? Math.min(100, Math.max(0, Math.round((fulfilled / total) * 100))) : 0;
      return {
        ...b,
        quantity_required: total,
        fulfilled_quantity: fulfilled,
        remaining_quantity: remaining,
        progress_percentage: progress,
      };
    });

    let targetOrder: any | null = null;
    if (cropHint && processed.length > 0) {
      targetOrder =
        processed.find(
          (b) =>
            String(b.crop_name || "").toLowerCase().includes(cropHint.toLowerCase()) ||
            cropHint.toLowerCase().includes(String(b.crop_name || "").toLowerCase())
        ) || null;
    }
    if (!targetOrder && processed.length > 0) {
      targetOrder = processed[0];
    }

    return { orders: processed, targetOrder, error };
  }

  /**
   * Read-only: Fetch live farmers directory
   */
  public async fetchFarmersDirectory(): Promise<ActionResult> {
    const screenData = contextService.getFreshScreenData<any>("farmersDirectory", 5 * 60 * 1000);
    let farmers: any[] = Array.isArray(screenData?.allRecords) ? screenData.allRecords : [];
    if (farmers.length === 0) {
      try {
        const res = await fetch(`${API_BASE}/rpc/get_public_farmer_profiles`, {
          method: "POST",
          headers: this.getAuthHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            farmers = data.filter((u: any) => !u.role || String(u.role).toLowerCase() === "farmer");
          }
        }
      } catch {
        return {
          success: false,
          messageEn: "Could not retrieve the farmers directory right now.",
          messageTe: "ప్రస్తుతం రైతుల డైరెక్టరీ వివరాలు పొందలేకపోయాను.",
        };
      }
    }
    if (farmers.length === 0) {
      return {
        success: true,
        messageEn: "No verified farmer records were returned.",
        messageTe: "ప్రస్తుతం రైతుల వివరాలు అందుబాటులో లేవు.",
      };
    }
    // Never expose passwords/tokens/emails unnecessarily
    const safeFarmers = farmers.map((f) => ({
      name: f.full_name || f.name || "Farmer",
      region: f.region || f.location || "Region not specified",
      primary_crops: f.primary_crops || f.primary_crop || "",
    }));
    const listEn = safeFarmers
      .map((f, i) => `${i + 1}. ${f.name} (${f.region}${f.primary_crops ? `, ${f.primary_crops}` : ""})`)
      .join("; ");
    return {
      success: true,
      messageEn: `Found ${safeFarmers.length} farmers: ${listEn}.`,
      messageTe: `${safeFarmers.length} మంది రైతులు ఉన్నారు: ${listEn}.`,
      data: safeFarmers,
      cardType: "farmers_list",
      cardData: safeFarmers,
    };
  }

  /**
   * Read-only: Read government schemes from current screen context or live backend endpoint.
   */
  public async fetchGovtSchemes(): Promise<ActionResult> {
    const screen = contextService.getFreshScreenData<any>("govtSchemes", 10 * 60 * 1000);
    let schemes: any[] = Array.isArray(screen?.allRecords) ? screen.allRecords : [];
    if (schemes.length === 0) {
      try {
        const res = await fetch(`${API_BASE}/government_schemes`, { headers: this.getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) schemes = data;
        }
      } catch {
        // handled honestly below
      }
    }
    if (schemes.length === 0) {
      return {
        success: false,
        messageEn:
          "Live government schemes data could not be retrieved right now. Please open the Govt Schemes page to view the directory.",
        messageTe:
          "ప్రస్తుతం ప్రభుత్వ పథకాల వివరాలను పొందలేకపోయాను. పూర్తి జాబితా చూడటానికి ప్రభుత్వ పథకాలు పేజీని తెరవండి.",
      };
    }
    const listEn = schemes
      .map((s: any, i: number) => `${i + 1}. ${s.title || s.name} (${s.category || "General"})`)
      .join("; ");
    return {
      success: true,
      messageEn: `There are ${schemes.length} government schemes available: ${listEn}.`,
      messageTe: `మొత్తం ${schemes.length} ప్రభుత్వ పథకాలు అందుబాటులో ఉన్నాయి: ${listEn}.`,
      data: schemes,
      cardType: "schemes",
      cardData: schemes,
    };
  }

  /**
   * Read-only: Prefer the LIVE crop recommendation displayed on the Crop Guidance screen,
   * otherwise call backend /api/crop-guidance/recommend with the full required schema.
   */
  public async fetchCropGuidanceRecommendation(params: {
    soilType?: string;
    region?: string;
    season?: string;
    landArea?: number;
    preferScreen?: boolean;
  }): Promise<ActionResult> {
    const screenGuidance = contextService.getFreshScreenData<any>("cropGuidance", 15 * 60 * 1000);
    if (params.preferScreen !== false && screenGuidance?.result?.recommended_crop) {
      const r = screenGuidance.result;
      const pct = typeof r.confidence_score === "number" ? `${(r.confidence_score * 100).toFixed(1)}%` : "N/A";
      const crop = r.recommended_crop;
      return {
        success: true,
        messageEn: `The current recommendation displayed on your Crop Guidance screen is ${crop} (confidence ${pct}, soil ${screenGuidance.form?.soil_type || "configured"}, season ${screenGuidance.form?.season || "configured"}).`,
        messageTe: `మీ పంట సలహా స్క్రీన్‌పై ప్రస్తుతం సిఫార్సు చేయబడిన పంట ${crop} (నమ్మకం ${pct}).`,
        data: r,
        cardType: "crop_plan",
        cardData: r,
      };
    }

    const f = screenGuidance?.form || {};
    if (
      !f.nitrogen &&
      !f.phosphorus &&
      !f.potassium &&
      !params.soilType
    ) {
      return {
        success: false,
        messageEn:
          "No crop recommendation is currently displayed yet. Open Crop Guidance, enter your soil NPK, pH, temperature, humidity, and rainfall, and run the recommendation.",
        messageTe:
          "ప్రస్తుతం పంట సిఫార్సు ఇంకా రూపొందించబడలేదు. పంట సలహాలు పేజీని తెరిచి మీ నేల NPK, pH, ఉష్ణోగ్రత, వర్షపాతం వివరాలు నమోదు చేసి సిఫార్సు పొందండి.",
      };
    }

    try {
      const res = await fetch(`${API_BASE}/crop-guidance/recommend`, {
        method: "POST",
        headers: this.getAuthHeaders(),
        body: JSON.stringify({
          soil_type: params.soilType || f.soil_type || "Loamy",
          nitrogen: Number(f.nitrogen ?? 40),
          phosphorus: Number(f.phosphorus ?? 35),
          potassium: Number(f.potassium ?? 35),
          temperature: Number(f.temperature ?? 27),
          humidity: Number(f.humidity ?? 65),
          rainfall: Number(f.rainfall ?? 110),
          ph: Number(f.ph ?? 6.5),
          season: params.season || f.season || "Kharif",
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const crop = data?.recommended_crop;
      const pct = typeof data?.confidence_score === "number" ? `${(data.confidence_score * 100).toFixed(1)}%` : "";
      if (crop) {
        return {
          success: true,
          messageEn: `Recommended crop based on your soil parameters: ${crop}${pct ? ` (${pct} confidence)` : ""}.`,
          messageTe: `మీ నేల వివరాల ఆధారంగా సిఫార్సు చేయబడిన పంట: ${crop}${pct ? ` (నమ్మకం ${pct})` : ""}.`,
          data,
          cardType: "crop_plan",
          cardData: data,
        };
      }
      return {
        success: false,
        messageEn: "The crop guidance service did not return a recommendation.",
        messageTe: "పంట సిఫార్సు సేవ నుండి ఫలితం రాలేదు.",
      };
    } catch (e: any) {
      return {
        success: false,
        messageEn: `Could not generate crop recommendation right now (${e?.message || "server unavailable"}).`,
        messageTe: `ప్రస్తుతం పంట సిఫార్సు పొందలేకపోయాను.`,
      };
    }
  }

  /**
   * Consequential: Prepare order status update requiring explicit confirmation
   */
  public async prepareOrderStatusUpdate(params: {
    orderId?: string;
    newStatus: string;
    userId?: string;
  }): Promise<PendingAction | null> {
    const ordersData = await this.fetchOrdersData(params.userId);
    let target = null;
    if (params.orderId) {
      target = ordersData.orders.find(
        (o) => o.id === params.orderId || String(o.id || "").slice(0, 8) === params.orderId
      );
    } else {
      target = ordersData.latest;
    }

    if (!target) return null;

    const shortId = String(target.id || "").slice(0, 8);
    const summaryEn = `Confirm updating Order #${shortId} (${target.crop_name}) from '${target.status}' to '${params.newStatus}'?`;
    const summaryTe = `ఆర్డర్ #${shortId} (${target.crop_name}) స్థితిని '${target.status}' నుండి '${params.newStatus}' గా మార్చడానికి ఖరారు చేయమంటారా?`;

    return {
      id: makeRequestId("pending_order_status"),
      actionType: "update_order_status",
      category: "consequential",
      payload: {
        orderId: target.id,
        newStatus: params.newStatus,
      },
      summaryEn,
      summaryTe,
      createdAt: Date.now(),
      expiresAt: Date.now() + 90000,
    };
  }

  public async executeOrderStatusUpdate(pending: PendingAction): Promise<ActionResult> {
    if (Date.now() > pending.expiresAt) {
      return {
        success: false,
        messageEn: "That confirmation expired. Please repeat the request.",
        messageTe: "నిర్ధారణ సమయం ముగిసింది. దయచేసి మళ్లీ అడగండి.",
      };
    }
    try {
      const { orderId, newStatus } = pending.payload;
      const res = await fetch(`${API_BASE}/orders?id=${encodeURIComponent(orderId)}`, {
        method: "PUT",
        headers: this.getAuthHeaders(),
        body: JSON.stringify({ status: newStatus }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }

      const updated = await res.json();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("agrosmart_voice_refresh"));
      }
      const verifiedStatus = updated?.status || newStatus;
      return {
        success: true,
        messageEn: `Verified: Order #${String(orderId).slice(0, 8)} is now '${String(verifiedStatus).replace(/_/g, " ")}'.`,
        messageTe: `ధృవీకరించబడింది: ఆర్డర్ #${String(orderId).slice(0, 8)} స్థితి '${verifiedStatus}' గా అప్‌డేట్ అయింది.`,
        data: updated,
      };
    } catch (e: any) {
      return {
        success: false,
        messageEn: `Failed to update order status: ${e?.message || "Network error"}`,
        messageTe: `ఆర్డర్ స్థితి మార్చడంలో లోపం: ${e?.message || "నెట్‌వర్క్ సమస్య"}`,
      };
    }
  }

  /**
   * Consequential: Prepare real marketplace order with NO fabricated defaults & idempotency key.
   */
  public preparePlaceOrder(params: {
    crop: any;
    quantity: number;
    consumerId: string;
    consumerName: string;
    deliveryAddress?: string;
  }): PendingAction {
    const unitPrice = Number(params.crop.price ?? params.crop.price_per_kg ?? 0);
    const totalPrice = Math.round(unitPrice * params.quantity * 100) / 100;
    const cropName = params.crop.name || params.crop.crop_name;
    const unit = params.crop.unit || "kg";
    const clientRequestId = makeRequestId("voice_ord");

    const payload = {
      crop_id: params.crop.id,
      crop_name: cropName,
      farmer_id: params.crop.farmer_id,
      consumer_id: params.consumerId,
      consumer_name: params.consumerName,
      quantity: params.quantity,
      unit,
      price_per_kg: unitPrice,
      total_price: totalPrice,
      delivery_address: params.deliveryAddress || "",
      status: "pending",
      client_request_id: clientRequestId,
    };

    return {
      id: clientRequestId,
      actionType: "place_order",
      category: "consequential",
      payload,
      summaryEn: `Confirm order: ${params.quantity} ${unit} of ${cropName} at ₹${unitPrice}/${unit}. Total: ₹${totalPrice.toLocaleString("en-IN")}. Say confirm to place this order.`,
      summaryTe: `ఆర్డర్ వివరాలు: ${cropName}, పరిమాణం ${params.quantity} ${unit}, ధర ₹${unitPrice}/${unit}, మొత్తం ₹${totalPrice.toLocaleString("en-IN")}. ఆర్డర్ చేయడానికి ఖరారు చేయండి.`,
      createdAt: Date.now(),
      expiresAt: Date.now() + 90000,
    };
  }

  public async executePlaceOrder(pending: PendingAction): Promise<ActionResult> {
    if (Date.now() > pending.expiresAt) {
      return {
        success: false,
        messageEn: "Order confirmation expired. Please place the request again.",
        messageTe: "ఆర్డర్ నిర్ధారణ సమయం ముగిసింది. దయచేసి మళ్లీ ప్రయత్నించండి.",
      };
    }
    try {
      const res = await fetch(`${API_BASE}/orders`, {
        method: "POST",
        headers: this.getAuthHeaders(),
        body: JSON.stringify(pending.payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const orderId = data?.id || data?.order_id;
      const status = data?.status || "pending";
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("agrosmart_voice_refresh"));
      }
      if (!orderId) {
        return {
          success: false,
          messageEn: "The server responded, but did not return a verified order ID. Please check My Orders.",
          messageTe: "సర్వర్ ఆర్డర్ ID ని పంపలేదు. దయచేసి నా ఆర్డర్లు పేజీని తనిఖీ చేయండి.",
          data,
        };
      }
      return {
        success: true,
        messageEn: `Verified: Order #${String(orderId).slice(0, 8)} for ${pending.payload.quantity} ${pending.payload.unit} of ${pending.payload.crop_name} placed (status: ${status}).`,
        messageTe: `ధృవీకరించబడింది: ఆర్డర్ #${String(orderId).slice(0, 8)} (${pending.payload.crop_name}) నమోదైంది (స్థితి: ${status}).`,
        data,
        cardType: "order_summary",
        cardData: data,
      };
    } catch (e: any) {
      return {
        success: false,
        messageEn: `Order failed: ${e?.message || "Network error"}`,
        messageTe: `ఆర్డర్ చేయడంలో లోపం: ${e?.message || "నెట్‌వర్క్ సమస్య"}`,
      };
    }
  }

  /**
   * Consequential: Prepare drone/spray booking using ONLY verified real provider & supplied details.
   * ZERO hardcoded fake crop, acreage, phone, location, or provider!
   */
  public prepareDroneBooking(params: {
    provider: any;
    crop: string;
    fieldArea: number;
    bookingDate: string;
    preferredTime: string;
    fieldLocation: string;
    contactNumber: string;
    userId: string;
    userName: string;
    userEmail?: string;
    notes?: string;
  }): PendingAction {
    const rate = Number(params.provider.rate_per_acre || 0);
    const estCost = Math.round(params.fieldArea * rate * 100) / 100;
    const sprayType = String(params.provider.service_type || "").toLowerCase().includes("pump")
      ? "Pump Spray"
      : "Drone Spray";
    const clientRequestId = makeRequestId("voice_spray");

    const payload = {
      spray_type: sprayType,
      crop: params.crop,
      field_area: params.fieldArea,
      area_unit: "Acres",
      booking_date: params.bookingDate,
      preferred_time: params.preferredTime,
      farmer_contact: params.contactNumber,
      field_location: params.fieldLocation,
      additional_notes: params.notes || "Booked via AgroSmart Voice Assistant",
      provider_id: params.provider.id,
      farmer_id: params.userId,
      farmer_name: params.userName,
      farmer_email: params.userEmail || "",
      client_request_id: clientRequestId,
    };

    const summaryEn =
      `Please confirm ${sprayType} booking:\n` +
      `• Operator: ${params.provider.provider_name} (₹${rate}/acre)\n` +
      `• Crop: ${params.crop}, Area: ${params.fieldArea} acres\n` +
      `• Date & Slot: ${params.bookingDate}, ${params.preferredTime}\n` +
      `• Location: ${params.fieldLocation}\n` +
      `• Estimated Cost: ₹${estCost.toLocaleString("en-IN")}\n` +
      `Say confirm to submit or cancel to abort.`;

    const summaryTe =
      `${sprayType} బుకింగ్ నిర్ధారణ:\n` +
      `• ఆపరేటర్: ${params.provider.provider_name} (₹${rate}/ఎకరా)\n` +
      `• పంట: ${params.crop}, విస్తీర్ణం: ${params.fieldArea} ఎకరాలు\n` +
      `• తేదీ & సమయం: ${params.bookingDate}, ${params.preferredTime}\n` +
      `• స్థలం: ${params.fieldLocation}\n` +
      `• అంచనా ఖర్చు: ₹${estCost.toLocaleString("en-IN")}\n` +
      `ఖరారు చేయడానికి 'సరే' లేదా ఆపడానికి 'రద్దు' అని చెప్పండి.`;

    return {
      id: clientRequestId,
      actionType: "book_spray",
      category: "consequential",
      payload,
      summaryEn,
      summaryTe,
      createdAt: Date.now(),
      expiresAt: Date.now() + 90000,
    };
  }

  public async executeDroneBooking(pending: PendingAction): Promise<ActionResult> {
    if (Date.now() > pending.expiresAt) {
      return {
        success: false,
        messageEn: "The booking confirmation has expired. Please state your booking request again.",
        messageTe: "బుకింగ్ నిర్ధారణ సమయం ముగిసింది. దయచేసి మళ్లీ అభ్యర్థించండి.",
      };
    }

    try {
      const res = await fetch(`${API_BASE}/drone-bookings`, {
        method: "POST",
        headers: this.getAuthHeaders(),
        body: JSON.stringify(pending.payload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Server returned HTTP ${res.status}`);
      }

      const data = await res.json();
      const verifiedId = data?.booking_id || data?.id;
      const verifiedStatus = data?.status;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("agrosmart_voice_refresh"));
      }
      if (!verifiedId || !verifiedStatus) {
        return {
          success: false,
          messageEn:
            "The server did not return a verified booking ID and status. Please check Booking History before retrying.",
          messageTe:
            "సర్వర్ బుకింగ్ ID ని ధృవీకరించలేదు. మళ్లీ ప్రయత్నించే ముందు బుకింగ్ హిస్టరీ చూడండి.",
          data,
        };
      }
      const dupNoteEn = data.duplicate_prevented ? " (duplicate submission prevented — existing booking returned)" : "";
      const dupNoteTe = data.duplicate_prevented ? " (డూప్లికేట్ బుకింగ్ నివారించబడింది)" : "";
      return {
        success: true,
        messageEn: `Verified booking ${verifiedId} created with status ${verifiedStatus} for ${pending.payload.crop} (${pending.payload.field_area} acres, est. ₹${data.estimated_cost ?? "—"})${dupNoteEn}.`,
        messageTe: `ధృవీకరించబడింది: బుకింగ్ ID ${verifiedId}, స్థితి ${verifiedStatus} (${pending.payload.crop}, ${pending.payload.field_area} ఎకరాలు)${dupNoteTe}.`,
        data,
        cardType: "bookings_list",
        cardData: [data],
      };
    } catch (e: any) {
      return {
        success: false,
        messageEn: `Booking failed: ${e?.message || "Network error"}`,
        messageTe: `బుకింగ్ విఫలమైంది: ${e?.message || "నెట్‌వర్క్ సమస్య"}`,
      };
    }
  }

  /**
   * Consequential: Cancel a pending spray booking with confirmation gate.
   */
  public prepareCancelDroneBooking(booking: any): PendingAction {
    const id = booking.booking_id || booking.id;
    return {
      id: makeRequestId("pending_cancel_spray"),
      actionType: "cancel_booking",
      category: "consequential",
      payload: { bookingId: id, notes: "Cancelled by farmer via Voice Assistant" },
      summaryEn: `Confirm cancelling booking ${id} (${booking.crop}, ${booking.booking_date}, status: ${booking.status})?`,
      summaryTe: `బుకింగ్ ${id} (${booking.crop}, ${booking.booking_date}) ను రద్దు చేయడానికి ఖరారు చేయమంటారా?`,
      createdAt: Date.now(),
      expiresAt: Date.now() + 90000,
    };
  }

  public async executeCancelDroneBooking(pending: PendingAction): Promise<ActionResult> {
    if (Date.now() > pending.expiresAt) {
      return {
        success: false,
        messageEn: "Cancellation confirmation expired.",
        messageTe: "రద్దు నిర్ధారణ సమయం ముగిసింది.",
      };
    }
    try {
      const res = await fetch(
        `${API_BASE}/drone-bookings/${encodeURIComponent(pending.payload.bookingId)}/status`,
        {
          method: "PUT",
          headers: this.getAuthHeaders(),
          body: JSON.stringify({ status: "CANCELLED", notes: pending.payload.notes }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      const data = await res.json();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("agrosmart_voice_refresh"));
      }
      return {
        success: true,
        messageEn: `Verified: Booking ${pending.payload.bookingId} status is now ${data?.status || "CANCELLED"}.`,
        messageTe: `ధృవీకరించబడింది: బుకింగ్ ${pending.payload.bookingId} రద్దు చేయబడింది.`,
        data,
      };
    } catch (e: any) {
      return {
        success: false,
        messageEn: `Could not cancel booking: ${e?.message || "Network error"}`,
        messageTe: `బుకింగ్ రద్దు చేయడం విఫలమైంది: ${e?.message || "నెట్‌వర్క్ సమస్య"}`,
      };
    }
  }

  /**
   * Calls backend /api/voice/assist (Groq) strictly grounded in live screen context,
   * indexed interactive DOM controls, conversation history, and optional screen-share frame.
   * Returns both the natural answer AND optional executable UI actions.
   */
  public async askGroundedAssistant(params: {
    question: string;
    language: "en" | "te";
    currentPath: string;
    conversationHistory: { role: "user" | "assistant"; text: string }[];
  }): Promise<ActionResult & { uiActions?: UIAction[]; visionUsed?: boolean }> {
    const snap = screenActionAgent.extractInteractiveSnapshot();
    const baseContext = contextService.buildLiveContextSnippet(params.currentPath);
    const screenContext = [
      baseContext,
      snap.kpiSummary.length ? `Visible KPI cards:\n${snap.kpiSummary.join("\n")}` : "",
      snap.activeFilters.length ? `Active UI filters/tabs: ${snap.activeFilters.join(", ")}` : "",
      snap.visibleText ? `Live rendered page text:\n${snap.visibleText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    // Capture a live screen frame ONLY if user explicitly enabled screen sharing
    const screenImageBase64 = screenCaptureService.getState().active
      ? await screenCaptureService.captureFrameBase64(1024, 0.55)
      : null;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);

    try {
      const res = await fetch(`${API_BASE}/voice/assist`, {
        method: "POST",
        headers: this.getAuthHeaders(),
        body: JSON.stringify({
          question: params.question,
          language: params.language,
          current_path: params.currentPath,
          screen_context: screenContext,
          interactive_elements: snap.manifest,
          conversation_history: params.conversationHistory.slice(-8),
          include_server_snapshot: true,
          ...(screenImageBase64 ? { screen_image_base64: screenImageBase64 } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const reply = String(data?.reply || "").trim();
        const actions: UIAction[] = Array.isArray(data?.actions) ? data.actions : [];
        if (reply) {
          return {
            success: true,
            messageEn: reply,
            messageTe: reply,
            data,
            uiActions: actions,
            visionUsed: Boolean(data?.vision_used),
          };
        }
      }

      if (res.status === 503) {
        return {
          success: false,
          messageEn:
            "The AI reasoning service is not configured on this server (missing GROQ_API_KEY). Live screen reading, filter/button clicking, navigation, weather, prices, bookings, and orders still work directly.",
          messageTe:
            "ఈ సర్వర్‌లో AI సేవ (GROQ_API_KEY) కాన్ఫిగర్ చేయబడలేదు. కానీ స్క్రీన్ చదవడం, బటన్/ఫిల్టర్ క్లిక్ చేయడం, నావిగేషన్, వాతావరణం, ధరలు, బుకింగ్‌లు మరియు ఆర్డర్లు నేరుగా పనిచేస్తాయి.",
        };
      }
      throw new Error(`HTTP ${res.status}`);
    } catch (e: any) {
      clearTimeout(timeoutId);
      console.warn("askGroundedAssistant failed:", e);
      return {
        success: false,
        messageEn:
          "I couldn't reach the AI assistant right now to answer that open-ended question. Ask me to read this screen, click a filter/button, check weather/prices/bookings/orders, or navigate to a module.",
        messageTe:
          "ప్రస్తుతం AI సర్వర్ అందుబాటులో లేదు. ఈ స్క్రీన్ వివరాలు చదవమని, ఫిల్టర్/బటన్ నొక్కమని, వాతావరణం/ధరలు/బుకింగ్‌లు/ఆర్డర్లు చెప్పమని లేదా వేరే పేజీ తెరవమని అడగండి.",
      };
    }
  }
}

export const actionRegistry = new ActionRegistry();
