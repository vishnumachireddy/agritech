// Live Screen Context Registry & Safe DOM Context Extraction Service for AgroSmart AI
// Publishes exact live application state across EVERY module (visible vs all records,
// filters, search query, pagination, selected item, rejected records & reasons, available actions)
// AND safely extracts visible rendered text from <main> (scrubbing passwords, tokens, hidden fields).

import { ROUTE_REGISTRY, RouteEntry } from "./RouteRegistry";
import { wmoCodeToConditionTe } from "@/services/weatherService";

export interface ScreenDataPayload {
  visibleRecords?: any[];
  allRecords?: any[];
  rejectedRecords?: any[];
  filters?: Record<string, any>;
  searchQuery?: string;
  pagination?: { page?: number; pageSize?: number; total?: number; totalPages?: number };
  selectedItem?: any;
  availableActions?: string[];
  [key: string]: any;
}

export interface PageContext {
  pathname: string;
  title: string;
  description: string;
  suggestedActions: string[];
  visibleHeadings: string[];
  visibleKeyActions: string[];
}

const SENSITIVE_TEXT_RE = /\b(bearer\s+[a-z0-9._-]+|eyJ[a-zA-Z0-9._-]{20,}|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/gi;

function scrubSensitive(text: string): string {
  return text.replace(SENSITIVE_TEXT_RE, "[REDACTED]");
}

function summarizeRecord(r: any): string {
  if (!r || typeof r !== "object") return String(r);
  const label =
    r.name ||
    r.crop_name ||
    r.crop ||
    r.provider_name ||
    r.title ||
    r.scheme_name ||
    r.full_name ||
    r.booking_id ||
    r.id ||
    "Record";
  const parts: string[] = [String(label)];
  if (r.status) parts.push(`status=${r.status}`);
  if (r.price !== undefined) parts.push(`₹${r.price}/${r.unit || "kg"}`);
  if (r.rate_per_acre !== undefined) parts.push(`₹${r.rate_per_acre}/acre`);
  if (r.msp !== undefined) parts.push(`MSP=₹${r.msp}`);
  if (r.service_type) parts.push(r.service_type);
  if (r.service_region || r.region || r.location) parts.push(String(r.service_region || r.region || r.location));
  if (r.estimated_cost !== undefined) parts.push(`est=₹${r.estimated_cost}`);
  if (r.total_price !== undefined) parts.push(`total=₹${r.total_price}`);
  if (r.quantity !== undefined) parts.push(`qty=${r.quantity}${r.unit ? " " + r.unit : ""}`);
  if (r.rejection_reason) parts.push(`rejection_reason="${r.rejection_reason}"`);
  if (r.cancellation_reason) parts.push(`cancellation_reason="${r.cancellation_reason}"`);
  if (r.demand) parts.push(`demand=${r.demand}`);
  return parts.join(", ");
}

export class ContextService {
  private screenData: Map<string, { value: any; updatedAt: number }> = new Map();

  public setScreenData(key: string, value: ScreenDataPayload | any) {
    this.screenData.set(key, { value, updatedAt: Date.now() });
  }

  public getScreenData<T = any>(key: string): T | null {
    const entry = this.screenData.get(key);
    return entry ? (entry.value as T) : null;
  }

  public getScreenDataAgeMs(key: string): number {
    const entry = this.screenData.get(key);
    if (!entry) return Number.POSITIVE_INFINITY;
    return Date.now() - entry.updatedAt;
  }

  public clearScreenData(key: string) {
    this.screenData.delete(key);
  }

  public getAllScreenData(): Record<string, any> {
    const out: Record<string, any> = {};
    this.screenData.forEach((entry, key) => {
      out[key] = entry.value;
    });
    return out;
  }

  public getCurrentPageMetadata(
    pathname: string,
    language: "en" | "te" = "en"
  ): {
    entry: RouteEntry | null;
    title: string;
    description: string;
    suggestedActions: string[];
  } {
    const entry =
      [...ROUTE_REGISTRY]
        .sort((a, b) => b.path.length - a.path.length)
        .find((r) => r.path === pathname || pathname.startsWith(r.path + "/")) || null;

    if (entry) {
      return {
        entry,
        title: language === "te" ? entry.titleTe : entry.titleEn,
        description: language === "te" ? entry.descriptionTe : entry.descriptionEn,
        suggestedActions:
          language === "te" ? entry.suggestedActionsTe : entry.suggestedActionsEn,
      };
    }

    return {
      entry: null,
      title: language === "te" ? "ఈ పేజీ" : "Current Page",
      description:
        language === "te"
          ? "మీరు ప్రస్తుతం AgroSmart AI పోర్టల్‌లో ఉన్నారు."
          : "You are currently on a page in the AgroSmart AI portal.",
      suggestedActions:
        language === "te"
          ? ["డ్యాష్‌బోర్డ్‌కు వెళ్ళండి", "పంట స్కానర్ తెరవండి"]
          : ["Go to Dashboard", "Open Crop Scanner"],
    };
  }

  /**
   * Resolves the canonical screenData key for a given route.
   */
  public getActiveModuleKey(pathname: string): string | null {
    if (pathname.startsWith("/farmer/weather")) return "weather";
    if (pathname.startsWith("/farmer/dashboard")) return "dashboard";
    if (pathname.startsWith("/farmer/crop-scanner")) return "cropScan";
    if (pathname.startsWith("/farmer/spray-booking/history")) return "droneBookingHistory";
    if (pathname.startsWith("/farmer/spray-booking")) return "droneBooking";
    if (pathname.startsWith("/provider/spray-bookings")) return "providerBookings";
    if (pathname.startsWith("/farmer/orders")) return "farmerOrders";
    if (pathname.startsWith("/farmer/crop-guidance")) return "cropGuidance";
    if (pathname.startsWith("/farmer/irrigation")) return "irrigation";
    if (pathname.startsWith("/farmer/fertilizer")) return "fertilizer";
    if (pathname.startsWith("/farmer/demand-supply")) return "demandSupply";
    if (pathname.startsWith("/farmer/regional-insights")) return "regionalInsights";
    if (pathname.startsWith("/farmer/govt-schemes")) return "govtSchemes";
    if (pathname.startsWith("/farmer/profile")) return "profile";
    if (pathname.startsWith("/agri-chrono")) return "agriChrono";
    if (pathname.startsWith("/consumer/dashboard")) return "consumerDashboard";
    if (pathname.startsWith("/consumer/market")) return "agriMarket";
    if (pathname.startsWith("/consumer/marketplace")) return "marketplace";
    if (pathname.startsWith("/consumer/bulk")) return "bulkOrders";
    if (pathname.startsWith("/consumer/demand")) return "demandTrends";
    if (pathname.startsWith("/consumer/farmers")) return "farmersDirectory";
    if (pathname.startsWith("/consumer/orders/")) return "orderTracking";
    if (pathname.startsWith("/consumer/orders")) return "myOrders";
    if (pathname.startsWith("/consumer/traceability")) return "traceability";
    if (pathname.startsWith("/consumer/spray-bookings")) return "providerBookings";
    if (pathname.startsWith("/consumer/profile")) return "profile";
    return null;
  }

  /**
   * Safely extracts visible landmarks AND non-sensitive rendered text from <main>.
   * Explicitly excludes scripts, styles, SVGs, password/token inputs, hidden nodes, and the voice widget.
   */
  public getSafeVisibleLandmarks(): {
    headings: string[];
    buttonLabels: string[];
    visibleSummary: string;
  } {
    if (typeof document === "undefined") {
      return { headings: [], buttonLabels: [], visibleSummary: "" };
    }

    const headings: string[] = [];
    const buttonLabels: string[] = [];
    let visibleSummary = "";

    try {
      const root = document.querySelector("main") || document.body;

      root.querySelectorAll("h1, h2, h3").forEach((el) => {
        if (el.closest("[data-voice-assistant]")) return;
        const text = el.textContent?.replace(/\s+/g, " ").trim();
        if (text && text.length < 100 && !headings.includes(text)) {
          headings.push(scrubSensitive(text));
        }
      });

      root.querySelectorAll("button, [role='button']").forEach((el) => {
        if (el.closest("[data-voice-assistant]")) return;
        const text = el.textContent?.replace(/\s+/g, " ").trim();
        if (
          text &&
          text.length > 2 &&
          text.length < 40 &&
          !buttonLabels.includes(text) &&
          buttonLabels.length < 12
        ) {
          buttonLabels.push(scrubSensitive(text));
        }
      });

      const clone = root.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll(
          "script, style, svg, input, select, textarea, [type='password'], [hidden], [data-sensitive], [data-voice-assistant], [aria-hidden='true']"
        )
        .forEach((n) => n.remove());
      visibleSummary = scrubSensitive((clone.textContent || "").replace(/\s+/g, " ").trim()).slice(
        0,
        2400
      );
    } catch (e) {
      console.warn("ContextService DOM landmark extraction error:", e);
    }

    return {
      headings: headings.slice(0, 10),
      buttonLabels: buttonLabels.slice(0, 12),
      visibleSummary,
    };
  }

  /**
   * Builds a rich, exact live-data context snippet (passed to backend /api/voice/assist for grounded answers).
   * Preserves ALL relevant records (not just 1) and distinguishes visible vs total when filtered/paginated.
   */
  public buildLiveContextSnippet(pathname: string): string {
    const parts: string[] = [`Current route: ${pathname}`];
    const activeKey = this.getActiveModuleKey(pathname);

    if (activeKey) {
      const data = this.getScreenData<any>(activeKey);
      if (data) {
        if (data.filters && Object.keys(data.filters).length > 0) {
          parts.push(`Active filters: ${JSON.stringify(data.filters)}`);
        }
        if (data.searchQuery) {
          parts.push(`Active search query: "${data.searchQuery}"`);
        }
        if (data.pagination) {
          parts.push(`Pagination: ${JSON.stringify(data.pagination)}`);
        }
        if (data.selectedItem) {
          parts.push(`Selected item: ${summarizeRecord(data.selectedItem)}`);
        }
        if (Array.isArray(data.availableActions) && data.availableActions.length > 0) {
          parts.push(`Available actions: ${data.availableActions.join(", ")}`);
        }
        if (Array.isArray(data.allRecords)) {
          const visLen = Array.isArray(data.visibleRecords) ? data.visibleRecords.length : data.allRecords.length;
          parts.push(`Records on screen: showing ${visLen} visible of ${data.allRecords.length} total.`);
          const slice = data.allRecords.slice(0, 40).map((r: any, i: number) => `${i + 1}. ${summarizeRecord(r)}`);
          if (slice.length > 0) {
            parts.push(`All records (${data.allRecords.length}):\n${slice.join("\n")}`);
          }
        }
        if (Array.isArray(data.allProviders) && data.allProviders.length > 0) {
          parts.push(
            `All spray providers (${data.allProviders.length}):\n` +
              data.allProviders.map((p: any, i: number) => `${i + 1}. ${summarizeRecord(p)}`).join("\n")
          );
        }
        if (Array.isArray(data.rejectedRecords) && data.rejectedRecords.length > 0) {
          parts.push(
            `Rejected/cancelled records (${data.rejectedRecords.length}):\n` +
              data.rejectedRecords
                .map((r: any, i: number) => `${i + 1}. ${summarizeRecord(r)}`)
                .join("\n")
          );
        }
        if (data.apiError) {
          parts.push(`API Error visible on screen: ${data.apiError}`);
        }
      }
    }

    const weather = this.getScreenData("weather");
    if (weather?.current) {
      const loc = weather.location?.formatted_location || weather.location?.name || "Unknown location";
      parts.push(
        `Live Weather (${loc}): ${weather.current.temperature}°C, ${weather.current.condition}, humidity ${weather.current.humidity}%, wind ${weather.current.wind_speed} km/h, feels like ${weather.current.feels_like}°C, source=${weather.source || "open-meteo"}, observed_at=${weather.observed_at || "unknown"}.`
      );
    }

    const dashboard = this.getScreenData("dashboard");
    if (dashboard) {
      parts.push(
        `Farmer Dashboard KPIs: ${dashboard.totalCrops ?? 0} crops, ${dashboard.activeOrders ?? 0} active orders (${dashboard.pending ?? 0} pending), ₹${dashboard.revenue ?? 0} delivered revenue.`
      );
    }

    const scan = this.getScreenData("cropScan");
    if (scan?.disease) {
      parts.push(
        `Crop Scan Result: disease=${scan.disease}, confidence=${scan.confidence}%, severity=${scan.severity}${scan.crop ? `, crop=${scan.crop}` : ""}${scan.recommendations ? `, recommendations=${Array.isArray(scan.recommendations) ? scan.recommendations.join("; ") : scan.recommendations}` : ""}.`
      );
    } else if (scan?.scanStatus) {
      parts.push(`Crop Scan Status: ${scan.scanStatus}`);
    }

    const landmarks = this.getSafeVisibleLandmarks();
    if (landmarks.headings.length > 0) {
      parts.push(`Visible headings: ${landmarks.headings.join(" | ")}`);
    }
    if (landmarks.visibleSummary) {
      parts.push(`Visible page text: ${landmarks.visibleSummary.slice(0, 1400)}`);
    }

    return scrubSensitive(parts.join("\n"));
  }

  /**
   * Returns a concise live-binding status summary for the voice assistant header UI.
   */
  public getLiveStatusBadge(pathname: string, language: "en" | "te" = "en"): string {
    const meta = this.getCurrentPageMetadata(pathname, language);
    const key = this.getActiveModuleKey(pathname);
    const data = key ? this.getScreenData<any>(key) : null;
    if (data && Array.isArray(data.allRecords)) {
      const total = data.allRecords.length;
      const visible = Array.isArray(data.visibleRecords) ? data.visibleRecords.length : total;
      const filterStr =
        data.filters?.status && data.filters.status !== "ALL" ? ` • ${data.filters.status}` : "";
      return language === "te"
        ? `లైవ్: ${meta.title} • ${total} రికార్డులు (${visible} కనిపిస్తున్నాయి)${filterStr}`
        : `Live: ${meta.title} • ${total} records (${visible} visible)${filterStr}`;
    }
    if (pathname.startsWith("/farmer/weather") && data?.current) {
      return `Live: ${data.location?.name || meta.title} • ${data.current.temperature}°C`;
    }
    return language === "te" ? `లైవ్: ${meta.title}` : `Live: ${meta.title}`;
  }

  /**
   * Reads ACTUAL live screen state for ANY route (both English & Telugu).
   */
  public buildPageExplanation(pathname: string, language: "en" | "te" = "en"): string {
    const meta = this.getCurrentPageMetadata(pathname, language);
    const activeKey = this.getActiveModuleKey(pathname);
    const d = activeKey ? this.getScreenData<any>(activeKey) : null;

    if (pathname.startsWith("/farmer/weather") && d?.current) {
      const loc = d.location?.formatted_location || d.location?.name || (language === "te" ? "మీ ప్రాంతం" : "your location");
      const condTe = wmoCodeToConditionTe(Number(d.current.weather_code ?? 0));
      const obs = d.observed_at || d.location?.updated_at || "";
      const src = d.source || "open-meteo";
      if (language === "te") {
        return `ప్రస్తుతం స్క్రీన్‌పై ${loc} వాతావరణం చూపిస్తోంది: ఉష్ణోగ్రత ${d.current.temperature}°C, ${condTe}, తేమ ${d.current.humidity} శాతం, గాలి వేగం ${d.current.wind_speed} కిలోమీటర్లు ప్రతి గంటకు, అనుభూతి ${d.current.feels_like}°C. మూలం: ${src}${obs ? `, సమయం: ${obs}` : ""}.`;
      }
      return `On the Weather screen right now, ${loc} is ${d.current.temperature}°C with ${d.current.condition}, ${d.current.humidity}% humidity, wind speed ${d.current.wind_speed} km/h, and feels like ${d.current.feels_like}°C. Source: ${src}${obs ? ` (observed ${obs})` : ""}.`;
    }

    if (pathname.startsWith("/farmer/dashboard") && d) {
      if (language === "te") {
        return `మీ డ్యాష్‌బోర్డ్‌లో ప్రస్తుతం ${d.totalCrops ?? 0} పంటలు, ${d.activeOrders ?? 0} యాక్టివ్ ఆర్డర్లు (${d.pending ?? 0} పెండింగ్‌లో ఉన్నాయి), మరియు ₹${Number(d.revenue || 0).toLocaleString("en-IN")} ఆదాయం కనిపిస్తున్నాయి.`;
      }
      return `Your Dashboard currently shows ${d.totalCrops ?? 0} registered crops, ${d.activeOrders ?? 0} active orders (${d.pending ?? 0} awaiting review), and ₹${Number(d.revenue || 0).toLocaleString("en-IN")} delivered revenue.`;
    }

    if (pathname.startsWith("/farmer/crop-scanner") && d) {
      if (d.disease) {
        if (language === "te") {
          return `మీ స్కాన్ ఫలితం: ${d.disease} వ్యాధి గుర్తించబడింది. తీవ్రత ${d.severity}, నమ్మకం ${d.confidence} శాతం.`;
        }
        return `Your Crop Scanner screen shows a diagnosis of ${d.disease} with ${d.confidence}% confidence and ${d.severity} severity.`;
      }
      return language === "te"
        ? `పంట స్కానర్ సిద్ధంగా ఉంది (స్థితి: ${d.scanStatus || "చిత్రం ఇంకా అప్‌లోడ్ చేయలేదు"}). ఆకు ఫోటో అప్‌లోడ్ చేసి స్కాన్ చేయండి.`
        : `The Crop Scanner is ready (status: ${d.scanStatus || "no image scanned yet"}). Upload or capture a leaf photo to run a diagnosis.`;
    }

    if ((pathname.startsWith("/farmer/spray-booking") || pathname.startsWith("/provider/spray-bookings")) && d) {
      const bookings = d.allRecords || d.bookings || [];
      const allProviders = d.allProviders || d.providers || [];
      const rejected = d.rejectedRecords || [];
      const filterNoteEn =
        d.filters?.status && d.filters.status !== "ALL"
          ? ` Showing ${(d.visibleRecords || []).length} filtered (${d.filters.status}) of ${bookings.length} total.`
          : "";
      const providerLineEn =
        allProviders.length > 0
          ? ` Available operators (${allProviders.length}): ${allProviders.map((p: any, i: number) => `${i + 1}. ${p.provider_name} (${p.service_type}, ₹${p.rate_per_acre}/acre)`).join("; ")}.`
          : "";
      const rejLineEn =
        rejected.length > 0
          ? ` Rejected/cancelled (${rejected.length}): ${rejected.map((r: any) => `${r.booking_id || r.crop} (${r.rejection_reason || r.cancellation_reason || "no reason recorded"})`).join("; ")}.`
          : "";
      if (language === "te") {
        const provTe =
          allProviders.length > 0
            ? ` అందుబాటులో ఉన్న ఆపరేటర్లు (${allProviders.length}): ${allProviders.map((p: any, i: number) => `${i + 1}. ${p.provider_name} (${p.service_type}, ₹${p.rate_per_acre}/ఎకరా)`).join(", ")}.`
            : "";
        return `డ్రోన్ మరియు స్ప్రే పేజీలో మొత్తం ${bookings.length} బుకింగ్‌లు ఉన్నాయి (${d.pendingCount ?? 0} పెండింగ్, ${d.completedCount ?? 0} పూర్తయ్యాయి, ${rejected.length} తిరస్కరించబడినవి/రద్దయినవి).${provTe}`;
      }
      return `On this Spray Booking page, there are ${bookings.length} total bookings (${d.pendingCount ?? 0} pending, ${d.completedCount ?? 0} completed, ${rejected.length} rejected/cancelled).${filterNoteEn}${providerLineEn}${rejLineEn}`;
    }

    if (d && Array.isArray(d.allRecords)) {
      const total = d.allRecords.length;
      const visible = Array.isArray(d.visibleRecords) ? d.visibleRecords.length : total;
      const names = (visible > 0 ? d.visibleRecords : d.allRecords)
        .slice(0, 15)
        .map((r: any) => r.name || r.crop_name || r.crop || r.title || r.scheme_name || r.full_name || r.booking_id || r.id)
        .filter(Boolean)
        .join(", ");
      const moreCount = Math.max(0, total - 15);
      const filterInfoEn = d.searchQuery ? ` filtered by "${d.searchQuery}"` : "";
      if (language === "te") {
        return `${meta.title} పేజీలో మొత్తం ${total} రికార్డులు ఉన్నాయి (ప్రస్తుతం స్క్రీన్‌పై ${visible} కనిపిస్తున్నాయి). ${names ? `వివరాలు: ${names}${moreCount > 0 ? ` మరియు మరో ${moreCount}` : ""}.` : ""}`;
      }
      return `${meta.title} currently has ${total} total records (showing ${visible} visible${filterInfoEn}).${names ? ` Items: ${names}${moreCount > 0 ? ` and ${moreCount} more` : ""}.` : ""}`;
    }

    const landmarks = this.getSafeVisibleLandmarks();
    const headingText = landmarks.headings.slice(0, 4).join(", ");

    if (language === "te") {
      let speech = `ఇది ${meta.title} పేజీ. ${meta.description}`;
      if (headingText) {
        speech += ` స్క్రీన్‌పై కనిపిస్తున్న విభాగాలు: ${headingText}.`;
      }
      if (meta.suggestedActions.length > 0) {
        speech += ` ఇక్కడ మీరు చేయగల పనులు: ${meta.suggestedActions.join(", ")}.`;
      }
      return speech;
    }

    let speech = `This is the ${meta.title} page. ${meta.description}`;
    if (headingText) {
      speech += ` Sections currently visible on screen: ${headingText}.`;
    }
    if (meta.suggestedActions.length > 0) {
      speech += ` On this page, you can: ${meta.suggestedActions.join(", ")}.`;
    }
    return speech;
  }
}

export const contextService = new ContextService();
