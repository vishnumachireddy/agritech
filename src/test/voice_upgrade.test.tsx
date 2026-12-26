import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { contextService } from "@/services/voice/ContextService";
import { actionRegistry } from "@/services/voice/ActionRegistry";
import { intentResolver } from "@/services/voice/IntentResolver";
import { conversationState } from "@/services/voice/ConversationState";
import { screenActionAgent } from "@/services/voice/ScreenActionAgent";
import {
  detectLanguage,
  detectLanguageSwitchCommand,
  parseOrdinal,
  parseDateHint,
  parseTimeSlotHint,
} from "@/services/voice/LanguageService";
import { fetchLiveWeather } from "@/services/weatherService";

const MOCK_15_CROPS = Array.from({ length: 15 }, (_, i) => ({
  id: `crop-${i + 1}`,
  name: `Crop ${i + 1}${i === 11 ? " Turmeric" : i === 2 ? " Rice" : ""}`,
  price: 20 + i * 10,
  unit: "kg",
  quantity: 100 + i * 5,
  status: i === 4 ? "rejected" : "available",
  ...(i === 4 ? { rejection_reason: "Moisture above 14% threshold" } : {}),
}));

const MOCK_PROVIDERS = [
  {
    id: "p1",
    provider_name: "AgriFly Alpha Drone",
    service_type: "Drone",
    service_region: "Guntur",
    rate_per_acre: 550,
    rating: 4.8,
    is_available: true,
  },
  {
    id: "p2",
    provider_name: "Garuda Precision Drone",
    service_type: "Drone",
    service_region: "Vijayawada",
    rate_per_acre: 600,
    rating: 4.9,
    is_available: true,
  },
];

describe("AgroSmart AI Master Voice + Weather + Drone Upgrade", () => {
  beforeEach(() => {
    conversationState.reset();
    conversationState.setLanguageLock(null);
    contextService.clearScreenData("weather");
    contextService.clearScreenData("agriMarket");
    contextService.clearScreenData("marketplace");
    contextService.clearScreenData("droneBooking");
    contextService.clearScreenData("droneBookingHistory");
    contextService.clearScreenData("cropScan");
    contextService.clearScreenData("govtSchemes");
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects English, Telugu Unicode, Tenglish, mixed-language, and uncertain inputs", () => {
    expect(detectLanguage("Show all available drones").mode).toBe("en");
    expect(detectLanguage("ఈరోజు ఏ పంటకు మంచి ధర ఉంది?").mode).toBe("te");
    expect(detectLanguage("Drone booking lo available drones anni cheppu").mode).toBe("mixed");
    expect(detectLanguage("eeroju panta dharalu anni cheppu").mode).toBe("tenglish");
    expect(detectLanguage("xkq").isAmbiguous).toBe(true);

    expect(detectLanguageSwitchCommand("తెలుగులో మాట్లాడు")).toBe("te");
    expect(detectLanguageSwitchCommand("Speak in English")).toBe("en");
    expect(detectLanguageSwitchCommand("telugu lo matladu")).toBe("te");

    expect(parseOrdinal("Second drone book cheyyi")).toBe(1);
    expect(parseOrdinal("rendava drone")).toBe(1);
    expect(parseOrdinal("మొదటిది")).toBe(0);
    expect(parseDateHint("tomorrow morning")).toBeTruthy();
    expect(parseTimeSlotHint("repu podhunna")).toBe("Morning (07:00 AM - 10:00 AM)");
  });

  it("switches language stickily and asks clarification when uncertain", async () => {
    const sw = await intentResolver.resolve("తెలుగులో మాట్లాడు", {
      currentPath: "/farmer/dashboard",
      language: "en",
    });
    expect(sw.type).toBe("control_language");
    expect(sw.effectiveLanguage).toBe("te");
    expect(conversationState.languageLock).toBe("te");

    const back = await intentResolver.resolve("Speak in English", {
      currentPath: "/farmer/dashboard",
      language: "te",
    });
    expect(back.effectiveLanguage).toBe("en");

    const unclear = await intentResolver.resolve("zzz", {
      currentPath: "/farmer/dashboard",
      language: "en",
    });
    expect(unclear.type).toBe("control_clarify_language");
    expect(unclear.spokenResponseEn).toContain("Telugu or English");
  });

  it("returns ALL 15 crops, highest price, and rejected crops with real rejection reason", async () => {
    contextService.setScreenData("agriMarket", {
      allRecords: MOCK_15_CROPS,
      visibleRecords: MOCK_15_CROPS.slice(0, 5),
      pagination: { page: 1, pageSize: 5, total: 15, totalPages: 3 },
    });

    const allRes = await intentResolver.resolve("List all crop prices", {
      currentPath: "/consumer/market",
      language: "en",
    });
    expect(allRes.type).toBe("query_prices");
    expect(allRes.spokenResponseEn).toContain("All 15 crops");
    expect(allRes.spokenResponseEn).toContain("Crop 15");
    expect(allRes.cardData).toHaveLength(15);

    const highRes = await intentResolver.resolve("Which crop has the highest price?", {
      currentPath: "/consumer/market",
      language: "en",
    });
    expect(highRes.spokenResponseEn).toContain("Crop 15");
    expect(highRes.spokenResponseEn).toContain("₹160/kg");

    const rejRes = await intentResolver.resolve("Which crops are rejected?", {
      currentPath: "/consumer/market",
      language: "en",
    });
    expect(rejRes.spokenResponseEn).toContain("Crop 5");
    expect(rejRes.spokenResponseEn).toContain("Moisture above 14% threshold");
  });

  it("lists ALL drones, handles multi-step slot filling, requires confirmation, and verifies booking response", async () => {
    contextService.setScreenData("droneBooking", {
      allProviders: MOCK_PROVIDERS,
      providers: MOCK_PROVIDERS,
      bookings: [
        {
          id: "b-900",
          booking_id: "b-900",
          crop: "Cotton",
          status: "REJECTED",
          rejection_reason: "High crosswind exceeding safe drone limit",
        },
      ],
      rejectedRecords: [
        {
          id: "b-900",
          booking_id: "b-900",
          crop: "Cotton",
          status: "REJECTED",
          rejection_reason: "High crosswind exceeding safe drone limit",
        },
      ],
    });

    // 1. Mixed-language list all drones
    const listRes = await intentResolver.resolve("Drone booking lo available drones anni cheppu", {
      currentPath: "/farmer/spray-booking",
      language: "en",
      userId: "farmer-1",
    });
    expect(listRes.type).toBe("query_drones");
    expect(listRes.spokenResponseEn).toContain("AgriFly Alpha Drone");
    expect(listRes.spokenResponseEn).toContain("Garuda Precision Drone");

    // 2. Rejected requests read verbatim reason
    const rejRes = await intentResolver.resolve("Read all rejected drone requests and reasons", {
      currentPath: "/farmer/spray-booking",
      language: "en",
      userId: "farmer-1",
    });
    expect(rejRes.spokenResponseEn).toContain("High crosswind exceeding safe drone limit");

    // 3. Multi-step booking: incomplete request must ask for missing details (never fabricate defaults!)
    const step1 = await intentResolver.resolve("Second drone book cheyyi", {
      currentPath: "/farmer/spray-booking",
      language: "en",
      userId: "farmer-1",
      userPhone: "9876501234",
      userRegion: "Vijayawada",
    });
    expect(step1.type).toBe("slot_fill_prompt");
    expect(step1.pendingAction).toBeUndefined();
    expect(step1.spokenResponseEn).toContain("Garuda Precision Drone");
    expect(step1.spokenResponseEn).toContain("crop name");

    // 4. Supply remaining details -> produces PendingAction requiring confirmation
    const step2 = await intentResolver.resolve("Tomorrow morning 4 acres Rice", {
      currentPath: "/farmer/spray-booking",
      language: "en",
      userId: "farmer-1",
      userPhone: "9876501234",
      userRegion: "Vijayawada",
    });
    expect(step2.type).toBe("initiate_booking");
    expect(step2.pendingAction).toBeTruthy();
    expect(step2.pendingAction?.payload.provider_id).toBe("p2");
    expect(step2.pendingAction?.payload.field_area).toBe(4);
    expect(step2.pendingAction?.payload.client_request_id).toBeTruthy();

    // 5. Execute after confirmation and verify real response ID & status
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ booking_id: "booking-sp-verified", status: "PENDING", estimated_cost: 2400 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const execRes = await actionRegistry.executeDroneBooking(step2.pendingAction!);
    expect(execRes.success).toBe(true);
    expect(execRes.messageEn).toContain("booking-sp-verified");
    expect(execRes.messageEn).toContain("PENDING");
  });

  it("strictly scopes orders to logged-in user and NEVER leaks other users' orders", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: "ord-other", farmer_id: "someone-else", consumer_id: "other-buyer", crop_name: "Secret", status: "pending", total_price: 5000 },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const res = await actionRegistry.fetchOrdersData("farmer-me");
    expect(res.total).toBe(0);
    expect(res.orders).toHaveLength(0);
  });

  it("reads disease scan result, schemes from screen, and supports go back navigation", async () => {
    contextService.setScreenData("cropScan", {
      disease: "Leaf Blight",
      confidence: 88,
      severity: "Moderate",
      recommendations: ["Apply copper fungicide"],
      scanStatus: "completed",
    });
    const scanRes = await intentResolver.resolve("Read scan result", {
      currentPath: "/farmer/crop-scanner",
      language: "en",
    });
    expect(scanRes.spokenResponseEn).toContain("Leaf Blight");
    expect(scanRes.spokenResponseEn).toContain("88%");

    const backRes = await intentResolver.resolve("go back", {
      currentPath: "/farmer/crop-scanner",
      language: "en",
    });
    expect(backRes.type).toBe("navigate_back");
  });

  it("refuses to silently default weather to Andhra Pradesh when no location is provided", async () => {
    await expect(fetchLiveWeather({})).rejects.toThrow(/Location is required/i);
    const res = await actionRegistry.fetchWeather({ preferScreen: false });
    expect(res.success).toBe(false);
    expect(res.messageEn).not.toContain("Andhra Pradesh");
  });

  it("answers 'how many pending' and 'how many pending errors' from LIVE Drone Booking History (not orders!)", async () => {
    const nineBookings = [
      {
        id: "booking-sp-d95001",
        booking_id: "booking-sp-d95001",
        crop: "Red Chili",
        field_area: 10,
        estimated_cost: 5500,
        provider_name: "AgriFly Precision Drones",
        status: "PENDING",
      },
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `c-${i}`,
        booking_id: `booking-c-${i}`,
        crop: "Rice",
        status: "COMPLETED",
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `r-${i}`,
        booking_id: `booking-r-${i}`,
        crop: "Cotton",
        status: "REJECTED",
        rejection_reason: "Weather delay",
      })),
    ];
    contextService.setScreenData("droneBookingHistory", {
      bookings: nineBookings,
      allRecords: nineBookings,
      visibleRecords: [nineBookings[0]],
      filters: { status: "PENDING" },
    });

    const q1 = await intentResolver.resolve("how many pending", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
      userId: "farmer-1",
    });
    expect(q1.type).toBe("query_bookings");
    expect(q1.spokenResponseEn).toContain("1 pending spray booking");
    expect(q1.spokenResponseEn).toContain("Red Chili");
    expect(q1.spokenResponseEn).toContain("booking-sp-d95001");
    expect(q1.spokenResponseEn).not.toContain("0 pending orders");

    const q2 = await intentResolver.resolve("how many pending errors", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
      userId: "farmer-1",
    });
    expect(q2.spokenResponseEn).toContain("1 pending spray booking");
    expect(q2.spokenResponseEn).toContain("Red Chili");

    const q3 = await intentResolver.resolve("how many completed", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
      userId: "farmer-1",
    });
    expect(q3.spokenResponseEn).toContain("5 completed spray bookings");

    const q4 = await intentResolver.resolve("how many total", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
      userId: "farmer-1",
    });
    expect(q4.spokenResponseEn).toContain("9 total bookings");
  });

  it("reads live DOM controls, clicks filter pills, types/clears search, opens dropdowns, and gates destructive clicks", async () => {
    document.body.innerHTML = `
      <main>
        <input type="text" placeholder="Search crop, booking ID, operator, or location" value="" />
        <button id="btn-all">All</button>
        <button id="btn-pending" class="bg-primary text-primary-foreground">Pending</button>
        <button id="btn-completed">Completed</button>
        <button id="btn-cancel">Cancel request</button>
        <select id="sel-state" aria-label="State">
          <option value="AP">Andhra Pradesh</option>
          <option value="TS">Telangana</option>
        </select>
      </main>
    `;
    let completedClicked = false;
    document.getElementById("btn-completed")!.addEventListener("click", () => {
      completedClicked = true;
    });

    const snap = screenActionAgent.extractInteractiveSnapshot();
    expect(snap.controlCount).toBeGreaterThanOrEqual(6);
    expect(snap.activeFilters).toContain("Pending");

    // Safe filter click resolves immediately
    const filterIntent = await intentResolver.resolve("select Completed", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
    });
    expect(filterIntent.type).toBe("ui_action");
    expect(filterIntent.pendingAction).toBeUndefined();
    const clickRes = await screenActionAgent.executeUIAction(filterIntent.uiActions![0]);
    expect(clickRes.success).toBe(true);
    expect(completedClicked).toBe(true);

    // Search input updates live DOM value
    const searchIntent = await intentResolver.resolve("search Red Chili", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
    });
    const typeRes = await screenActionAgent.executeUIAction(searchIntent.uiActions![0]);
    expect(typeRes.success).toBe(true);
    expect((document.querySelector("input") as HTMLInputElement).value).toBe("Red Chili");

    // Clear search empties input
    const clearRes = await screenActionAgent.executeUIAction({ type: "clear_input", target: "search" });
    expect(clearRes.success).toBe(true);
    expect((document.querySelector("input") as HTMLInputElement).value).toBe("");

    // Open native dropdown lists actual options
    const dropRes = await screenActionAgent.executeUIAction({ type: "open_dropdown", target: "State" });
    expect(dropRes.success).toBe(true);
    expect(dropRes.optionsFound).toEqual(["Andhra Pradesh", "Telangana"]);

    // Destructive button is ALWAYS gated by confirmation
    const cancelIntent = await intentResolver.resolve("click Cancel request", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
    });
    expect(cancelIntent.type).toBe("ui_action");
    expect(cancelIntent.pendingAction?.actionType).toBe("ui_click");
  });
});
