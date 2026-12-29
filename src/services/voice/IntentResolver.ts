// Intent Resolver for AgroSmart AI Voice Assistant
// Handles English, Telugu Unicode, Tenglish (romanized Telugu), and mixed-language commands.
// Features:
// - Sticky language switching & uncertain-language clarification prompt
// - Full multi-step conversational memory & slot filling (drone booking, marketplace order, crop plan)
// - Ordinal & entity reference resolution ("second drone", "rendava", "that crop", "all rejected")
// - ALL-records retrieval (never truncates crops/drones/rejected items to 1)
// - Strict confirmation gate before booking/ordering/cancelling/updating status
// - Grounded Groq fallback via POST /api/voice/assist (never fabricates answers)

import { findRouteByQuery } from "./RouteRegistry";
import { actionRegistry, PendingAction, VoiceCardType } from "./ActionRegistry";
import { contextService } from "./ContextService";
import { conversationState } from "./ConversationState";
import { screenActionAgent, type UIAction } from "./ScreenActionAgent";
import { classifyIntent } from "./IntentClassifier";
import { resolveFollowUp, resolveModuleLiveQuery } from "./ModuleDataResolver";
import {
  detectLanguage,
  detectLanguageSwitchCommand,
  isCancelUtterance,
  isConfirmUtterance,
  isFollowUpReference,
  parseAreaHint,
  parseCropHint,
  parseDateHint,
  parseOrdinal,
  parseQuantityHint,
  parseTimeSlotHint,
} from "./LanguageService";

export type IntentType =
  | "navigate"
  | "navigate_back"
  | "control_stop"
  | "control_repeat"
  | "control_language"
  | "control_clarify_language"
  | "explain_page"
  | "query_weather"
  | "query_prices"
  | "query_drones"
  | "query_bookings"
  | "query_bookings_rejected"
  | "query_orders_active"
  | "query_orders_pending"
  | "query_orders_rejected"
  | "query_order_latest"
  | "query_orders_general"
  | "query_bulk_progress"
  | "query_bulk_remaining"
  | "query_schemes"
  | "query_scan_result"
  | "query_farmers"
  | "query_crop_plan"
  | "slot_fill_prompt"
  | "initiate_booking"
  | "initiate_cancel_booking"
  | "initiate_place_order"
  | "initiate_status_update"
  | "ui_action"
  | "confirm_action"
  | "cancel_action"
  | "general_agricultural_query";

export interface ResolvedIntent {
  type: IntentType;
  spokenResponseEn: string;
  spokenResponseTe: string;
  effectiveLanguage: "en" | "te";
  targetPath?: string;
  pendingAction?: PendingAction | null;
  executedData?: any;
  cardType?: VoiceCardType;
  cardData?: any;
  uiActions?: UIAction[];
  visionUsed?: boolean;
}

export interface ResolveContext {
  currentPath: string;
  language: "en" | "te";
  userRole?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  userRegion?: string;
  pendingAction?: PendingAction | null;
}

export class IntentResolver {
  private buildMissingDronePrompt(missing: string[], lang: "en" | "te", slots: Record<string, any>) {
    const labelMap: Record<string, { en: string; te: string }> = {
      provider: { en: "which drone/spray operator", te: "ఏ డ్రోన్/స్ప్రే ఆపరేటర్" },
      crop: { en: "crop name", te: "పంట పేరు" },
      fieldArea: { en: "field area in acres", te: "ఎన్ని ఎకరాలు" },
      bookingDate: { en: "preferred date (e.g., today, tomorrow, or YYYY-MM-DD)", te: "ఏ తేదీ (ఈరోజు/రేపు)" },
      preferredTime: { en: "time slot (morning, mid-day, or evening)", te: "సమయం (ఉదయం/మధ్యాహ్నం/సాయంత్రం)" },
      fieldLocation: { en: "farm location/village", te: "పొలం స్థలం/గ్రామం" },
      contactNumber: { en: "contact phone number", te: "ఫోన్ నంబర్" },
    };
    const missingEn = missing.map((m) => labelMap[m]?.en || m).join(", ");
    const missingTe = missing.map((m) => labelMap[m]?.te || m).join(", ");
    const captured = slots.provider?.provider_name
      ? `Selected operator: ${slots.provider.provider_name}. `
      : "";
    return {
      en: `${captured}Before submitting your booking, please provide: ${missingEn}.`,
      te: `${slots.provider?.provider_name ? `ఎంచుకున్న ఆపరేటర్: ${slots.provider.provider_name}. ` : ""}బుకింగ్ పూర్తి చేయడానికి దయచేసి ఈ వివరాలు చెప్పండి: ${missingTe}.`,
    };
  }

  private async tryAdvanceDroneBookingFlow(
    text: string,
    slots: Record<string, any>,
    ctx: ResolveContext,
    replyLang: "en" | "te"
  ): Promise<ResolvedIntent> {
    if (isCancelUtterance(text) && !parseCropHint(text) && !parseAreaHint(text)) {
      conversationState.clearFlow();
      return {
        type: "cancel_action",
        effectiveLanguage: replyLang,
        spokenResponseEn: "Drone booking flow cancelled.",
        spokenResponseTe: "డ్రోన్ బుకింగ్ రద్దు చేయబడింది.",
        pendingAction: null,
      };
    }

    // Ensure providers loaded
    let providers = conversationState.lastDroneProviders;
    if (providers.length === 0) {
      const fetched = await actionRegistry.fetchSprayProviders();
      providers = fetched.providers;
      conversationState.lastDroneProviders = providers;
    }

    if (!slots.provider) {
      const ord = parseOrdinal(text);
      if (ord !== null && providers.length > 0) {
        const idx = ord === -1 ? providers.length - 1 : ord;
        if (providers[idx]) {
          slots.provider = providers[idx];
          conversationState.selectedEntity = { type: "drone", item: providers[idx], index: idx };
        }
      } else {
        const lower = text.toLowerCase();
        const byName = providers.find((p) =>
          lower.includes(String(p.provider_name || "").toLowerCase()) ||
          String(p.provider_name || "").toLowerCase().split(" ").some((w: string) => w.length > 3 && lower.includes(w))
        );
        if (byName) slots.provider = byName;
      }
    }

    const crop = parseCropHint(text);
    if (crop) slots.crop = crop;
    const area = parseAreaHint(text);
    if (area) slots.fieldArea = area;
    const date = parseDateHint(text);
    if (date) slots.bookingDate = date;
    const time = parseTimeSlotHint(text);
    if (time) slots.preferredTime = time;

    // Extract phone number if spoken/typed
    const phoneMatch = text.match(/(?:\+91[\s-]?)?[6-9]\d{9}/);
    if (phoneMatch) slots.contactNumber = phoneMatch[0];

    // If user is specifically answering location prompt
    const currentFlow = conversationState.getActiveFlow();
    if (
      currentFlow?.missing[0] === "fieldLocation" &&
      !slots.fieldLocation &&
      !crop &&
      !area &&
      !date &&
      !time &&
      text.trim().length >= 3
    ) {
      slots.fieldLocation = text.trim();
    } else {
      const locMatch = text.match(/\b(?:in|at|near|location)\s+([A-Za-z][A-Za-z\s,]{2,40})$/i);
      if (locMatch?.[1]) slots.fieldLocation = locMatch[1].trim();
    }

    // Use authenticated user's profile values ONLY if genuinely present (never hardcoded fakes)
    if (!slots.contactNumber && ctx.userPhone) slots.contactNumber = ctx.userPhone;
    if (!slots.fieldLocation && ctx.userRegion) slots.fieldLocation = ctx.userRegion;

    // Sync partially filled fields to the visible DroneBooking form when mounted
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("agrosmart_voice_fill_booking", {
          detail: {
            crop: slots.crop,
            field_area: slots.fieldArea,
            booking_date: slots.bookingDate,
            preferred_time: slots.preferredTime,
            field_location: slots.fieldLocation,
            provider_id: slots.provider?.id,
          },
        })
      );
    }

    const missing: string[] = [];
    if (!slots.provider) missing.push("provider");
    if (!slots.crop) missing.push("crop");
    if (!slots.fieldArea) missing.push("fieldArea");
    if (!slots.bookingDate) missing.push("bookingDate");
    if (!slots.preferredTime) missing.push("preferredTime");
    if (!slots.fieldLocation) missing.push("fieldLocation");
    if (!slots.contactNumber) missing.push("contactNumber");

    if (missing.length > 0) {
      if (missing.includes("provider") && providers.length === 0) {
        conversationState.clearFlow();
        return {
          type: "query_drones",
          effectiveLanguage: replyLang,
          spokenResponseEn:
            "I couldn't retrieve any available drone or spray operators from the server right now. Please open Drone Booking and retry.",
          spokenResponseTe:
            "ప్రస్తుతం సర్వర్ నుండి డ్రోన్ లేదా స్ప్రే ఆపరేటర్ల వివరాలు రాలేదు. దయచేసి డ్రోన్ బుకింగ్ పేజీని తెరిచి మళ్లీ ప్రయత్నించండి.",
        };
      }
      conversationState.startOrUpdateFlow("drone_booking", slots, missing);
      const prompt = this.buildMissingDronePrompt(missing, replyLang, slots);
      return {
        type: "slot_fill_prompt",
        effectiveLanguage: replyLang,
        spokenResponseEn: prompt.en,
        spokenResponseTe: prompt.te,
        targetPath: "/farmer/spray-booking",
        cardType: missing.includes("provider") ? "drones_list" : undefined,
        cardData: missing.includes("provider") ? providers : undefined,
      };
    }

    if (!ctx.userId) {
      conversationState.clearFlow();
      return {
        type: "slot_fill_prompt",
        effectiveLanguage: replyLang,
        spokenResponseEn: "Please log in first before submitting a drone booking.",
        spokenResponseTe: "డ్రోన్ బుకింగ్ చేయడానికి ముందు దయచేసి లాగిన్ అవ్వండి.",
        targetPath: "/auth/login",
      };
    }

    conversationState.clearFlow();
    const pending = actionRegistry.prepareDroneBooking({
      provider: slots.provider,
      crop: slots.crop,
      fieldArea: slots.fieldArea,
      bookingDate: slots.bookingDate,
      preferredTime: slots.preferredTime,
      fieldLocation: slots.fieldLocation,
      contactNumber: slots.contactNumber,
      userId: ctx.userId,
      userName: ctx.userName || "Farmer",
      userEmail: ctx.userEmail,
    });

    return {
      type: "initiate_booking",
      effectiveLanguage: replyLang,
      spokenResponseEn: pending.summaryEn,
      spokenResponseTe: pending.summaryTe,
      targetPath: "/farmer/spray-booking",
      pendingAction: pending,
    };
  }

  public async resolve(rawText: string, context: ResolveContext): Promise<ResolvedIntent> {
    const text = rawText.trim();
    const lower = text.toLowerCase();

    // 0. Language Switch Commands (sticky!) — if user says "explain that in Telugu", ALSO re-read the last live answer!
    const switchTarget = detectLanguageSwitchCommand(text);
    if (switchTarget) {
      conversationState.setLanguageLock(switchTarget);
      const asksExplainPrev =
        /\b(explain|repeat|tell|say)\s+(?:that|it|this)\s+in\s+(?:telugu|english)\b/i.test(text) ||
        /తెలుగులో వివరించు|ఇంగ్లీష్‌లో వివరించు/.test(text);
      const prevAnswer =
        switchTarget === "te" ? conversationState.lastReplyTe : conversationState.lastReplyEn;
      if (asksExplainPrev && prevAnswer) {
        conversationState.addTurn("user", text);
        conversationState.addTurn("assistant", prevAnswer);
        return {
          type: "control_language",
          effectiveLanguage: switchTarget,
          spokenResponseEn: conversationState.lastReplyEn || prevAnswer,
          spokenResponseTe: conversationState.lastReplyTe || prevAnswer,
          executedData: { targetLanguage: switchTarget, rephrasedPrevious: true },
        };
      }
      const msg =
        switchTarget === "te"
          ? "సరే, ఇకపై నేను తెలుగులో మాట్లాడతాను. మీకు ఏ విధంగా సహాయం చేయాలి?"
          : "Okay, I will speak in English from now on. How can I help you?";
      conversationState.addTurn("user", text);
      conversationState.addTurn("assistant", msg);
      return {
        type: "control_language",
        effectiveLanguage: switchTarget,
        spokenResponseEn: msg,
        spokenResponseTe: msg,
        executedData: { targetLanguage: switchTarget },
      };
    }

    // Detect input language (EN / TE / Tenglish / Mixed / Uncertain)
    const detected = detectLanguage(text);

    // If previous turn asked which language they prefer
    if (conversationState.pendingLanguageQuestion) {
      if (lower.includes("telugu") || text.includes("తెలుగు")) {
        conversationState.setLanguageLock("te");
        return {
          type: "control_language",
          effectiveLanguage: "te",
          spokenResponseEn: "సరే, తెలుగులో మాట్లాడతాను. మీ ప్రశ్న అడగండి.",
          spokenResponseTe: "సరే, తెలుగులో మాట్లాడతాను. మీ ప్రశ్న అడగండి.",
          executedData: { targetLanguage: "te" },
        };
      }
      if (lower.includes("english") || text.includes("ఇంగ్లీష్")) {
        conversationState.setLanguageLock("en");
        return {
          type: "control_language",
          effectiveLanguage: "en",
          spokenResponseEn: "Okay, I will continue in English. How can I help?",
          spokenResponseTe: "Okay, I will continue in English. How can I help?",
          executedData: { targetLanguage: "en" },
        };
      }
    }

    // Check spoken/typed language vs sticky preference
    const effectiveLang: "en" | "te" =
      detected.mode === "te" || detected.mode === "tenglish" || detected.mode === "mixed"
        ? "te"
        : detected.mode === "en" && !detected.isAmbiguous && !conversationState.languageLock
        ? "en"
        : conversationState.languageLock || context.language;

    if (detected.isAmbiguous && !context.pendingAction && !conversationState.getActiveFlow()) {
      conversationState.pendingLanguageQuestion = true;
      return {
        type: "control_clarify_language",
        effectiveLanguage: effectiveLang,
        spokenResponseEn:
          "Would you like me to speak in Telugu or English? (తెలుగులో మాట్లాడాలా లేక ఇంగ్లీష్‌లోనా?)",
        spokenResponseTe:
          "Would you like me to speak in Telugu or English? (తెలుగులో మాట్లాడాలా లేక ఇంగ్లీష్‌లోనా?)",
      };
    }

    conversationState.addTurn("user", text);
    const result = await this.routeIntent(text, lower, effectiveLang, context);
    if (result.type !== "control_repeat") {
      conversationState.recordLastAnswer(result.spokenResponseEn, result.spokenResponseTe);
    }
    conversationState.addTurn(
      "assistant",
      result.effectiveLanguage === "te" ? result.spokenResponseTe : result.spokenResponseEn
    );
    return result;
  }

  private async routeIntent(
    text: string,
    lower: string,
    lang: "en" | "te",
    context: ResolveContext
  ): Promise<ResolvedIntent> {
    // 1. Pending Consequential Action Confirmation Gate
    if (context.pendingAction) {
      if (isConfirmUtterance(text)) {
        return {
          type: "confirm_action",
          effectiveLanguage: lang,
          spokenResponseEn: "Executing verified action now...",
          spokenResponseTe: "ధృవీకరించిన అభ్యర్థనను అమలు చేస్తున్నాను...",
          pendingAction: context.pendingAction,
        };
      }
      if (isCancelUtterance(text)) {
        conversationState.clearFlow();
        return {
          type: "cancel_action",
          effectiveLanguage: lang,
          spokenResponseEn: "Action cancelled. Nothing was submitted.",
          spokenResponseTe: "అభ్యర్థన రద్దు చేయబడింది. ఏదీ సబ్మిట్ చేయబడలేదు.",
          pendingAction: null,
        };
      }
    }

    // 2. Active multi-step slot-filling flow continuation (e.g. "Tomorrow morning", "3 acres", "Rice")
    const activeFlow = conversationState.getActiveFlow();
    if (activeFlow?.type === "drone_booking") {
      // Allow exiting the flow if the user explicitly asks to open another page/weather/stop
      const wantsStop = /\b(stop|cancel|abort|never mind)\b/.test(lower) || /రద్దు|ఆపు/.test(text);
      const wantsOtherModule =
        /^(open|go to)\s+(weather|dashboard|scanner|orders|market)/i.test(lower);
      if (wantsStop) {
        conversationState.clearFlow();
        return {
          type: "cancel_action",
          effectiveLanguage: lang,
          spokenResponseEn: "Booking draft cancelled.",
          spokenResponseTe: "బుకింగ్ డ్రాఫ్ట్ రద్దు చేయబడింది.",
          pendingAction: null,
        };
      }
      if (!wantsOtherModule) {
        return await this.tryAdvanceDroneBookingFlow(text, { ...activeFlow.slots }, context, lang);
      }
      conversationState.clearFlow();
    }

    if (activeFlow?.type === "place_order") {
      const qty = parseQuantityHint(text);
      if (isCancelUtterance(text) && !qty) {
        conversationState.clearFlow();
        return {
          type: "cancel_action",
          effectiveLanguage: lang,
          spokenResponseEn: "Order cancelled.",
          spokenResponseTe: "ఆర్డర్ రద్దు చేయబడింది.",
          pendingAction: null,
        };
      }
      if (qty && activeFlow.slots.crop && context.userId) {
        conversationState.clearFlow();
        const pending = actionRegistry.preparePlaceOrder({
          crop: activeFlow.slots.crop,
          quantity: qty,
          consumerId: context.userId,
          consumerName: context.userName || "Buyer",
        });
        return {
          type: "initiate_place_order",
          effectiveLanguage: lang,
          spokenResponseEn: pending.summaryEn,
          spokenResponseTe: pending.summaryTe,
          pendingAction: pending,
        };
      }
    }

    // 3. Shared Universal Intent Classification (used globally across ALL modules!)
    const cls = classifyIntent(text, context.currentPath, context.userRole);

    // 3a. Control: Stop Speaking
    if (
      lower.includes("stop speaking") ||
      lower.includes("stop talking") ||
      lower.includes("be quiet") ||
      lower.includes("ఆపు") ||
      lower.includes("మాట్లాడటం ఆపు")
    ) {
      return {
        type: "control_stop",
        effectiveLanguage: lang,
        spokenResponseEn: "Stopped.",
        spokenResponseTe: "నిలిపివేయబడింది.",
      };
    }

    // 4. Control: Repeat
    if (
      lower.includes("repeat") ||
      lower.includes("say that again") ||
      lower.includes("malli cheppu") ||
      lower.includes("మళ్ళీ చెప్పు") ||
      lower.includes("మళ్లీ చెప్పు")
    ) {
      return {
        type: "control_repeat",
        effectiveLanguage: lang,
        spokenResponseEn: "Repeating the last response.",
        spokenResponseTe: "చివరి సమాధానాన్ని మళ్లీ చెబుతున్నాను.",
      };
    }

    // 5. Navigation: Go back
    if (
      /\b(go back|previous page|navigate back|venakki vellu|venakki)\b/.test(lower) ||
      /వెనక్కి వెళ్ళు|మునుపటి పేజీ/.test(text)
    ) {
      return {
        type: "navigate_back",
        effectiveLanguage: lang,
        spokenResponseEn: "Going back to the previous page.",
        spokenResponseTe: "మునుపటి పేజీకి వెళ్తున్నాను.",
      };
    }

    // 5b. Direct Human-Like UI Automation (scroll, search/type, clear, open dropdowns, click buttons/tabs/filters)
    if (
      /\b(scroll down|scroll up|scroll to top|scroll to bottom|scroll top|scroll bottom)\b/.test(lower) ||
      /కిందికి స్క్రోల్|పైకి స్క్రోల్/.test(text)
    ) {
      const dir = lower.includes("top")
        ? "top"
        : lower.includes("bottom")
        ? "bottom"
        : lower.includes("up") || text.includes("పైకి")
        ? "up"
        : "down";
      return {
        type: "ui_action",
        effectiveLanguage: lang,
        spokenResponseEn: `Scrolling ${dir}.`,
        spokenResponseTe: `${dir} స్క్రోల్ చేస్తున్నాను.`,
        uiActions: [{ type: "scroll", value: dir }],
      };
    }

    if (
      /\b(clear search|reset search|clear filter)\b/.test(lower) ||
      /సెర్చ్ క్లియర్/.test(text)
    ) {
      return {
        type: "ui_action",
        effectiveLanguage: lang,
        spokenResponseEn: "Clearing search input.",
        spokenResponseTe: "సెర్చ్ బాక్స్ ఖాళీ చేస్తున్నాను.",
        uiActions: [{ type: "clear_input", target: "search" }],
      };
    }

    // Search / type into input fields
    const typeInMatch = text.match(/^(?:type|enter|fill|write)\s+["']?(.+?)["']?\s+(?:in|into|on)\s+(?:the\s+)?(.+?)$/i);
    if (typeInMatch) {
      const val = typeInMatch[1].trim();
      const field = typeInMatch[2].trim();
      return {
        type: "ui_action",
        effectiveLanguage: lang,
        spokenResponseEn: `Typing "${val}" into ${field}.`,
        spokenResponseTe: `${field} లో "${val}" నమోదు చేస్తున్నాను.`,
        uiActions: [{ type: "type_input", target: field, value: val }],
      };
    }

    const searchMatch = text.match(/^(?:search(?:\s+for)?|find)\s+["']?([^"']+?)["']?$/i);
    if (
      searchMatch &&
      !/\b(farmers?|buyers?|drones?|schemes?)\b/i.test(searchMatch[1])
    ) {
      const q = searchMatch[1].trim();
      return {
        type: "ui_action",
        effectiveLanguage: lang,
        spokenResponseEn: `Searching "${q}" on this page.`,
        spokenResponseTe: `ఈ పేజీలో "${q}" కోసం వెతుకుతున్నాను.`,
        uiActions: [{ type: "type_input", target: "search", value: q, submit: false }],
      };
    }

    // Open dropdowns / option bars
    const openDropMatch = text.match(
      /^(?:open|show)\s+(?:the\s+)?(?:(.+?)\s+)?(?:dropdown|options?|option bar|menu|select)(?:\s+bar)?$/i
    );
    if (openDropMatch || lower.includes("ఆప్షన్లు చూపించు") || lower.includes("డ్రాప్‌డౌన్ తెరువు")) {
      const target = openDropMatch?.[1]?.trim() || "";
      return {
        type: "ui_action",
        effectiveLanguage: lang,
        spokenResponseEn: target ? `Opening ${target} dropdown.` : "Opening dropdown options.",
        spokenResponseTe: target ? `${target} డ్రాప్‌డౌన్ తెరుస్తున్నాను.` : "ఆప్షన్లు తెరుస్తున్నాను.",
        uiActions: [{ type: "open_dropdown", target }],
      };
    }

    // Click / select / press / tap / filter by any visible button, tab, filter chip, or option
    const uiClickMatch = text.match(
      /^(?:click|tap|press|hit|select|choose|filter(?:\s+by)?|switch\s+to(?:\s+tab)?)\s+(?:the\s+|on\s+)?["']?(.+?)["']?(?:\s+(?:button|tab|filter|chip|option|link))?$/i
    );
    const isTeluguClick = /(?:నొక్కు|ఎంచుకో|క్లిక్ చేయి|ఫిల్టర్ చేయి)$/.test(text);
    const isOrdinalDroneSelect = parseOrdinal(text) !== null && /drone|operator|spray/i.test(lower);
    if ((uiClickMatch || isTeluguClick) && !isOrdinalDroneSelect && !/\b(telugu|english)\b/i.test(lower)) {
      const rawTarget = uiClickMatch
        ? uiClickMatch[1].trim()
        : text.replace(/(?:నొక్కు|ఎంచుకో|క్లిక్ చేయి|ఫిల్టర్ చేయి)$/, "").trim();

      if (rawTarget && rawTarget.length <= 45) {
        const hit = screenActionAgent.resolveElement(rawTarget);
        if (hit) {
          if (hit.info.requiresConfirmation) {
            const pending: PendingAction = {
              id: `ui_confirm_${Date.now()}`,
              actionType: "ui_click",
              category: "consequential",
              payload: { target: hit.info.ref, label: hit.info.label },
              summaryEn: `Confirm clicking "${hit.info.label}"?`,
              summaryTe: `"${hit.info.label}" బటన్ నొక్కడానికి ఖరారు చేయమంటారా?`,
              createdAt: Date.now(),
              expiresAt: Date.now() + 60000,
            };
            return {
              type: "ui_action",
              effectiveLanguage: lang,
              spokenResponseEn: pending.summaryEn,
              spokenResponseTe: pending.summaryTe,
              pendingAction: pending,
            };
          }

          return {
            type: "ui_action",
            effectiveLanguage: lang,
            spokenResponseEn: `Selecting "${hit.info.label}".`,
            spokenResponseTe: `"${hit.info.label}" ఎంచుకుంటున్నాను.`,
            uiActions: [
              hit.info.kind === "combobox" || hit.info.kind === "select"
                ? { type: "open_dropdown", target: hit.info.ref, label: hit.info.label }
                : { type: "click", target: hit.info.ref, label: hit.info.label },
            ],
          };
        }
      }
    }

    // 6. Live Screen Reading / Explain current page
    if (
      lower.includes("explain this page") ||
      lower.includes("where am i") ||
      lower.includes("what is this page") ||
      lower.includes("what is displayed") ||
      lower.includes("what should i do next") ||
      lower.includes("explain all these") ||
      lower.includes("explain this table") ||
      lower.includes("on my screen") ||
      lower.includes("on screen") ||
      lower.includes("read this page") ||
      lower.includes("read screen") ||
      lower.includes("what is showing") ||
      lower.includes("current screen") ||
      lower.includes("ee page") ||
      lower.includes("screen lo") ||
      lower.includes("vivarinchu") ||
      lower.includes("ఈ పేజీ") ||
      lower.includes("స్క్రీన్") ||
      lower.includes("ఇక్కడ ఏం") ||
      lower.includes("చదువు")
    ) {
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: contextService.buildPageExplanation(context.currentPath, "en"),
        spokenResponseTe: contextService.buildPageExplanation(context.currentPath, "te"),
      };
    }

    // 7. Disease Detection Live Result Readback (reads actual symptoms, treatment, prevention)
    if (
      lower.includes("scan result") ||
      lower.includes("disease result") ||
      lower.includes("detected disease") ||
      lower.includes("what disease") ||
      lower.includes("read scan") ||
      lower.includes("diagnosis") ||
      (context.currentPath.includes("crop-scanner") && (lower.includes("disease") || lower.includes("treatment") || lower.includes("symptom"))) ||
      lower.includes("స్కాన్ ఫలితం") ||
      lower.includes("వ్యాధి ఫలితం") ||
      lower.includes("ఏ వ్యాధి") ||
      lower.includes("వ్యాధి ఏంటి") ||
      lower.includes("చికిత్స ఏంటి") ||
      lower.includes("లక్షణాలు")
    ) {
      const scan = contextService.getFreshScreenData<any>("cropScan", 30 * 60 * 1000);
      if (!scan?.disease) {
        return {
          type: "query_scan_result",
          effectiveLanguage: lang,
          spokenResponseEn:
            "No crop scan diagnosis is available yet on screen. Open the Crop Scanner and upload or capture a leaf photo to run a scan.",
          spokenResponseTe:
            "ప్రస్తుతం స్క్రీన్‌పై పంట స్కాన్ ఫలితం ఏదీ లేదు. దయచేసి పంట స్కానర్ తెరిచి ఆకు ఫోటో అప్‌లోడ్ చేసి స్కాన్ చేయండి.",
        };
      }
      const symStr = Array.isArray(scan.symptoms) ? scan.symptoms.join("; ") : scan.symptoms || "";
      const treatStr =
        scan.treatment ||
        (Array.isArray(scan.recommendations) ? scan.recommendations.join("; ") : scan.recommendations || "");
      const prevStr = scan.prevention || "";
      return {
        type: "query_scan_result",
        effectiveLanguage: lang,
        spokenResponseEn: `Detected result on screen: ${scan.disease} (${scan.confidence}% confidence, ${scan.severity} severity).${symStr ? ` Symptoms: ${symStr}.` : ""}${treatStr ? ` Treatment: ${treatStr}.` : ""}${prevStr ? ` Prevention: ${prevStr}.` : ""}`,
        spokenResponseTe: `స్క్రీన్‌పై కనిపిస్తున్న స్కాన్ ఫలితం: ${scan.disease} (నమ్మకం ${scan.confidence}%, తీవ్రత ${scan.severity}).${symStr ? ` లక్షణాలు: ${symStr}.` : ""}${treatStr ? ` చికిత్స: ${treatStr}.` : ""}${prevStr ? ` నివారణ: ${prevStr}.` : ""}`,
        cardType: "scan_result",
        cardData: scan,
      };
    }

    // 7b. Expected Yield / Harvest Date Live Readback (Dashboard, Profile, AgriChrono)
    if (
      lower.includes("expected yield") ||
      lower.includes("yield prediction") ||
      lower.includes("my yield") ||
      lower.includes("harvest date") ||
      lower.includes("when to harvest") ||
      lower.includes("దిగుబడి ఎంత") ||
      lower.includes("ఆశించిన దిగుబడి") ||
      lower.includes("కోత తేదీ")
    ) {
      const dash = contextService.getFreshScreenData<any>("dashboard", 10 * 60 * 1000);
      const chrono = contextService.getFreshScreenData<any>("agriChrono", 15 * 60 * 1000);
      const prof = contextService.getFreshScreenData<any>("profile", 15 * 60 * 1000);
      if ((lower.includes("harvest") || lower.includes("కోత")) && chrono?.expectedHarvestDate) {
        return {
          type: "explain_page",
          effectiveLanguage: lang,
          spokenResponseEn: `According to your AgriChrono timeline for ${chrono.selectedCrop} (sown ${chrono.sowingDate}), the expected harvest date is ${chrono.expectedHarvestDate}. Current stage: ${chrono.currentStage} (${chrono.currentProgress}% progress).`,
          spokenResponseTe: `మీ అగ్రి క్రోనో టైమ్‌లైన్ ప్రకారం ${chrono.selectedCrop} (విత్తిన తేదీ ${chrono.sowingDate}) అంచనా కోత తేదీ ${chrono.expectedHarvestDate}. ప్రస్తుత దశ: ${chrono.currentStage} (${chrono.currentProgress}% పూర్తయింది).`,
        };
      }
      const yieldVal = dash?.expectedYield ?? prof?.totalYield;
      if (yieldVal !== undefined && yieldVal !== null && yieldVal !== "") {
        return {
          type: "explain_page",
          effectiveLanguage: lang,
          spokenResponseEn: `Your currently displayed expected yield is ${yieldVal} kg${dash?.primaryCrop ? ` for ${dash.primaryCrop}` : ""}.`,
          spokenResponseTe: `ప్రస్తుతం చూపిస్తున్న మీ ఆశించిన దిగుబడి ${yieldVal} కిలోలు${dash?.primaryCrop ? ` (${dash.primaryCrop})` : ""}.`,
        };
      }
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn:
          "No expected yield prediction is currently displayed on your screen. Please check your Farmer Dashboard or update total yield in your Profile.",
        spokenResponseTe:
          "ప్రస్తుతం మీ స్క్రీన్‌పై ఆశించిన దిగుబడి వివరాలు అందుబాటులో లేవు. దయచేసి మీ డ్యాష్‌బోర్డ్ లేదా ప్రొఫైల్‌ను తనిఖీ చేయండి.",
      };
    }

    // 8. Drone / Spray Providers — List ALL available drones, compare, select by ordinal
    const asksListDrones =
      (lower.includes("drone") || lower.includes("spray") || lower.includes("operator") || lower.includes("డ్రోన్")) &&
      (lower.includes("available") ||
        lower.includes("list") ||
        lower.includes("show") ||
        lower.includes("all") ||
        lower.includes("compare") ||
        lower.includes("anni") ||
        lower.includes("cheppu") ||
        lower.includes("unna") ||
        lower.includes("అన్నీ") ||
        lower.includes("అందుబాటులో") ||
        lower.includes("చూపించు")) &&
      !lower.includes("history") &&
      !lower.includes("హిస్టరీ") &&
      !lower.includes("చరిత్ర") &&
      !lower.includes("rejected") &&
      !lower.includes("తిరస్కరించిన") &&
      !/\bbook\b/.test(lower);

    if (asksListDrones) {
      conversationState.lastSubject = "drones";
      const wantDroneOnly = lower.includes("drone") && !lower.includes("pump");
      const { providers, error } = await actionRegistry.fetchSprayProviders(
        wantDroneOnly ? "Drone" : undefined
      );
      conversationState.lastDroneProviders = providers;
      conversationState.recordDataset("drones", "drone operators", providers, "droneBooking");

      if (error) {
        return {
          type: "query_drones",
          effectiveLanguage: lang,
          spokenResponseEn: `I couldn't retrieve spray providers right now (${error}).`,
          spokenResponseTe: `ప్రస్తుతం డ్రోన్/స్ప్రే ఆపరేటర్ల వివరాలు పొందలేకపోయాను (${error}).`,
        };
      }
      if (providers.length === 0) {
        return {
          type: "query_drones",
          effectiveLanguage: lang,
          spokenResponseEn: "No drone or spray providers are currently available from the backend.",
          spokenResponseTe: "ప్రస్తుతం అందుబాటులో ఉన్న డ్రోన్ లేదా స్ప్రే ఆపరేటర్లు ఎవరూ లేరు.",
        };
      }

      const listEn = providers
        .map(
          (p: any, i: number) =>
            `${i + 1}. ${p.provider_name} (${p.service_type}, ${p.service_region || "region not set"}, ₹${p.rate_per_acre}/acre, rating ${p.rating ?? "—"}, ${p.is_available === false ? "unavailable" : "available"})`
        )
        .join("; ");
      return {
        type: "query_drones",
        effectiveLanguage: lang,
        spokenResponseEn: `Found ${providers.length} available operator${providers.length > 1 ? "s" : ""}: ${listEn}. Say "book the first one" or "second drone book cheyyi" to start booking.`,
        spokenResponseTe: `మొత్తం ${providers.length} ఆపరేటర్లు అందుబాటులో ఉన్నారు: ${listEn}. బుక్ చేయడానికి "మొదటిది బుక్ చేయి" లేదా "second drone book cheyyi" అని చెప్పండి.`,
        cardType: "drones_list",
        cardData: providers,
      };
    }

    // 9. Rejected Drone/Spray Bookings + ACTUAL Rejection Reasons
    if (
      (lower.includes("drone") || lower.includes("booking") || lower.includes("spray") || lower.includes("request") || lower.includes("డ్రోన్") || lower.includes("బుకింగ్")) &&
      (lower.includes("reject") || lower.includes("reason") || lower.includes("cancel") && lower.includes("list") || lower.includes("tiraskarinchina") || lower.includes("తిరస్కరించిన"))
    ) {
      conversationState.lastSubject = "bookings";
      const bData = await actionRegistry.fetchDroneBookingsData(
        context.userId,
        context.userRole,
        context.currentPath
      );
      if (bData.error && bData.total === 0) {
        return {
          type: "query_bookings_rejected",
          effectiveLanguage: lang,
          spokenResponseEn: `Could not retrieve bookings (${bData.error}).`,
          spokenResponseTe: `బుకింగ్‌ల వివరాలు పొందలేకపోయాను (${bData.error}).`,
        };
      }
      if (bData.rejected === 0) {
        return {
          type: "query_bookings_rejected",
          effectiveLanguage: lang,
          spokenResponseEn: `You have 0 rejected or cancelled spray bookings out of ${bData.total} total bookings.`,
          spokenResponseTe: `మొత్తం ${bData.total} బుకింగ్‌లలో తిరస్కరించినవి లేదా రద్దయినవి ఏవీ లేవు.`,
        };
      }
      const details = bData.rejectedList
        .map((r: any, i: number) => {
          const reason =
            r.rejection_reason ||
            r.cancellation_reason ||
            "no rejection reason recorded";
          return `${i + 1}. ${r.booking_id || r.id} (${r.crop}, ${r.status}): ${reason}`;
        })
        .join("; ");
      return {
        type: "query_bookings_rejected",
        effectiveLanguage: lang,
        spokenResponseEn: `You have ${bData.rejected} rejected/cancelled booking${bData.rejected > 1 ? "s" : ""}: ${details}.`,
        spokenResponseTe: `మీకు ${bData.rejected} తిరస్కరించిన/రద్దయిన బుకింగ్‌లు ఉన్నాయి: ${details}.`,
        cardType: "bookings_list",
        cardData: bData.rejectedList,
      };
    }

    // 10. Cancel a pending drone booking by voice
    if (
      (lower.includes("cancel") && (lower.includes("booking") || lower.includes("drone") || lower.includes("spray"))) ||
      lower.includes("బుకింగ్ రద్దు")
    ) {
      const bData = await actionRegistry.fetchDroneBookingsData(
        context.userId,
        context.userRole,
        context.currentPath
      );
      const cancellable = bData.bookings.filter((b) => String(b.status || "").toUpperCase() === "PENDING");
      if (cancellable.length === 0) {
        return {
          type: "query_bookings",
          effectiveLanguage: lang,
          spokenResponseEn: "You have no pending spray bookings that can be cancelled.",
          spokenResponseTe: "రద్దు చేయడానికి పెండింగ్ స్ప్రే బుకింగ్‌లు ఏవీ లేవు.",
        };
      }
      const ord = parseOrdinal(text);
      const target = ord !== null ? cancellable[ord === -1 ? cancellable.length - 1 : ord] : cancellable[0];
      if (!target) {
        return {
          type: "query_bookings",
          effectiveLanguage: lang,
          spokenResponseEn: `Only ${cancellable.length} pending booking(s) available to cancel.`,
          spokenResponseTe: `రద్దు చేయడానికి ${cancellable.length} పెండింగ్ బుకింగ్‌లు మాత్రమే ఉన్నాయి.`,
        };
      }
      const pending = actionRegistry.prepareCancelDroneBooking(target);
      return {
        type: "initiate_cancel_booking",
        effectiveLanguage: lang,
        spokenResponseEn: pending.summaryEn,
        spokenResponseTe: pending.summaryTe,
        pendingAction: pending,
      };
    }

    // 11. Drone / Spray Booking History & Status Query (handles BOTH singular & plural Telugu/English!)
    const isSpecificBookingStatusFilter =
      (/\b(how many|count|which|show|list)\b/i.test(lower) || /(ఎన్ని|ఏవి)/.test(text)) &&
      (/\b(pending|confirmed?|accepted|scheduled|completed?|active|rejected|cancelled|canceled)\b/i.test(lower) ||
        /(పెండింగ్|నిర్ధారించిన|ఆమోదించిన|పూర్తయిన|తిరస్కరించిన)/.test(text));
    if (
      !isSpecificBookingStatusFilter &&
      (lower.includes("booking history") ||
      lower.includes("drone history") ||
      lower.includes("spray history") ||
      lower.includes("how many bookings") ||
      lower.includes("my bookings") ||
      lower.includes("booking status") ||
      lower.includes("my drone booking") ||
      lower.includes("selected drone") ||
      lower.includes("బుకింగ్ చరిత్ర") ||
      lower.includes("బుకింగ్ హిస్టరీ") ||
      lower.includes("డ్రోన్ బుకింగ్స్") ||
      lower.includes("డ్రోన్ బుకింగ్") ||
      lower.includes("స్ప్రే బుకింగ్స్") ||
      lower.includes("స్ప్రే బుకింగ్") ||
      lower.includes("నా బుకింగ్స్") ||
      lower.includes("నా బుకింగ్"))
    ) {
      conversationState.lastSubject = "bookings";
      if (lower.includes("selected drone")) {
        const screen = contextService.getFreshScreenData<any>("droneBooking", 5 * 60 * 1000);
        const sel = screen?.selectedItem || conversationState.selectedEntity?.item;
        if (!sel) {
          return {
            type: "query_drones",
            effectiveLanguage: lang,
            spokenResponseEn: "No drone operator is currently selected.",
            spokenResponseTe: "ప్రస్తుతం ఏ డ్రోన్ ఆపరేటర్ ఎంపిక కాలేదు.",
          };
        }
        return {
          type: "query_drones",
          effectiveLanguage: lang,
          spokenResponseEn: `Selected operator: ${sel.provider_name} (${sel.service_type}, ${sel.service_region || "region not set"}, ₹${sel.rate_per_acre}/acre, rating ${sel.rating ?? "—"}).`,
          spokenResponseTe: `ఎంపిక చేసిన ఆపరేటర్: ${sel.provider_name} (${sel.service_type}, ₹${sel.rate_per_acre} ఎకరాకు).`,
          cardType: "drones_list",
          cardData: [sel],
        };
      }

      const bData = await actionRegistry.fetchDroneBookingsData(
        context.userId,
        context.userRole,
        context.currentPath
      );
      conversationState.lastBookings = bData.bookings;
      const isStatusQuestion =
        lower.includes("status") ||
        lower.includes("స్టేటస్") ||
        lower.includes("స్థితి") ||
        lower.includes("ఏంటి") ||
        lower.includes("enti");
      const shouldNav =
        !isStatusQuestion &&
        (lower.includes("open") || lower.includes("show") || lower.includes("go to") || lower.includes("తెరువు") || lower.includes("చూపించు"));
      const latest = bData.latest;
      const latestEn = latest
        ? ` Latest booking ${latest.booking_id || latest.id} (${latest.crop}, ${latest.field_area} acres, ${latest.booking_date}, ${latest.provider_name || "provider"}, est. ₹${latest.estimated_cost ?? "—"}) has status ${latest.status}.`
        : "";
      const latestTe = latest
        ? ` మీ తాజా బుకింగ్ ${latest.booking_id || latest.id} (${latest.crop}, ${latest.field_area} ఎకరాలు, తేదీ ${latest.booking_date}, ఆపరేటర్ ${latest.provider_name || "పేరు లేదు"}, అంచనా ఖర్చు ₹${latest.estimated_cost ?? "—"}) ప్రస్తుత స్థితి ${latest.status}.`
        : "";
      return {
        type: shouldNav ? "navigate" : "query_bookings",
        effectiveLanguage: lang,
        spokenResponseEn: bData.error
          ? `Could not load bookings (${bData.error}).`
          : bData.total === 0
          ? "You currently have no drone or spray bookings recorded."
          : `You have ${bData.total} spray booking${bData.total !== 1 ? "s" : ""}: ${bData.pending} pending, ${bData.active} active, ${bData.completed} completed, ${bData.rejected} rejected/cancelled.${latestEn}`,
        spokenResponseTe: bData.error
          ? `బుకింగ్ వివరాలు పొందలేకపోయాను (${bData.error}).`
          : bData.total === 0
          ? "ప్రస్తుతం మీ ఖాతాలో ఎటువంటి డ్రోన్ లేదా స్ప్రే బుకింగ్‌లు లేవు."
          : `మీకు మొత్తం ${bData.total} స్ప్రే బుకింగ్‌లు ఉన్నాయి: ${bData.pending} పెండింగ్, ${bData.active} యాక్టివ్, ${bData.completed} పూర్తయ్యాయి, ${bData.rejected} తిరస్కరించబడినవి/రద్దయినవి.${latestTe}`,
        targetPath: shouldNav ? "/farmer/spray-booking/history" : undefined,
        cardType: "bookings_list",
        cardData: bData.bookings,
      };
    }

    // 12. Start Drone / Spray Booking (including ordinal references like "second drone book cheyyi")
    const wantsBookDrone =
      (/\bbook\b/.test(lower) &&
        (lower.includes("drone") ||
          lower.includes("spray") ||
          lower.includes("first") ||
          lower.includes("second") ||
          lower.includes("third") ||
          lower.includes("this one") ||
          lower.includes("rendava") ||
          lower.includes("modati") ||
          parseOrdinal(text) !== null)) ||
      lower.includes("డ్రోన్ బుక్") ||
      lower.includes("స్ప్రే బుక్") ||
      lower.includes("స్ప్రే కావాలి");

    if (wantsBookDrone) {
      conversationState.lastSubject = "drones";
      return await this.tryAdvanceDroneBookingFlow(text, {}, context, lang);
    }

    // 13. Place Marketplace Order via Voice (with confirmation gate)
    if (
      (lower.includes("place order") || lower.includes("order ") || lower.includes("buy ")) &&
      !lower.includes("my order") &&
      !lower.includes("status") &&
      !lower.includes("rejected") &&
      !lower.includes("active") &&
      !lower.includes("pending") &&
      !lower.includes("bulk") &&
      !lower.includes("how many") &&
      !lower.includes("history") &&
      (parseCropHint(text) || parseQuantityHint(text))
    ) {
      const cropHint = parseCropHint(text);
      const qty = parseQuantityHint(text);
      const priceRes = await actionRegistry.fetchCropPrice(cropHint || undefined);
      const matched = Array.isArray(priceRes.data) ? priceRes.data[0] : null;
      if (!matched) {
        return {
          type: "query_prices",
          effectiveLanguage: lang,
          spokenResponseEn: priceRes.messageEn,
          spokenResponseTe: priceRes.messageTe,
        };
      }
      if (!qty) {
        conversationState.startOrUpdateFlow("place_order", { crop: matched }, ["quantity"]);
        return {
          type: "slot_fill_prompt",
          effectiveLanguage: lang,
          spokenResponseEn: `Found ${matched.name} at ₹${matched.price}/${matched.unit || "kg"}. How many ${matched.unit || "kg"} would you like to order?`,
          spokenResponseTe: `${matched.name} ధర ₹${matched.price}/${matched.unit || "kg"}. ఎన్ని ${matched.unit || "kg"} ఆర్డర్ చేయాలి?`,
        };
      }
      if (!context.userId) {
        return {
          type: "slot_fill_prompt",
          effectiveLanguage: lang,
          spokenResponseEn: "Please sign in first to place a marketplace order.",
          spokenResponseTe: "ఆర్డర్ చేయడానికి ముందు దయచేసి లాగిన్ అవ్వండి.",
          targetPath: "/auth/login",
        };
      }
      const pending = actionRegistry.preparePlaceOrder({
        crop: matched,
        quantity: qty,
        consumerId: context.userId,
        consumerName: context.userName || "Buyer",
      });
      return {
        type: "initiate_place_order",
        effectiveLanguage: lang,
        spokenResponseEn: pending.summaryEn,
        spokenResponseTe: pending.summaryTe,
        pendingAction: pending,
      };
    }

    // 14. Explicit Navigation Commands (ONLY when IntentClassifier confirmed pure navigation!)
    if (cls.intent === "navigation" && cls.explicitNavRoute && !cls.isQuestion && !cls.isCountQuery && !cls.isAnalysisQuery) {
      const matchedRoute = cls.explicitNavRoute;
      if (matchedRoute.path !== context.currentPath) {
        return {
          type: "navigate",
          effectiveLanguage: lang,
          spokenResponseEn: `Opening ${matchedRoute.titleEn}.`,
          spokenResponseTe: `${matchedRoute.titleTe} పేజీని తెరుస్తున్నాను.`,
          targetPath: matchedRoute.path,
        };
      }
      // Already on that module: return live screen explanation instead of static text!
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: contextService.buildPageExplanation(context.currentPath, "en"),
        spokenResponseTe: contextService.buildPageExplanation(context.currentPath, "te"),
      };
    }

    // 14b. Explicit Demand & Supply Tab Switching (ONLY on explicit tab imperatives — NEVER hijacks data questions!)
    if (cls.explicitTabTarget && context.currentPath.startsWith("/farmer/demand-supply")) {
      const tabLabels: Record<string, { en: string; te: string }> = {
        market_demand: { en: "Switched to Market Demand tab.", te: "మార్కెట్ డిమాండ్ ట్యాబ్‌కు మార్చాను." },
        regions: { en: "Switched to High Demand Regions tab.", te: "అధిక డిమాండ్ ప్రాంతాల ట్యాబ్‌కు మార్చాను." },
        buyers: { en: "Switched to Bulk Buyers tab.", te: "బల్క్ కొనుగోలుదారుల ట్యాబ్‌కు మార్చాను." },
        production: { en: "Switched to My Production Availability tab.", te: "నా ఉత్పత్తి లభ్యత ట్యాబ్‌కు మార్చాను." },
        next: { en: "Moved to the next section in Demand & Supply.", te: "డిమాండ్ & సరఫరాలోని తదుపరి విభాగానికి మార్చాను." },
        prev: { en: "Moved to the previous section in Demand & Supply.", te: "ముందు విభాగానికి మార్చాను." },
      };
      const lbl = tabLabels[cls.explicitTabTarget];
      if (lbl) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("agrosmart_switch_demand_tab", { detail: { tab: cls.explicitTabTarget } }));
        }
        return {
          type: "ui_action",
          effectiveLanguage: lang,
          spokenResponseEn: lbl.en,
          spokenResponseTe: lbl.te,
        };
      }
    }

    // 14c. Deterministic Follow-Up Resolution ("how many are there?", "their names?", "highest price?", "explain that in Telugu")
    if (cls.isFollowUp) {
      const fu = resolveFollowUp(text, lower, lang, context.currentPath, cls);
      if (fu) return fu;
    }

    // 14d. Universal Live Module Data Retrieval & Calculations (Demand & Supply, Dashboard, Regional Insights,
    // Irrigation, AgriChrono, Crop Guidance, Govt Schemes, Traceability, Demand Trends, Profile, Fertilizer last reply)
    const moduleRes = resolveModuleLiveQuery(text, lower, lang, context.currentPath, cls);
    if (moduleRes) return moduleRes;

    // 15. PAGE-FIRST Status Count Queries (fixes "how many pending/confirmed" returning orders while on Drone Booking History!)
    const isStatusCountQuery =
      /\b(how many|count|total|pending|active|confirmed|completed|accepted|scheduled|in progress|rejected|cancelled|canceled)\b/i.test(lower) ||
      /(ఎన్ని|పెండింగ్|యాక్టివ్|నిర్ధారించిన|పూర్తయిన|తిరస్కరించిన|మొత్తం)/.test(text);
    const explicitlySaysOrders = /\border(s)?\b/i.test(lower) || /ఆర్డర్/.test(text);
    const explicitlySaysBookings =
      /\b(booking|bookings|drone|drones|spray|sprayer|request|requests)\b/i.test(lower) ||
      /(బుకింగ్|డ్రోన్|స్ప్రే)/.test(text);
    const onSprayRoute =
      context.currentPath.includes("spray-booking") || context.currentPath.includes("provider/spray");

    if (isStatusCountQuery && (onSprayRoute || explicitlySaysBookings) && !explicitlySaysOrders && !/\b(crop|crops|price|prices|weather|rain|scheme|schemes)\b/i.test(lower)) {
      const wantListDronesCheck =
        /\b(available|list|compare)\b/i.test(lower) && /\b(drone|drones|operator|operators)\b/i.test(lower) && !/\b(booking|pending|active|completed|rejected|accepted|scheduled)\b/i.test(lower);
      if (!wantListDronesCheck) {
        conversationState.lastSubject = "bookings";
        const bData = await actionRegistry.fetchDroneBookingsData(
        context.userId,
        context.userRole,
        context.currentPath
      );
        const bookings = bData.bookings || [];
        const byStatus = (st: string) =>
          bookings.filter((b: any) => String(b.status || "").toUpperCase() === st);
        const formatItems = (arr: any[]) =>
          arr
            .map((b: any) => {
              const reason = b.rejection_reason || b.cancellation_reason;
              return `${b.crop || "Crop"} (${b.booking_id || b.id}${b.field_area ? `, ${b.field_area} ac` : ""}${b.estimated_cost ? `, ₹${b.estimated_cost}` : ""}${b.provider_name ? `, ${b.provider_name}` : ""}${reason ? `, reason: ${reason}` : ""})`;
            })
            .join("; ");

        if (bData.error && bookings.length === 0) {
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn: `Could not read spray bookings (${bData.error}).`,
            spokenResponseTe: `స్ప్రే బుకింగ్స్ చదవలేకపోయాను (${bData.error}).`,
          };
        }

        if (/\bpending\b/i.test(lower) || text.includes("పెండింగ్")) {
          const pend = byStatus("PENDING");
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn:
              pend.length === 0
                ? `You have 0 pending spray bookings out of ${bookings.length} total bookings on this page.`
                : `You have ${pend.length} pending spray booking${pend.length > 1 ? "s" : ""} out of ${bookings.length} total: ${formatItems(pend)}.`,
            spokenResponseTe:
              pend.length === 0
                ? `మొత్తం ${bookings.length} స్ప్రే బుకింగ్‌లలో పెండింగ్‌లో ఉన్నవి ఏవీ లేవు.`
                : `మొత్తం ${bookings.length} బుకింగ్‌లలో ${pend.length} పెండింగ్‌లో ఉన్నాయి: ${formatItems(pend)}.`,
            cardType: "bookings_list",
            cardData: pend,
          };
        }
        if (/\b(reject|rejected|cancel|cancelled|canceled)\b/i.test(lower) || text.includes("తిరస్కరించిన")) {
          const rej = bData.rejectedList;
          return {
            type: "query_bookings_rejected",
            effectiveLanguage: lang,
            spokenResponseEn:
              rej.length === 0
                ? `You have 0 rejected or cancelled spray bookings out of ${bookings.length} total.`
                : `You have ${rej.length} rejected/cancelled spray booking${rej.length > 1 ? "s" : ""} out of ${bookings.length} total: ${formatItems(rej)}.`,
            spokenResponseTe:
              rej.length === 0
                ? `మొత్తం ${bookings.length} బుకింగ్‌లలో తిరస్కరించినవి ఏవీ లేవు.`
                : `మొత్తం ${bookings.length} బుకింగ్‌లలో ${rej.length} తిరస్కరించినవి/రద్దయినవి: ${formatItems(rej)}.`,
            cardType: "bookings_list",
            cardData: rej,
          };
        }
        if (/\bcompleted?\b/i.test(lower) || text.includes("పూర్తయిన")) {
          const comp = byStatus("COMPLETED");
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn:
              comp.length === 0
                ? `You have 0 completed spray bookings out of ${bookings.length} total.`
                : `You have ${comp.length} completed spray booking${comp.length > 1 ? "s" : ""} out of ${bookings.length} total: ${formatItems(comp)}.`,
            spokenResponseTe: `మొత్తం ${bookings.length} బుకింగ్‌లలో ${comp.length} పూర్తయ్యాయి.`,
            cardType: "bookings_list",
            cardData: comp,
          };
        }
        if (/\bconfirmed?\b/i.test(lower) || text.includes("నిర్ధారించిన")) {
          const conf = bookings.filter((b: any) =>
            ["CONFIRMED", "ACCEPTED", "SCHEDULED"].includes(String(b.status || "").toUpperCase())
          );
          conversationState.recordDataset("bookings", "confirmed bookings", conf, context.currentPath);
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn:
              conf.length === 0
                ? `You have 0 confirmed (accepted/scheduled) spray bookings out of ${bookings.length} total.`
                : `You have ${conf.length} confirmed spray booking${conf.length > 1 ? "s" : ""} out of ${bookings.length} total: ${formatItems(conf)}.`,
            spokenResponseTe:
              conf.length === 0
                ? `మొత్తం ${bookings.length} బుకింగ్‌లలో నిర్ధారించినవి ఏవీ లేవు.`
                : `మొత్తం ${bookings.length} బుకింగ్‌లలో ${conf.length} నిర్ధారించబడ్డాయి: ${formatItems(conf)}.`,
            cardType: "bookings_list",
            cardData: conf,
          };
        }
        if (/\baccepted\b/i.test(lower)) {
          const acc = byStatus("ACCEPTED");
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn: `You have ${acc.length} accepted spray booking${acc.length !== 1 ? "s" : ""} out of ${bookings.length} total${acc.length ? `: ${formatItems(acc)}` : ""}.`,
            spokenResponseTe: `మొత్తం ${bookings.length} బుకింగ్‌లలో ${acc.length} ఆమోదించబడ్డాయి.`,
            cardType: "bookings_list",
            cardData: acc,
          };
        }
        if (/\bscheduled\b/i.test(lower)) {
          const sch = byStatus("SCHEDULED");
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn: `You have ${sch.length} scheduled spray booking${sch.length !== 1 ? "s" : ""} out of ${bookings.length} total${sch.length ? `: ${formatItems(sch)}` : ""}.`,
            spokenResponseTe: `మొత్తం ${bookings.length} బుకింగ్‌లలో ${sch.length} షెడ్యూల్ చేయబడ్డాయి.`,
            cardType: "bookings_list",
            cardData: sch,
          };
        }
        if (/\bactive\b/i.test(lower) || /\bin progress\b/i.test(lower) || /\btotal\b/i.test(lower) || /\bhow many\b/i.test(lower)) {
          return {
            type: "query_bookings",
            effectiveLanguage: lang,
            spokenResponseEn: `On Drone & Spray Booking: ${bookings.length} total bookings — ${bData.pending} pending, ${bData.active} active, ${bData.completed} completed, ${bData.rejected} rejected/cancelled.`,
            spokenResponseTe: `డ్రోన్ & స్ప్రే బుకింగ్ వివరాలు: మొత్తం ${bookings.length} — ${bData.pending} పెండింగ్, ${bData.active} యాక్టివ్, ${bData.completed} పూర్తయ్యాయి, ${bData.rejected} తిరస్కరించబడినవి/రద్దయినవి.`,
            cardType: "bookings_list",
            cardData: bookings,
          };
        }
      }
    }

    // 15b. Rejected Orders (only when explicitly about orders OR on an orders page)
    if (
      (lower.includes("rejected order") ||
        lower.includes("orders are rejected") ||
        lower.includes("orders rejected") ||
        lower.includes("తిరస్కరించిన ఆర్డర్లు") ||
        lower.includes("రిజెక్ట్ అయిన ఆర్డర్లు")) ||
      ((explicitlySaysOrders || context.currentPath.includes("/orders")) && lower.includes("reject"))
    ) {
      conversationState.lastSubject = "orders";
      const data = await actionRegistry.fetchOrdersData(context.userId, {
        role: context.userRole,
        currentPath: context.currentPath,
      });
      const reasons = data.rejectedList
        .map((o) => `${o.crop_name} (#${String(o.id).slice(0, 8)}: ${o.rejection_reason || "no reason recorded"})`)
        .join("; ");
      return {
        type: "query_orders_rejected",
        effectiveLanguage: lang,
        spokenResponseEn: data.error
          ? `Could not retrieve orders (${data.error}).`
          : data.rejected === 0
          ? "You currently have 0 rejected orders."
          : `You have ${data.rejected} rejected order${data.rejected > 1 ? "s" : ""}: ${reasons}.`,
        spokenResponseTe: data.error
          ? `ఆర్డర్లు లోడ్ కాలేదు (${data.error}).`
          : data.rejected === 0
          ? "మీకు ప్రస్తుతం తిరస్కరించిన ఆర్డర్లు ఏవీ లేవు."
          : `మీకు ${data.rejected} తిరస్కరించిన ఆర్డర్లు ఉన్నాయి: ${reasons}.`,
        cardType: "orders_list",
        cardData: data.rejectedList,
      };
    }

    // 16. Active Orders
    if (
      lower.includes("active order") ||
      lower.includes("orders are active") ||
      lower.includes("క్రియాశీల ఆర్డర్లు") ||
      lower.includes("యాక్టివ్ ఆర్డర్లు")
    ) {
      conversationState.lastSubject = "orders";
      const data = await actionRegistry.fetchOrdersData(context.userId, {
        role: context.userRole,
        currentPath: context.currentPath,
      });
      const activeOrders = data.orders.filter((o) =>
        ["pending", "accepted", "packed", "out_for_delivery"].includes(String(o.status || "").toLowerCase())
      );
      return {
        type: "query_orders_active",
        effectiveLanguage: lang,
        spokenResponseEn: data.error
          ? `Could not retrieve orders (${data.error}).`
          : data.active === 0
          ? "You have no active orders in progress right now."
          : `You have ${data.active} active order${data.active > 1 ? "s" : ""}: ${data.pending} pending, ${data.accepted} accepted, ${data.packed} packed, ${data.outForDelivery} out for delivery.`,
        spokenResponseTe: data.error
          ? `ఆర్డర్లు లోడ్ కాలేదు (${data.error}).`
          : data.active === 0
          ? "మీకు ప్రస్తుతం యాక్టివ్ ఆర్డర్లు ఏవీ లేవు."
          : `మీకు ${data.active} యాక్టివ్ ఆర్డర్లు ఉన్నాయి: ${data.pending} పెండింగ్, ${data.accepted} ఆమోదించబడినవి, ${data.packed} ప్యాక్ చేయబడినవి, ${data.outForDelivery} డెలివరీలో ఉన్నాయి.`,
        cardType: "orders_list",
        cardData: activeOrders,
      };
    }

    // 17. Pending Orders (ONLY when explicitly asking about orders OR currently on an orders page)
    if (
      lower.includes("pending order") ||
      ((explicitlySaysOrders || context.currentPath.includes("/orders")) && lower.includes("pending")) ||
      lower.includes("పెండింగ్ ఆర్డర్లు")
    ) {
      conversationState.lastSubject = "orders";
      const data = await actionRegistry.fetchOrdersData(context.userId, {
        role: context.userRole,
        currentPath: context.currentPath,
      });
      const pendingOrders = data.orders.filter((o) => String(o.status || "").toLowerCase() === "pending");
      return {
        type: "query_orders_pending",
        effectiveLanguage: lang,
        spokenResponseEn: data.error
          ? `Could not retrieve orders (${data.error}).`
          : data.pending === 0
          ? "You have 0 pending orders."
          : `You have ${data.pending} pending order${data.pending > 1 ? "s" : ""}, totaling ₹${pendingOrders.reduce((s, o) => s + Number(o.total_price || 0), 0).toLocaleString("en-IN")}.`,
        spokenResponseTe: data.error
          ? `ఆర్డర్లు లోడ్ కాలేదు (${data.error}).`
          : data.pending === 0
          ? "మీకు పెండింగ్ ఆర్డర్లు ఏవీ లేవు."
          : `మీకు ${data.pending} పెండింగ్ ఆర్డర్లు ఉన్నాయి.`,
        cardType: "orders_list",
        cardData: pendingOrders,
      };
    }

    // 18. Latest Order / Logistics Tracking
    if (
      lower.includes("latest order") ||
      lower.includes("recent order") ||
      lower.includes("track") ||
      lower.includes("delivery status") ||
      lower.includes("logistics") ||
      lower.includes("తాజా ఆర్డర్") ||
      lower.includes("డెలివరీ స్థితి")
    ) {
      conversationState.lastSubject = "logistics";
      const data = await actionRegistry.fetchOrdersData(context.userId, {
        role: context.userRole,
        currentPath: context.currentPath,
      });
      if (data.error) {
        return {
          type: "query_order_latest",
          effectiveLanguage: lang,
          spokenResponseEn: `Could not retrieve tracking info (${data.error}).`,
          spokenResponseTe: `ట్రాకింగ్ వివరాలు పొందలేకపోయాను (${data.error}).`,
        };
      }
      if (!data.latest) {
        return {
          type: "query_order_latest",
          effectiveLanguage: lang,
          spokenResponseEn: "You have no orders to track yet.",
          spokenResponseTe: "ట్రాక్ చేయడానికి ఆర్డర్లు ఏవీ లేవు.",
        };
      }
      const o = data.latest;
        const telMsg = `మీ తాజా ఆర్డర్ #${String(o.id).slice(0, 8)} (${o.crop_name}, ${o.quantity} ${o.unit || "kg"}, ₹${o.total_price}) ప్రస్తుత స్థితి '${String(o.status).replace(/_/g, " ")}'${o.delivery_address ? `, గమ్యం: ${o.delivery_address}` : ""}.`;
        return {
          type: "query_order_latest",
          effectiveLanguage: lang,
          spokenResponseEn: `Latest order #${String(o.id).slice(0, 8)} for ${o.crop_name} (${o.quantity} ${o.unit || "kg"}, ₹${o.total_price}) is currently '${String(o.status).replace(/_/g, " ")}'${o.delivery_address ? `, destination: ${o.delivery_address}` : ""}.`,
          spokenResponseTe: telMsg,
          cardType: "logistics",
          cardData: o,
        };
    }

    // 19. Bulk Order Progress / Remaining Quantity
    if (
      lower.includes("bulk order") ||
      lower.includes("quantity remains") ||
      lower.includes("remaining quantity") ||
      lower.includes("బల్క్ ఆర్డర్") ||
      lower.includes("మిగిలిన పరిమాణం")
    ) {
      conversationState.lastSubject = "bulk_orders";
      const cropHint = parseCropHint(text) || undefined;
      const bulkData = await actionRegistry.fetchBulkOrdersData(cropHint);
      const t = bulkData.targetOrder;
      if (!t) {
        return {
          type: "query_bulk_progress",
          effectiveLanguage: lang,
          spokenResponseEn: bulkData.error
            ? `Could not retrieve bulk orders (${bulkData.error}).`
            : "There are no active bulk orders found.",
          spokenResponseTe: bulkData.error
            ? `బల్క్ ఆర్డర్లు పొందలేకపోయాను (${bulkData.error}).`
            : "ప్రస్తుతం బల్క్ ఆర్డర్లు ఏవీ లేవు.",
        };
      }
      return {
        type: lower.includes("remain") ? "query_bulk_remaining" : "query_bulk_progress",
        effectiveLanguage: lang,
        spokenResponseEn: `${t.crop_name} bulk order is ${t.progress_percentage}% complete: ${t.fulfilled_quantity} ${t.unit || "kg"} fulfilled out of ${t.quantity_required} ${t.unit || "kg"}, ${t.remaining_quantity} ${t.unit || "kg"} remaining.`,
        spokenResponseTe: `${t.crop_name} బల్క్ ఆర్డర్ ${t.progress_percentage}% పూర్తయింది: ${t.quantity_required} లో ${t.fulfilled_quantity} సరఫరా అయింది, ఇంకా ${t.remaining_quantity} మిగిలి ఉంది.`,
        cardType: "bulk_progress",
        cardData: t,
      };
    }

    // 20. Order Status Update (Consequential Confirmation Gate)
    if (
      ((lower.includes("accept") || lower.includes("pack") || lower.includes("deliver")) && lower.includes("order")) ||
      lower.includes("ఆర్డర్ ఆమోదించు") ||
      lower.includes("ఆర్డర్ ప్యాక్ చేయి")
    ) {
      let desiredStatus = "accepted";
      if (lower.includes("pack")) desiredStatus = "packed";
      if (lower.includes("deliver")) desiredStatus = "delivered";

      const pending = await actionRegistry.prepareOrderStatusUpdate({
        newStatus: desiredStatus,
        userId: context.userId,
      });
      if (pending) {
        return {
          type: "initiate_status_update",
          effectiveLanguage: lang,
          spokenResponseEn: pending.summaryEn,
          spokenResponseTe: pending.summaryTe,
          pendingAction: pending,
        };
      }
    }

    // 21. Live Weather Query
    if (
      (lower.includes("weather") ||
        lower.includes("rain") ||
        lower.includes("temperature") ||
        lower.includes("temp") ||
        lower.includes("humidity") ||
        lower.includes("wind") ||
        lower.includes("forecast") ||
        lower.includes("vatavaranam") ||
        lower.includes("varsham") ||
        lower.includes("వాతావరణ") ||
        lower.includes("వెదర్") ||
        lower.includes("ఉష్ణోగ్రత") ||
        lower.includes("వర్షం") ||
        lower.includes("గాలి") ||
        lower.includes("తేమ")) &&
      !lower.includes("page")
    ) {
      conversationState.lastSubject = "weather";
      const inCityMatch = text.match(/\b(?:in|at|for)\s+([A-Za-z][A-Za-z\s]{1,30}?)(?:\?|$|\.|today|now|weather)/i);
      const regionHint = inCityMatch?.[1]?.trim();
      const res = await actionRegistry.fetchWeather(
        regionHint ? { region: regionHint, preferScreen: false } : { preferScreen: true }
      );
      return {
        type: "query_weather",
        effectiveLanguage: lang,
        spokenResponseEn: res.messageEn,
        spokenResponseTe: res.messageTe,
        cardType: res.cardType,
        cardData: res.cardData,
      };
    }

    // 22. Crop Prices / ALL Crops / Rejected Crops / Highest / MSP
    if (
      (lower.includes("price") ||
        lower.includes("prices") ||
        lower.includes("rate") ||
        lower.includes("msp") ||
        lower.includes("crop name") ||
        lower.includes("crops are available") ||
        lower.includes("rejected crop") ||
        lower.includes("which crop") ||
        lower.includes("all crops") ||
        lower.includes("dhara") ||
        lower.includes("dharalu") ||
        lower.includes("panta") ||
        lower.includes("ధర") ||
        lower.includes("రేటు") ||
        lower.includes("పంటలు")) &&
      !lower.includes("recommend") &&
      !lower.includes("plan") &&
      !lower.includes("guidance")
    ) {
      conversationState.lastSubject = "crops";
      const askAll =
        lower.includes("all") || lower.includes("every") || lower.includes("anni") || lower.includes("అన్ని") || lower.includes("crop names") || lower.includes("available");
      const askHighest =
        lower.includes("highest") || lower.includes("best price") || lower.includes("manchi dhara") || lower.includes("మంచి ధర") || lower.includes("అత్యధిక");
      const askRejected = lower.includes("reject") || lower.includes("తిరస్కరించిన");
      const askMsp = lower.includes("msp") || lower.includes("ఎంఎస్‌పి");
      const cropHint = askAll ? undefined : parseCropHint(text) || undefined;

      const res = await actionRegistry.fetchCropPrice(cropHint, {
        askAll,
        askHighest,
        askRejected,
        askMsp,
        currentPath: context.currentPath,
      });
      if (Array.isArray(res.data)) {
        conversationState.lastCrops = res.data;
        conversationState.recordDataset("crops", "crops", res.data, context.currentPath);
      }
      return {
        type: "query_prices",
        effectiveLanguage: lang,
        spokenResponseEn: res.messageEn,
        spokenResponseTe: res.messageTe,
        cardType: res.cardType,
        cardData: res.cardData,
      };
    }

    // 23. Farmers Directory Query
    if (
      (lower.includes("farmers") || lower.includes("buyers") || lower.includes("rythulu") || lower.includes("రైతులు")) &&
      (lower.includes("find") || lower.includes("list") || lower.includes("show") || lower.includes("all"))
    ) {
      conversationState.lastSubject = "farmers";
      const res = await actionRegistry.fetchFarmersDirectory();
      return {
        type: "query_farmers",
        effectiveLanguage: lang,
        spokenResponseEn: res.messageEn,
        spokenResponseTe: res.messageTe,
        cardType: res.cardType,
        cardData: res.cardData,
      };
    }

    // 24. Crop Planning / Recommendations (checks live screen first!)
    if (
      lower.includes("crop recommendation") ||
      lower.includes("current crop recommendation") ||
      lower.includes("recommend crop") ||
      lower.includes("crop plan") ||
      lower.includes("which crop to grow") ||
      lower.includes("పంట సిఫార్సు") ||
      lower.includes("ఏ పంట వేయాలి")
    ) {
      conversationState.lastSubject = "crop_plan";
      const res = await actionRegistry.fetchCropGuidanceRecommendation({
        region: context.userRegion,
        preferScreen: true,
      });
      return {
        type: "query_crop_plan",
        effectiveLanguage: lang,
        spokenResponseEn: res.messageEn,
        spokenResponseTe: res.messageTe,
        cardType: res.cardType,
        cardData: res.cardData,
      };
    }

    // 25. General / Confirmed / Completed Orders Summary (always records dataset for follow-ups!)
    if (lower.includes("order") || lower.includes("ఆర్డర్")) {
      conversationState.lastSubject = "orders";
      const data = await actionRegistry.fetchOrdersData(context.userId, {
        role: context.userRole,
        currentPath: context.currentPath,
      });
      conversationState.lastOrders = data.orders;
      conversationState.recordDataset("orders", "orders", data.orders, context.currentPath);
      if (data.error) {
        return {
          type: "query_orders_general",
          effectiveLanguage: lang,
          spokenResponseEn: `Could not retrieve orders (${data.error}).`,
          spokenResponseTe: `ఆర్డర్లు పొందలేకపోయాను (${data.error}).`,
        };
      }
      if (/\b(confirmed?|accepted)\b/i.test(lower) || /నిర్ధారించిన|ఆమోదించిన/.test(text)) {
        const matched = data.orders.filter((o) => ["accepted", "confirmed"].includes(String(o.status || "").toLowerCase()));
        const detail = matched.slice(0, 10).map((o) => `${o.crop_name} (#${String(o.id).slice(0, 8)}, ${o.quantity} kg, ₹${o.total_price}${o.consumer_name ? `, buyer ${o.consumer_name}` : ""})`).join("; ");
        return {
          type: "query_orders_general",
          effectiveLanguage: lang,
          spokenResponseEn: matched.length === 0 ? `You have 0 confirmed orders out of ${data.total} total.` : `You have ${matched.length} confirmed order${matched.length > 1 ? "s" : ""} out of ${data.total} total: ${detail}.`,
          spokenResponseTe: matched.length === 0 ? `మొత్తం ${data.total} ఆర్డర్లలో నిర్ధారించినవి ఏవీ లేవు.` : `మొత్తం ${data.total} ఆర్డర్లలో ${matched.length} నిర్ధారించబడ్డాయి: ${detail}.`,
          cardType: "orders_list",
          cardData: matched,
        };
      }
      if (/\b(completed?|delivered)\b/i.test(lower) || /పూర్తయిన|డెలివరీ అయిన/.test(text)) {
        const matched = data.orders.filter((o) => ["delivered", "completed"].includes(String(o.status || "").toLowerCase()));
        return {
          type: "query_orders_general",
          effectiveLanguage: lang,
          spokenResponseEn: `You have ${matched.length} completed/delivered order${matched.length !== 1 ? "s" : ""} out of ${data.total} total.`,
          spokenResponseTe: `మొత్తం ${data.total} ఆర్డర్లలో ${matched.length} పూర్తయ్యాయి/డెలివరీ అయ్యాయి.`,
          cardType: "orders_list",
          cardData: matched,
        };
      }
      return {
        type: "query_orders_general",
        effectiveLanguage: lang,
        spokenResponseEn: `You have ${data.total} total orders: ${data.active} active, ${data.pending} pending, ${data.accepted} confirmed, ${data.delivered} delivered, ${data.rejected} rejected.`,
        spokenResponseTe: `మీకు మొత్తం ${data.total} ఆర్డర్లు ఉన్నాయి: ${data.active} యాక్టివ్, ${data.pending} పెండింగ్, ${data.accepted} నిర్ధారించినవి, ${data.delivered} డెలివరీ అయినవి, ${data.rejected} తిరస్కరించినవి.`,
        cardType: "orders_list",
        cardData: data.orders,
      };
    }

    // 26. Government Schemes (live screen / backend DB only)
    if (
      lower.includes("scheme") ||
      lower.includes("subsid") ||
      lower.includes("pm kisan") ||
      lower.includes("పథకం") ||
      lower.includes("పథకాలు")
    ) {
      conversationState.lastSubject = "schemes";
      const res = await actionRegistry.fetchGovtSchemes();
      return {
        type: "query_schemes",
        effectiveLanguage: lang,
        spokenResponseEn: res.messageEn,
        spokenResponseTe: res.messageTe,
        cardType: res.cardType,
        cardData: res.cardData,
      };
    }

    // 27. Final Grounded Agentic Groq AI Reasoning + UI Action Planner (POST /api/voice/assist)
    // (Navigation & Demand & Supply tab switching are already handled strictly in Step 14/14b via IntentClassifier,
    // so mentioning a module name in a data question can NEVER return "You are already on X" or "Switched to tab".)
    const aiRes = await actionRegistry.askGroundedAssistant({
      question: text,
      language: lang,
      currentPath: context.currentPath,
      conversationHistory: conversationState.recentTurns,
    });
    return {
      type: "general_agricultural_query",
      effectiveLanguage: lang,
      spokenResponseEn: aiRes.messageEn,
      spokenResponseTe: aiRes.messageTe,
      uiActions: aiRes.uiActions,
      visionUsed: aiRes.visionUsed,
    };
  }
}

export const intentResolver = new IntentResolver();
