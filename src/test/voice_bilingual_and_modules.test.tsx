import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { contextService } from "@/services/voice/ContextService";
import { actionRegistry } from "@/services/voice/ActionRegistry";
import { intentResolver } from "@/services/voice/IntentResolver";
import { conversationState } from "@/services/voice/ConversationState";
import { speechSynthesisService } from "@/services/voice/SpeechSynthesisService";

describe("Bilingual Telugu + English Voice & Live Screen Sync", () => {
  beforeEach(() => {
    conversationState.reset();
    conversationState.setLanguageLock(null);
    [
      "weather",
      "dashboard",
      "agriMarket",
      "marketplace",
      "droneBooking",
      "droneBookingHistory",
      "cropScan",
      "cropGuidance",
      "agriChrono",
      "govtSchemes",
      "demandSupply",
    ].forEach((k) => contextService.clearScreenData(k));
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("answers Telugu tomato price question directly from live market screen data in Telugu", async () => {
    contextService.setScreenData("agriMarket", {
      allRecords: [
        { id: "c-1", name: "Tomato", price: 55, unit: "kg", quantity: 200, status: "available" },
        { id: "c-2", name: "Onion", price: 32, unit: "kg", quantity: 400, status: "available" },
      ],
      visibleRecords: [
        { id: "c-1", name: "Tomato", price: 55, unit: "kg", quantity: 200, status: "available" },
      ],
    });

    const res = await intentResolver.resolve("ఈరోజు టమాటా ధర ఎంత?", {
      currentPath: "/consumer/market",
      language: "en",
    });

    expect(res.effectiveLanguage).toBe("te");
    expect(res.spokenResponseTe).toContain("₹55");
    expect(/[\u0C00-\u0C7F]/.test(res.spokenResponseTe)).toBe(true);
  });

  it("answers singular Telugu drone booking status question without navigating away", async () => {
    contextService.setScreenData("droneBookingHistory", {
      allRecords: [
        {
          id: "booking-sp-901",
          booking_id: "booking-sp-901",
          crop: "Tomato",
          status: "CONFIRMED",
          provider_name: "AgriFly Alpha",
          field_area: 4,
          estimated_cost: 2200,
          booking_date: "2026-12-30",
        },
      ],
      bookings: [
        {
          id: "booking-sp-901",
          booking_id: "booking-sp-901",
          crop: "Tomato",
          status: "CONFIRMED",
          provider_name: "AgriFly Alpha",
          field_area: 4,
          estimated_cost: 2200,
          booking_date: "2026-12-30",
        },
      ],
    });

    const res = await intentResolver.resolve("నా డ్రోన్ బుకింగ్ స్టేటస్ ఏంటి?", {
      currentPath: "/farmer/spray-booking/history",
      language: "en",
      userId: "farmer-1",
    });

    expect(res.type).not.toBe("navigate");
    expect(res.effectiveLanguage).toBe("te");
    expect(res.spokenResponseTe).toContain("booking-sp-901");
    expect(res.spokenResponseTe).toContain("CONFIRMED");
  });

  it("reads live crop recommendation from CropGuidance screen state", async () => {
    contextService.setScreenData("cropGuidance", {
      activeTab: "recommend",
      result: {
        recommended_crop: "Rice",
        confidence_score: 0.91,
        explanation: "High humidity and rainfall fit Rice.",
      },
    });

    const res = await intentResolver.resolve("What is the current crop recommendation?", {
      currentPath: "/farmer/crop-guidance",
      language: "en",
    });

    expect(res.spokenResponseEn).toContain("Rice");
  });

  it("reads symptoms/treatment/prevention from live cropScan and reports honestly after clear", async () => {
    contextService.setScreenData("cropScan", {
      disease: "Early Blight",
      confidence: 86,
      severity: "Moderate",
      symptoms: ["Dark concentric rings on lower leaves"],
      treatment: "Apply Mancozeb 2g/L spray",
      prevention: "Avoid overhead watering",
      scanStatus: "completed",
    });

    const enRes = await intentResolver.resolve("What disease was detected?", {
      currentPath: "/farmer/crop-scanner",
      language: "en",
    });
    expect(enRes.spokenResponseEn).toContain("Early Blight");
    expect(enRes.spokenResponseEn).toContain("Mancozeb");

    const teRes = await intentResolver.resolve("ఏ వ్యాధి వచ్చింది?", {
      currentPath: "/farmer/crop-scanner",
      language: "en",
    });
    expect(teRes.effectiveLanguage).toBe("te");
    expect(teRes.spokenResponseTe).toContain("Early Blight");

    contextService.clearScreenData("cropScan");
    const cleared = await intentResolver.resolve("What disease was detected?", {
      currentPath: "/farmer/crop-scanner",
      language: "en",
    });
    expect(cleared.spokenResponseEn).not.toContain("Early Blight");
  });

  it("reads live expected yield from Farmer Dashboard state", async () => {
    contextService.setScreenData("dashboard", {
      totalCrops: 2,
      primaryCrop: "Rice",
      expectedYield: 4500,
      activeOrders: 3,
      alerts: 1,
      revenue: 12000,
    });

    const res = await intentResolver.resolve("What is my expected yield?", {
      currentPath: "/farmer/dashboard",
      language: "en",
    });
    expect(res.spokenResponseEn).toContain("4500");
  });

  it("fetches government_schemes and get_public_farmer_profiles (not deprecated broken endpoints)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "s1", title: "PM-KISAN", category: "Financial" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: "f1", full_name: "Ramesh", region: "Guntur" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const schemes = await actionRegistry.fetchGovtSchemes();
    expect(schemes.success).toBe(true);
    expect(schemes.data).toHaveLength(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/government_schemes");
    expect(String(fetchSpy.mock.calls[0][0])).not.toContain("/govt_schemes");

    const farmers = await actionRegistry.fetchFarmersDirectory();
    expect(farmers.success).toBe(true);
    expect(farmers.data).toHaveLength(1);
    expect(String(fetchSpy.mock.calls[1][0])).toContain("/rpc/get_public_farmer_profiles");
  });

  it("prevents stale cross-route agriMarket cache from overriding live marketplace API", async () => {
    contextService.setScreenData("agriMarket", {
      allRecords: [{ id: "stale", name: "Tomato", price: 11, unit: "kg" }],
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([{ id: "live", name: "Tomato", price: 68, unit: "kg" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const livePrice = await actionRegistry.fetchCropPrice("Tomato", {
      currentPath: "/consumer/marketplace",
    });
    expect(livePrice.success).toBe(true);
    expect(livePrice.data[0].price).toBe(68);
  });

  it("uses native te-IN voice FIRST, falls back to free Edge TTS when absent, excludes English Neerja, and reports clear errors without silent failure", async () => {
    const createdUtterances: any[] = [];
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        text: string;
        lang = "";
        voice: any = null;
        rate = 1;
        pitch = 1;
        onend: (() => void) | null = null;
        onerror: ((e: any) => void) | null = null;
        constructor(text: string) {
          this.text = text;
          createdUtterances.push(this);
        }
      }
    );

    const fakeEnglishOnly = [
      { name: "Microsoft David - English (US)", lang: "en-US" },
      { name: "Microsoft Neerja - English (India)", lang: "en-IN" },
    ] as unknown as SpeechSynthesisVoice[];
    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();
    (speechSynthesisService as any).voices = fakeEnglishOnly;
    (speechSynthesisService as any).synth = { getVoices: () => fakeEnglishOnly, speak: speakSpy, cancel: cancelSpy };

    // English-tagged Neerja MUST NEVER be mistaken for a Telugu voice
    expect(speechSynthesisService.hasNativeTeluguVoice()).toBe(false);

    // 1. Both native & server unavailable -> explicit error callback (NO silent failure, NO English fallback)
    const errors: string[] = [];
    speechSynthesisService.setCallbacks({ onError: (msg) => errors.push(msg), onStart: () => {}, onEnd: () => {} });
    speechSynthesisService.setServerTtsAvailable(false);
    expect(speechSynthesisService.hasTeluguVoice()).toBe(false);
    expect(speechSynthesisService.getTeluguVoiceName()).toBeNull();
    const failedOk = speechSynthesisService.speak("ఈరోజు టమాటా ధర ₹55.", "te", undefined, { force: true });
    expect(failedOk).toBe(false);
    expect(speakSpy).not.toHaveBeenCalled();
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0]).toMatch(/te-IN/);

    // 2. Native absent + free Edge TTS available -> automatically calls /api/voice/tts (te-IN)
    speechSynthesisService.setServerTtsAvailable(true);
    expect(speechSynthesisService.hasTeluguVoice()).toBe(true);
    expect(speechSynthesisService.getTeluguVoiceName()).toBe("te-IN-ShrutiNeural");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(1024), { status: 200, headers: { "Content-Type": "audio/mpeg" } })
    );
    const edgeOk = speechSynthesisService.speak("ఈరోజు టమాటా ధర ₹55.", "te", undefined, { force: true });
    expect(edgeOk).toBe(true);
    expect(speakSpy).not.toHaveBeenCalled(); // English voice still never used!
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/voice/tts");

    // 3. Native te-IN voice present -> MUST prefer native Web Speech API FIRST (no server call!)
    const fakeWithTelugu = [
      ...fakeEnglishOnly,
      { name: "Microsoft Shruti Online (Natural) - Telugu (India)", lang: "te-IN" },
    ] as unknown as SpeechSynthesisVoice[];
    (speechSynthesisService as any).voices = fakeWithTelugu;
    (speechSynthesisService as any).synth = { getVoices: () => fakeWithTelugu, speak: speakSpy, cancel: cancelSpy };
    expect(speechSynthesisService.hasNativeTeluguVoice()).toBe(true);
    expect(speechSynthesisService.getTeluguVoiceName()).toContain("Shruti");
    const prevFetchCount = fetchSpy.mock.calls.length;
    const nativeOk = speechSynthesisService.speak("నమస్కారం రైతు మిత్రమా.", "te", undefined, { force: true });
    expect(nativeOk).toBe(true);
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(createdUtterances[0].lang).toBe("te-IN");
    expect(createdUtterances[0].voice.lang).toBe("te-IN");
    expect(speechSynthesisService.getLastEngineUsed()).toBe("native");
    expect(fetchSpy.mock.calls.length).toBe(prevFetchCount);

    // 3b. Native te-IN runtime playback error -> MUST automatically fall back to free Edge TTS (/api/voice/tts)
    createdUtterances[0].onerror?.({ error: "synthesis-failed" });
    expect(fetchSpy.mock.calls.length).toBe(prevFetchCount + 1);
    expect(String(fetchSpy.mock.calls[prevFetchCount][0])).toContain("/voice/tts");
    expect(String(fetchSpy.mock.calls[prevFetchCount][1]?.body)).toContain('"language":"te"');

    // 4. English continues using native browser voice unchanged
    const fetchCountBeforeEn = fetchSpy.mock.calls.length;
    const enOk = speechSynthesisService.speak("Today tomato price is 55 rupees per kg.", "en", undefined, { force: true });
    expect(enOk).toBe(true);
    expect(speakSpy).toHaveBeenCalledTimes(2);
    expect(createdUtterances[1].voice.lang).toBe("en-IN");
    expect(speechSynthesisService.getLastEngineUsed()).toBe("native");
    expect(fetchSpy.mock.calls.length).toBe(fetchCountBeforeEn);
  });

  it("switches Demand & Supply internal tabs via English and Telugu voice commands", async () => {
    const events: string[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent).detail?.tab);
    window.addEventListener("agrosmart_switch_demand_tab", listener);
    try {
      const r1 = await intentResolver.resolve("Market Demand", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r1.type).toBe("ui_action");

      const r2 = await intentResolver.resolve("అధిక డిమాండ్ ప్రాంతాలు", {
        currentPath: "/farmer/demand-supply",
        language: "te",
      });
      expect(r2.effectiveLanguage).toBe("te");

      const r3 = await intentResolver.resolve("next tab", {
        currentPath: "/farmer/demand-supply",
        language: "en",
      });
      expect(r3.type).toBe("ui_action");

      expect(events).toEqual(["market_demand", "regions", "next"]);
    } finally {
      window.removeEventListener("agrosmart_switch_demand_tab", listener);
    }
  });

  it("includes AgriChrono computed expected harvest date in live context snippet", () => {
    contextService.setScreenData("agriChrono", {
      selectedCrop: "Tomato (Hybrid)",
      region: "Southern Plateau",
      sowingDate: "2026-12-01",
      expectedHarvestDate: "11 Mar 2027",
      daysElapsed: 28,
      totalDurationDays: 100,
      currentStage: "Vegetative Growth",
      currentProgress: 28,
      stages: [{ title: "Seed Sowing", durationDays: 5, startDate: "01 Dec 2026" }],
    });

    const snippet = contextService.buildLiveContextSnippet("/agri-chrono");
    expect(snippet).toContain("11 Mar 2027");
    expect(snippet).toContain("Vegetative Growth");
    expect(snippet).toContain("daysElapsed=28");
  });

  it("returns reachable=false on capability probe failure instead of falsely disabling Edge TTS", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("timeout"));
    const caps = await actionRegistry.fetchVoiceCapabilities();
    expect(caps.reachable).toBe(false);
    expect(caps.tts_available).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ llm_available: true, whisper_available: true, tts_available: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const liveCaps = await actionRegistry.fetchVoiceCapabilities();
    expect(liveCaps.reachable).toBe(true);
    expect(liveCaps.tts_available).toBe(true);
  });
});
