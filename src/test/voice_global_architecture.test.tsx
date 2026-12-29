import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { contextService } from "@/services/voice/ContextService";
import { intentResolver } from "@/services/voice/IntentResolver";
import { classifyIntent } from "@/services/voice/IntentClassifier";
import { conversationState } from "@/services/voice/ConversationState";

const ALL_KEYS = [
  "weather",
  "dashboard",
  "agriMarket",
  "marketplace",
  "droneBooking",
  "droneBookingHistory",
  "providerBookings",
  "cropScan",
  "cropGuidance",
  "agriChrono",
  "govtSchemes",
  "demandSupply",
  "regionalInsights",
  "irrigation",
  "fertilizer",
  "farmerOrders",
  "myOrders",
  "bulkOrders",
  "traceability",
  "profile",
];

describe("AgroSmart Global Voice Assistant Architecture Regression Suite", () => {
  beforeEach(() => {
    conversationState.reset();
    conversationState.setLanguageLock(null);
    ALL_KEYS.forEach((k) => contextService.clearScreenData(k));
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("1. Universal Intent Classification (Navigation vs Data Retrieval)", () => {
    it("distinguishes explicit navigation from data questions mentioning module names", () => {
      const c1 = classifyIntent("Open Weather", "/farmer/dashboard", "farmer");
      expect(c1.intent).toBe("navigation");
      expect(c1.explicitNavRoute?.path).toBe("/farmer/weather");

      const c2 = classifyIntent("What is today's temperature?", "/farmer/weather", "farmer");
      expect(c2.intent).toBe("data_retrieval");
      expect(c2.explicitNavRoute).toBeNull();
      expect(c2.targetDomain).toBe("weather");

      const c3 = classifyIntent("Open Orders", "/farmer/dashboard", "farmer");
      expect(c3.intent).toBe("navigation");
      expect(c3.explicitNavRoute?.path).toBe("/farmer/orders");

      const c4 = classifyIntent("How many pending orders are there?", "/farmer/orders", "farmer");
      expect(c4.intent).toBe("data_analysis");
      expect(c4.isCountQuery).toBe(true);
      expect(c4.explicitNavRoute).toBeNull();

      const c5 = classifyIntent("Show Crop Scanner", "/farmer/dashboard", "farmer");
      expect(c5.intent).toBe("navigation");
      expect(c5.explicitNavRoute?.path).toBe("/farmer/crop-scanner");

      const c6 = classifyIntent("What disease was detected?", "/farmer/crop-scanner", "farmer");
      expect(c6.intent).toBe("data_retrieval");
      expect(c6.explicitNavRoute).toBeNull();

      const c7 = classifyIntent("Open Drone Booking", "/farmer/dashboard", "farmer");
      expect(c7.intent).toBe("navigation");
      expect(c7.explicitNavRoute?.path).toBe("/farmer/spray-booking");

      const c8 = classifyIntent("How many bookings are confirmed?", "/farmer/spray-booking/history", "farmer");
      expect(c8.intent).toBe("data_analysis");
      expect(c8.explicitNavRoute).toBeNull();
    });

    it("never hijacks Demand & Supply data questions as tab switches", () => {
      expect(classifyIntent("How many bulk buyers are there?", "/farmer/demand-supply", "farmer").explicitTabTarget).toBeNull();
      expect(classifyIntent("Tell me the buyer names", "/farmer/demand-supply", "farmer").explicitTabTarget).toBeNull();
      expect(classifyIntent("What is the market demand?", "/farmer/demand-supply", "farmer").explicitTabTarget).toBeNull();
      expect(classifyIntent("Which regions have shortage?", "/farmer/demand-supply", "farmer").explicitTabTarget).toBeNull();
      expect(classifyIntent("బల్క్ కొనుగోలుదారులు ఎంత మంది ఉన్నారు?", "/farmer/demand-supply", "farmer").explicitTabTarget).toBeNull();

      // Explicit tab labels & imperatives still work
      expect(classifyIntent("Market Demand", "/farmer/demand-supply", "farmer").explicitTabTarget).toBe("market_demand");
      expect(classifyIntent("switch to bulk buyers tab", "/farmer/demand-supply", "farmer").explicitTabTarget).toBe("buyers");
      expect(classifyIntent("next tab", "/farmer/demand-supply", "farmer").explicitTabTarget).toBe("next");
    });
  });

  describe("2. Demand & Supply Live Retrieval + Follow-Ups (EN & TE)", () => {
    beforeEach(() => {
      contextService.setScreenData("demandSupply", {
        activeTab: "production",
        productionBatches: [
          { id: "p-1", crop_name: "Tomato", quantity: 800, unit: "kg", price: 42, status: "available" },
          { id: "p-2", crop_name: "Cotton", quantity: 500, unit: "kg", price: 78, status: "growing" },
        ],
        marketDemands: [
          {
            id: "md-1",
            crop_name: "Tomato",
            total_quantity: 2000,
            total_committed: 600,
            region: "Kurnool",
            demand_status: "open",
            bulk_orders: { unit: "kg" },
          },
        ],
        regions: [
          { name: "Kurnool", demand: "HIGH", shortage: true, potential: "+35%", farmerCount: 12 },
          { name: "Guntur", demand: "LOW", shortage: false, potential: "+12%", farmerCount: 25 },
        ],
        buyers: [
          { name: "Suresh Agro Foods", region: "Hyderabad", crop: "Tomato", price: 54, yield: 3000 },
          { name: "Deccan Wholesale", region: "Vijayawada", crop: "Cotton", price: 82, yield: 1500 },
          { name: "Rayalaseema Fresh", region: "Kurnool", crop: "Chilli", price: 110, yield: 900 },
        ],
        allRecords: [],
        visibleRecords: [],
      });
    });

    it("retrieves actual bulk buyers count, names, and prices instead of switching tabs", async () => {
      const r1 = await intentResolver.resolve("How many bulk buyers are there?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r1.type).not.toBe("ui_action");
      expect(r1.spokenResponseEn).toContain("3 buyer/producer records");
      expect(r1.spokenResponseEn).toContain("Suresh Agro Foods");
      expect(r1.spokenResponseEn).toContain("Rayalaseema Fresh");
      expect(r1.spokenResponseEn).toContain("₹110/kg");

      // Follow-up: "Tell me their names"
      const r2 = await intentResolver.resolve("Tell me their names", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r2.spokenResponseEn).toContain("Suresh Agro Foods");
      expect(r2.spokenResponseEn).toContain("Deccan Wholesale");
      expect(r2.spokenResponseEn).toContain("Rayalaseema Fresh");

      // Follow-up: "What is the highest price?"
      const r3 = await intentResolver.resolve("What is the highest price?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r3.spokenResponseEn).toContain("Rayalaseema Fresh");
      expect(r3.spokenResponseEn).toContain("110");

      // Follow-up: "Explain that in Telugu"
      const r4 = await intentResolver.resolve("Explain that in Telugu", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r4.effectiveLanguage).toBe("te");
      expect(r4.spokenResponseTe).toContain("110");
      expect(r4.spokenResponseTe).toMatch(/[\u0C00-\u0C7F]/);
    });

    it("answers market demand and shortage region questions accurately in English and Telugu", async () => {
      const md = await intentResolver.resolve("What is the market demand?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(md.spokenResponseEn).toContain("1 market demand record");
      expect(md.spokenResponseEn).toContain("required 2000 kg");
      expect(md.spokenResponseEn).toContain("remaining 1400");

      const sh = await intentResolver.resolve("Which regions have shortage?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(sh.spokenResponseEn).toContain("1 shortage region");
      expect(sh.spokenResponseEn).toContain("Kurnool");
      expect(sh.spokenResponseEn).not.toContain("Guntur");

      const teBuyers = await intentResolver.resolve("బల్క్ కొనుగోలుదారులు ఎంత మంది ఉన్నారు?", {
        currentPath: "/farmer/demand-supply",
        language: "te",
      });
      expect(teBuyers.effectiveLanguage).toBe("te");
      expect(teBuyers.spokenResponseTe).toContain("3");
      expect(teBuyers.spokenResponseTe).toContain("Suresh Agro Foods");
    });

    it("reflects live data updates immediately instead of reusing stale conversation memory", async () => {
      await intentResolver.resolve("How many bulk buyers are there?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      // Simulate live DB update removing 2 buyers and changing remaining price
      const current = contextService.getScreenData<any>("demandSupply");
      contextService.setScreenData("demandSupply", {
        ...current,
        activeTab: "buyers",
        buyers: [{ name: "New Updated Buyer", region: "Nandyal", crop: "Rice", price: 65, yield: 4000 }],
      });

      const updated = await intentResolver.resolve("How many are there?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(updated.spokenResponseEn).toContain("1");

      const names = await intentResolver.resolve("Tell me their names", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(names.spokenResponseEn).toContain("New Updated Buyer");
      expect(names.spokenResponseEn).not.toContain("Suresh Agro Foods");
    });
  });

  describe("3. Module-by-Module Live Data Coverage (EN & TE)", () => {
    it("Dashboard: reports live stats and unread notifications", async () => {
      contextService.setScreenData("dashboard", {
        totalCrops: 4,
        activeOrders: 3,
        alerts: 2,
        revenue: 42500,
        expectedYield: 6800,
        notifications: [
          { id: "n-1", title: "Heavy Rain Warning", read: false },
          { id: "n-2", title: "Order Accepted", read: true },
        ],
      });

      const n = await intentResolver.resolve("What are my notifications?", {
        currentPath: "/farmer/dashboard",
        language: "en",
      });
      expect(n.spokenResponseEn).toContain("2 notification");
      expect(n.spokenResponseEn).toContain("1 unread");
      expect(n.spokenResponseEn).toContain("Heavy Rain Warning");
    });

    it("Irrigation: reports live soil moisture, recommended water, and weekly schedule", async () => {
      contextService.setScreenData("irrigation", {
        waterAvailability: "Medium",
        soilMoisture: 44,
        recommendedWater: 684,
        waterSavings: 27,
        nextSchedule: "6:00 AM Tomorrow",
        dailySchedule: [
          { day: "Mon", completed: 616, scheduled: 684 },
          { day: "Tue", completed: 580, scheduled: 650 },
        ],
      });

      const r1 = await intentResolver.resolve("What is my soil moisture?", {
        currentPath: "/farmer/irrigation",
        language: "en",
      });
      expect(r1.spokenResponseEn).toContain("44%");
      expect(r1.spokenResponseEn).toContain("684 L");

      const r2 = await intentResolver.resolve("Show irrigation schedule", {
        currentPath: "/farmer/irrigation",
        language: "en",
      });
      expect(r2.spokenResponseEn).toContain("Mon: 616L/684L");
    });

    it("Regional Insights: reads live region, season, top crop, and data source", async () => {
      contextService.setScreenData("regionalInsights", {
        region: "Andhra Pradesh",
        season: "Rabi",
        dataSource: "live",
        topCrop: "Rice",
        bestProfit: "Chilli",
        sowingData: [{ name: "Rice", value: 45 }],
        profitData: [{ name: "Chilli", value: 140 }],
      });

      const r = await intentResolver.resolve("What is the top crop in regional insights?", {
        currentPath: "/farmer/regional-insights",
        language: "en",
      });
      expect(r.spokenResponseEn).toContain("Andhra Pradesh");
      expect(r.spokenResponseEn).toContain("Rice");
      expect(r.spokenResponseEn).toContain("Chilli");
      expect(r.spokenResponseEn).toContain("₹140/kg");
    });

    it("Govt Schemes: distinguishes visible vs total counts and returns eligibility", async () => {
      contextService.setScreenData("govtSchemes", {
        dataSource: "live",
        allRecords: [
          { id: "s1", title: "PM-KISAN", category: "Income", eligibility: "Small & marginal farmers" },
          { id: "s2", title: "PMFBY", category: "Insurance", eligibility: "All notified crop growers" },
        ],
        visibleRecords: [
          { id: "s1", title: "PM-KISAN", category: "Income", eligibility: "Small & marginal farmers" },
        ],
        filters: { category: "Income" },
      });

      const r = await intentResolver.resolve("What is the eligibility for schemes?", {
        currentPath: "/farmer/govt-schemes",
        language: "en",
      });
      expect(r.spokenResponseEn).toContain("1 of 2");
      expect(r.spokenResponseEn).toContain("PM-KISAN");
      expect(r.spokenResponseEn).toContain("Small & marginal farmers");
    });

    it("AgriChrono: reports planting date, progress, stage, and expected harvest in EN and TE", async () => {
      contextService.setScreenData("agriChrono", {
        selectedCrop: "Chilli",
        region: "Guntur",
        sowingDate: "2026-11-15",
        daysElapsed: 44,
        totalDurationDays: 150,
        currentProgress: 29,
        currentStage: "Flowering",
        expectedHarvestDate: "14 Apr 2027",
      });

      const rEn = await intentResolver.resolve("What is my planting date and growth progress?", {
        currentPath: "/agri-chrono",
        language: "en",
      });
      expect(rEn.spokenResponseEn).toContain("2026-11-15");
      expect(rEn.spokenResponseEn).toContain("29%");
      expect(rEn.spokenResponseEn).toContain("Flowering");
      expect(rEn.spokenResponseEn).toContain("14 Apr 2027");

      const rTe = await intentResolver.resolve("నా పంట విత్తిన తేదీ మరియు కోత తేదీ ఏంటి?", {
        currentPath: "/agri-chrono",
        language: "te",
      });
      expect(rTe.effectiveLanguage).toBe("te");
      expect(rTe.spokenResponseTe).toContain("2026-11-15");
      expect(rTe.spokenResponseTe).toContain("14 Apr 2027");
    });

    it("Drone Bookings & Orders: accurately counts confirmed records", async () => {
      contextService.setScreenData("droneBookingHistory", {
        allRecords: [
          { id: "b1", booking_id: "BK-1", crop: "Rice", status: "PENDING", field_area: 2 },
          { id: "b2", booking_id: "BK-2", crop: "Cotton", status: "ACCEPTED", field_area: 3 },
          { id: "b3", booking_id: "BK-3", crop: "Tomato", status: "SCHEDULED", field_area: 1 },
        ],
        visibleRecords: [
          { id: "b1", booking_id: "BK-1", crop: "Rice", status: "PENDING", field_area: 2 },
        ],
      });

      const snap = contextService.getModuleSnapshot("/farmer/spray-booking/history", "en");
      expect(snap.counts.totalRecords).toBe(3);
      expect(snap.counts.visibleRecords).toBe(1);
      expect(snap.counts.countsByStatus.accepted).toBe(1);

      const bRes = await intentResolver.resolve("How many bookings are confirmed?", {
        currentPath: "/farmer/spray-booking/history",
        language: "en",
      });
      expect(bRes.spokenResponseEn).toContain("2 confirmed spray bookings out of 3 total");
      expect(bRes.spokenResponseEn).toContain("BK-2");
      expect(bRes.spokenResponseEn).toContain("BK-3");

      // Orders confirmed count
      contextService.setScreenData("farmerOrders", {
        allRecords: [
          { id: "ord-11112222", crop_name: "Onion", quantity: 50, total_price: 1500, status: "accepted", consumer_name: "Ravi" },
          { id: "ord-33334444", crop_name: "Tomato", quantity: 20, total_price: 1000, status: "pending", consumer_name: "Sita" },
        ],
        visibleRecords: [
          { id: "ord-11112222", crop_name: "Onion", quantity: 50, total_price: 1500, status: "accepted", consumer_name: "Ravi" },
          { id: "ord-33334444", crop_name: "Tomato", quantity: 20, total_price: 1000, status: "pending", consumer_name: "Sita" },
        ],
      });

      const oRes = await intentResolver.resolve("How many orders are confirmed?", {
        currentPath: "/farmer/orders",
        language: "en",
        userId: "farmer-1",
        userRole: "farmer",
      });
      expect(oRes.spokenResponseEn).toContain("1 confirmed order out of 2 total");
      expect(oRes.spokenResponseEn).toContain("Onion");
      expect(oRes.spokenResponseEn).toContain("Ravi");
    });

    it("handles empty records and API failures honestly without inventing data", async () => {
      contextService.setScreenData("govtSchemes", {
        dataSource: "unavailable",
        apiError: "HTTP 503",
        allRecords: [],
        visibleRecords: [],
      });
      const r = await intentResolver.resolve("List government schemes", {
        currentPath: "/farmer/govt-schemes",
        language: "en",
      });
      expect(r.spokenResponseEn).toContain("Could not retrieve government schemes");
      expect(r.spokenResponseEn).toContain("HTTP 503");

      contextService.setScreenData("demandSupply", {
        activeTab: "buyers",
        buyers: [],
        marketDemands: [],
        regions: [],
        productionBatches: [],
        allRecords: [],
        visibleRecords: [],
      });
      const empty = await intentResolver.resolve("How many bulk buyers are there?", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(empty.spokenResponseEn).toContain("0 bulk buyer");
    });
  });
});
