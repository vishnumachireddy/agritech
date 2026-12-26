import { describe, it, expect, beforeEach } from "vitest";
import { contextService } from "@/services/voice/ContextService";
import { actionRegistry } from "@/services/voice/ActionRegistry";
import { intentResolver } from "@/services/voice/IntentResolver";

describe("Live Screen Voice Context & Telugu Support", () => {
  beforeEach(() => {
    contextService.clearScreenData("weather");
    contextService.clearScreenData("dashboard");
    contextService.clearScreenData("droneBooking");
    contextService.clearScreenData("droneBookingHistory");
  });

  it("reads exact live weather data from the active Weather screen in EN and TE", async () => {
    contextService.setScreenData("weather", {
      location: { formatted_location: "Hyderabad, Telangana", name: "Hyderabad, Telangana" },
      current: {
        temperature: 24.3,
        humidity: 68,
        wind_speed: 9.4,
        feels_like: 25.1,
        weather_code: 2,
        condition: "Partly cloudy",
      },
      forecast: [],
    });

    const res = await actionRegistry.fetchWeather({ preferScreen: true });
    expect(res.success).toBe(true);
    expect(res.messageEn).toContain("24.3°C");
    expect(res.messageEn).toContain("Hyderabad, Telangana");
    expect(res.messageEn).not.toContain("approximately 30°C");
    expect(res.messageTe).toContain("24.3°C");
    expect(res.messageTe).toContain("పాక్షికంగా మేఘావృతం");

    const screenSummary = contextService.buildPageExplanation("/farmer/weather", "te");
    expect(screenSummary).toContain("24.3°C");
    expect(screenSummary).toContain("Hyderabad, Telangana");
  });

  it("resolves Telugu weather and booking history queries cleanly", async () => {
    contextService.setScreenData("weather", {
      location: { formatted_location: "Vijayawada, Andhra Pradesh", name: "Vijayawada" },
      current: {
        temperature: 27.8,
        humidity: 61,
        wind_speed: 14.2,
        feels_like: 29.0,
        weather_code: 0,
        condition: "Clear sky",
      },
      forecast: [],
    });

    const weatherIntent = await intentResolver.resolve("వాతావరణం ఎలా ఉంది", {
      currentPath: "/farmer/weather",
      language: "en",
    });
    expect(weatherIntent.type).toBe("query_weather");
    expect(weatherIntent.spokenResponseTe).toContain("27.8°C");
    expect(weatherIntent.spokenResponseTe).toContain("Vijayawada");

    contextService.setScreenData("droneBooking", {
      bookings: [
        { id: "1", status: "COMPLETED" },
        { id: "2", status: "PENDING" },
        { id: "3", status: "REJECTED" },
      ],
      pendingCount: 1,
      completedCount: 1,
      rejectedCount: 1,
    });

    const historyIntent = await intentResolver.resolve("డ్రోన్ బుకింగ్ హిస్టరీ చూపించు", {
      currentPath: "/farmer/spray-booking",
      language: "te",
    });
    expect(historyIntent.type).toBe("navigate");
    expect(historyIntent.targetPath).toBe("/farmer/spray-booking/history");
    expect(historyIntent.spokenResponseTe).toContain("3");
  });
});
