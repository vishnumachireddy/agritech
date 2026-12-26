// Live Screen Context Registry & Safe DOM Context Extraction Service for AgroSmart AI
// Lets pages publish real live state (weather, bookings, dashboard metrics, scan reports, orders)
// AND safely reads visible rendered text from <main> (never passwords, tokens, hidden fields).

import { ROUTE_REGISTRY, RouteEntry } from "./RouteRegistry";
import { wmoCodeToConditionTe } from "@/services/weatherService";

export interface PageContext {
  pathname: string;
  title: string;
  description: string;
  suggestedActions: string[];
  visibleHeadings: string[];
  visibleKeyActions: string[];
}

export class ContextService {
  private screenData: Map<string, { value: any; updatedAt: number }> = new Map();

  public setScreenData(key: string, value: any) {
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
    // Prefer longest matching route so /farmer/spray-booking/history beats /farmer/spray-booking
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
   * Safely extracts visible landmarks AND non-sensitive rendered text from the active screen (<main>).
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
        if (text && text.length < 90 && !headings.includes(text)) {
          headings.push(text);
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
          buttonLabels.length < 8
        ) {
          buttonLabels.push(text);
        }
      });

      // Extract clean visible text chunks excluding scripts, styles, forms inputs, and voice widget
      const clone = root.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll("script, style, svg, input, select, textarea, [data-voice-assistant], [aria-hidden='true']")
        .forEach((n) => n.remove());
      visibleSummary = (clone.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 750);
    } catch (e) {
      console.warn("ContextService DOM landmark extraction error:", e);
    }

    return {
      headings: headings.slice(0, 6),
      buttonLabels: buttonLabels.slice(0, 8),
      visibleSummary,
    };
  }

  /**
   * Builds a concise live-data context snippet (for grounding AI fallback answers).
   */
  public buildLiveContextSnippet(pathname: string): string {
    const parts: string[] = [`Current route: ${pathname}`];

    const weather = this.getScreenData("weather");
    if (weather?.current) {
      const loc = weather.location?.formatted_location || weather.location?.name || "Unknown location";
      parts.push(
        `Live Weather (${loc}): ${weather.current.temperature}°C, ${weather.current.condition}, humidity ${weather.current.humidity}%, wind ${weather.current.wind_speed} km/h, feels like ${weather.current.feels_like}°C.`
      );
    }

    const dashboard = this.getScreenData("dashboard");
    if (dashboard) {
      parts.push(
        `Dashboard KPIs: ${dashboard.totalCrops} crops, ${dashboard.activeOrders} active orders (${dashboard.pending} pending), ₹${dashboard.revenue} delivered revenue.`
      );
    }

    const scan = this.getScreenData("cropScan");
    if (scan?.disease) {
      parts.push(
        `Latest leaf scan: ${scan.disease} (${scan.confidence}% confidence, ${scan.severity} severity).`
      );
    }

    const booking = this.getScreenData("droneBooking") || this.getScreenData("droneBookingHistory");
    if (booking?.bookings) {
      parts.push(
        `Spray bookings: ${booking.bookings.length} total (${booking.pendingCount ?? 0} requested, ${booking.completedCount ?? 0} completed, ${booking.rejectedCount ?? 0} rejected).`
      );
    }

    const landmarks = this.getSafeVisibleLandmarks();
    if (landmarks.visibleSummary) {
      parts.push(`Visible page text: ${landmarks.visibleSummary.slice(0, 450)}`);
    }

    return parts.join("\n");
  }

  /**
   * Reads ACTUAL live screen state for the current page (both English & Telugu).
   */
  public buildPageExplanation(
    pathname: string,
    language: "en" | "te" = "en"
  ): string {
    const meta = this.getCurrentPageMetadata(pathname, language);

    // Route-specific live data readings
    if (pathname.startsWith("/farmer/weather")) {
      const w = this.getScreenData("weather");
      if (w?.current) {
        const loc = w.location?.formatted_location || w.location?.name || (language === "te" ? "మీ ప్రాంతం" : "your location");
        const condTe = wmoCodeToConditionTe(Number(w.current.weather_code ?? 0));
        if (language === "te") {
          return `ప్రస్తుతం స్క్రీన్‌పై ${loc} వాతావరణం చూపిస్తోంది: ఉష్ణోగ్రత ${w.current.temperature}°C, ${condTe}, తేమ ${w.current.humidity} శాతం, గాలి వేగం ${w.current.wind_speed} కిలోమీటర్లు ప్రతి గంటకు. అనుభూతి ఉష్ణోగ్రత ${w.current.feels_like}°C.`;
        }
        return `On the Weather screen right now, ${loc} is ${w.current.temperature}°C with ${w.current.condition}, ${w.current.humidity}% humidity, wind speed ${w.current.wind_speed} km/h, and feels like ${w.current.feels_like}°C.`;
      }
    }

    if (pathname.startsWith("/farmer/dashboard")) {
      const d = this.getScreenData("dashboard");
      if (d) {
        if (language === "te") {
          return `మీ డ్యాష్‌బోర్డ్‌లో ప్రస్తుతం ${d.totalCrops} పంటలు, ${d.activeOrders} యాక్టివ్ ఆర్డర్లు (${d.pending} పెండింగ్‌లో ఉన్నాయి), మరియు ₹${Number(d.revenue || 0).toLocaleString("en-IN")} ఆదాయం కనిపిస్తున్నాయి.`;
        }
        return `Your Dashboard currently shows ${d.totalCrops} registered crops, ${d.activeOrders} active orders (${d.pending} awaiting review), and ₹${Number(d.revenue || 0).toLocaleString("en-IN")} delivered revenue.`;
      }
    }

    if (pathname.startsWith("/farmer/crop-scanner")) {
      const scan = this.getScreenData("cropScan");
      if (scan?.disease) {
        if (language === "te") {
          return `మీ స్కాన్ ఫలితం: ${scan.disease} వ్యాధి గుర్తించబడింది. తీవ్రత ${scan.severity}, నమ్మకం ${scan.confidence} శాతం.`;
        }
        return `Your Crop Scanner screen shows a diagnosis of ${scan.disease} with ${scan.confidence}% confidence and ${scan.severity} severity.`;
      }
    }

    if (pathname.startsWith("/farmer/spray-booking")) {
      const b = this.getScreenData("droneBookingHistory") || this.getScreenData("droneBooking");
      if (b?.bookings) {
        if (language === "te") {
          return `డ్రోన్ మరియు స్ప్రే బుకింగ్ పేజీలో మొత్తం ${b.bookings.length} బుకింగ్‌లు ఉన్నాయి: ${b.pendingCount ?? 0} పెండింగ్, ${b.completedCount ?? 0} పూర్తయ్యాయి, ${b.rejectedCount ?? 0} తిరస్కరించబడ్డాయి.`;
        }
        const formLine = b.selectedProviderName
          ? ` Currently selected: ${b.sprayType} for ${b.fieldArea} acres of ${b.crop} with ${b.selectedProviderName}, estimated ₹${Number(b.estimatedCost || 0).toLocaleString("en-IN")}.`
          : "";
        return `You have ${b.bookings.length} total spray bookings (${b.pendingCount ?? 0} requested, ${b.completedCount ?? 0} completed, ${b.rejectedCount ?? 0} rejected).${formLine}`;
      }
    }

    const landmarks = this.getSafeVisibleLandmarks();
    const headingText = landmarks.headings.slice(0, 3).join(", ");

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
