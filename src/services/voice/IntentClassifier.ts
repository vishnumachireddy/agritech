// Shared Universal Intent Classifier for AgroSmart AI Voice Assistant
// Centralizes classification across ALL 10 intent categories in English, Telugu Unicode, and Tenglish:
//   1. navigation
//   2. data_retrieval
//   3. data_analysis
//   4. record_search_filter
//   5. create_operation
//   6. update_operation
//   7. delete_operation
//   8. booking_transaction
//   9. follow_up
//  10. general_question
//
// CORE INVARIANTS:
// - Mentioning a module name MUST NOT automatically trigger navigation.
// - If the user is already inside a module, questions about that module trigger data_retrieval/data_analysis.
// - Tab switching inside Demand & Supply (or any module) ONLY triggers on explicit tab-switch imperatives,
//   never on data questions like "How many bulk buyers are there?" or "Which regions have shortage?".

import { findRouteByQuery, type RouteEntry } from "./RouteRegistry";
import { contextService } from "./ContextService";

export type HighLevelIntent =
  | "navigation"
  | "data_retrieval"
  | "data_analysis"
  | "record_search_filter"
  | "create_operation"
  | "update_operation"
  | "delete_operation"
  | "booking_transaction"
  | "follow_up"
  | "general_question";

export type ModuleDomain =
  | "dashboard"
  | "weather"
  | "crop_scanner"
  | "crop_guidance"
  | "irrigation"
  | "fertilizer"
  | "drone_spray"
  | "demand_supply"
  | "regional_insights"
  | "govt_schemes"
  | "orders"
  | "agri_chrono"
  | "bulk_orders"
  | "demand_trends"
  | "farmers_directory"
  | "market"
  | "traceability"
  | "profile"
  | null;

export interface IntentClassification {
  intent: HighLevelIntent;
  targetDomain: ModuleDomain;
  activeModuleKey: string | null;
  explicitNavRoute: RouteEntry | null;
  explicitTabTarget: "production" | "market_demand" | "regions" | "buyers" | "next" | "prev" | null;
  isQuestion: boolean;
  isAnalysisQuery: boolean;
  isCountQuery: boolean;
  isListQuery: boolean;
  isFollowUp: boolean;
  isLanguageRephrase: "en" | "te" | null;
}

const QUESTION_EN_RE =
  /\b(what|whats|which|how|why|when|where|who|whose|is|are|was|were|do|does|did|can|could|status|count|total|number|many|much|price|prices|rate|rates|cost|costing|yield|disease|symptom|symptoms|treatment|prevention|confidence|severity|detail|details|reason|reasons|name|names|list|tell|give|explain|read|check|compare|highest|lowest|best|worst|max|min|average|avg|sum|remaining|fulfilled|progress|eligibility|eligible|benefit|benefits|moisture|rainfall|rain|humidity|wind|temp|temperature|forecast|planting|planted|sowing|sown|harvest|stage|schedule|schedules|shortage|shortages|available|availability|confirmed|pending|active|completed|accepted|rejected|cancelled|canceled|delivered|packed|buyer|buyers|seller|sellers|farmer|farmers|operator|operators|provider|providers|destination|address|notification|notifications|alert|alerts|activity|summary|stats|revenue|profit|npk|ph|soil|records?|entries|batches?)\b/i;

const QUESTION_TE_RE =
  /(ఏంటి|ఏమిటి|ఎంత|ఎన్ని|ఎలా|ఎక్కడ|ఎప్పుడు|ఎవరు|ఎందుకు|చెప్పు|చెప్పండి|చూపు|చూపండి|తెలుపు|వివరాలు|వివరించు|చదువు|స్థితి|స్టేటస్|ధర|ధరలు|రేటు|ఖర్చు|దిగుబడి|వ్యాధి|లక్షణాలు|చికిత్స|నివారణ|నమ్మకం|తీవ్రత|కారణం|కారణాలు|పేరు|పేర్లు|జాబితా|మొత్తం|లెక్క|ఎక్కువ|తక్కువ|అత్యధిక|అత్యల్ప|మంచి|మిగిలిన|పూర్తయిన|పెండింగ్|యాక్టివ్|తిరస్కరించిన|రద్దయిన|ఆమోదించిన|నిర్ధారించిన|డెలివరీ|అందుబాటులో|కొరత|నీటి|తేమ|వర్షం|ఉష్ణోగ్రత|గాలి|వాతావరణం|విత్తిన|నాటిన|కోత|దశ|షెడ్యూల్|అర్హత|ప్రయోజనాలు|పథకం|పథకాలు|లాభం|నేల|ఎరువులు|బయ్యర్లు|కొనుగోలుదారులు|నోటిఫికేషన్లు|హెచ్చరికలు|ఆదాయం|సారాంశం)/;

const ANALYSIS_RE =
  /\b(how many|count|total|sum|average|avg|highest|lowest|max|min|most|least|best|top|compare|comparison|percentage|percent|remaining|gap|shortage|shortages|difference|statistics|stats|summary|breakdown)\b/i;
const ANALYSIS_TE_RE =
  /(ఎన్ని|మొత్తం|లెక్క|సగటు|అత్యధిక|అత్యల్ప|ఎక్కువ|తక్కువ|పోలిక|శాతం|మిగిలిన|కొరత|గణాంకాలు|సారాంశం)/;

const LIST_RE = /\b(list|all|names?|who are|which ones|show all|give me all|tell me their names)\b/i;
const LIST_TE_RE = /(అన్నీ|జాబితా|పేర్లు|ఎవరు|ఏవి)/;

const EXPLICIT_NAV_PREFIX_RE =
  /^(?:open|go to|take me to|navigate to|visit|launch|switch page to|move to|redirect to)\s+(?:the\s+)?/i;
const EXPLICIT_NAV_TE_RE = /(పేజీ తెరువు|పేజీకి వెళ్ళు|పేజీకి వెళ్లు|తీసుకువెళ్లు|ఓపెన్ చేయి|తెరువు)$/;

const CREATE_RE = /\b(create|add|publish|register|new listing|submit new|post)\b/i;
const UPDATE_RE = /\b(update|edit|change|modify|mark as|accept|pack|dispatch|deliver|set status|approve)\b/i;
const DELETE_RE = /\b(delete|remove|trash|purge|drop)\b/i;
const BOOKING_TX_RE = /\b(book\s+(?:a\s+)?(?:drone|spray|first|second|third|this)|place\s+(?:an?\s+)?order|buy\s+\d|order\s+\d|cancel\s+(?:my\s+|the\s+)?(?:booking|order|request))\b/i;
const BOOKING_TX_TE_RE = /(డ్రోన్ బుక్|స్ప్రే బుక్|ఆర్డర్ చేయి|కొను|బుకింగ్ రద్దు|ఆర్డర్ రద్దు)/;

const FOLLOW_UP_RE =
  /^(?:and\s+)?(?:what about|how about|what(?:'s| is) (?:its|their|the (?:highest|lowest|best|cheapest|max|min) price)|tell me (?:its|their|more)|show me (?:the\s+)?(?:pending|confirmed|accepted|completed|rejected|cancelled|canceled|active|open)\s+ones?|how many are there|are there any|which ones?|who are they|their names|give me details|more details|(?:highest|lowest|best|cheapest|max|min) price|best one|cheapest one|first one|second one|third one|last one|this one|that one)\b/i;
const FOLLOW_UP_TE_RE =
  /(అవి ఎన్ని|వాటి పేర్లు|దీని స్థితి|దాని స్థితి|అది ఏంటి|అవి ఏవి|పెండింగ్ ఉన్నవి|తిరస్కరించినవి|ఆమోదించినవి|మొదటిది|రెండవది|మూడవది|ఇది ఏంటి)/;

function detectTabSwitch(
  text: string,
  lower: string,
  currentPath: string,
  isQuestion: boolean
): IntentClassification["explicitTabTarget"] {
  if (!currentPath.startsWith("/farmer/demand-supply")) return null;

  if (/\b(next\s+tab|next\s+section|move\s+next|go\s+next)\b/i.test(lower) || /^(?:next|తర్వాత|నెక్స్ట్|తదుపరి ట్యాబ్)$/i.test(text.trim())) {
    return "next";
  }
  if (/\b(previous\s+tab|prev\s+tab|previous\s+section|back\s+tab)\b/i.test(lower) || /ముందు ట్యాబ్|మునుపటి విభాగం/.test(text)) {
    return "prev";
  }

  // HARD GUARD: If the user is asking a question, count, list, price, or shortage query, DO NOT hijack it as a tab switch!
  const hasDataWords =
    /\b(how many|count|total|names?|who|which|what|price|prices|rate|cost|highest|lowest|details?|status|list|tell|give|compare|available|remaining|committed|fulfilled)\b/i.test(lower) ||
    /(ఎన్ని|ఎంత|ఏంటి|ఏమిటి|ఎవరు|ఏవి|పేర్లు|ధర|రేటు|వివరాలు|స్థితి|చెప్పు|చెప్పండి|మొత్తం|లెక్క)/.test(text);
  const mentionsTabWord = /\btab\b/i.test(lower) || /ట్యాబ్/.test(text);

  if ((isQuestion || hasDataWords) && !mentionsTabWord) {
    return null;
  }

  const explicitTabVerb =
    /\b(switch(?:\s+to)?|go\s+to|open|show|move(?:\s+to)?|change(?:\s+to)?)\b/i.test(lower) ||
    mentionsTabWord ||
    /\bsection\b/i.test(lower) ||
    /(ట్యాబ్‌కు|విభాగానికి|మారు|మార్చు)/.test(text);
  const isBareTabLabel = !isQuestion && !hasDataWords && text.trim().split(/\s+/).length <= 4;

  if (!explicitTabVerb && !isBareTabLabel) return null;

  if (/\b(market demand|open demand|bulk demand)\b/i.test(lower) || /మార్కెట్ డిమాండ్/.test(text)) {
    return "market_demand";
  }
  if (/\b(high demand region|high-demand region|high demand regions|regions?\s+tab|shortage\s+tab)\b/i.test(lower) || /అధిక డిమాండ్ ప్రాంతాలు|అధిక డిమాండ్ ప్రాంతాల ట్యాబ్/.test(text)) {
    return "regions";
  }
  if (/\b(bulk buyers?|buyers?)\b/i.test(lower) || /బల్క్ కొనుగోలుదారులు|బల్క్ కొనుగోలుదారుల|బయ్యర్ల ట్యాబ్/.test(text)) {
    return "buyers";
  }
  if (/\b(my production|production availability)\b/i.test(lower) || /నా ఉత్పత్తి|ఉత్పత్తి లభ్యత/.test(text)) {
    return "production";
  }
  return null;
}

export function detectModuleDomain(lower: string, text: string, currentPath: string): ModuleDomain {
  if (/\b(dashboard|overview|farm summary|stats|home)\b/.test(lower) || /డ్యాష్‌బోర్డ్/.test(text)) return "dashboard";
  if (/\b(weather|rain|rainfall|temperature|temp|humidity|wind|forecast|climate|vatavaranam|varsham)\b/.test(lower) || /వాతావరణ|ఉష్ణోగ్రత|వర్షం|తేమ|గాలి/.test(text)) return "weather";
  if (/\b(crop scanner|disease|scan result|diagnosis|symptom|symptoms|treatment|leaf scan|fungus|blight|infected)\b/.test(lower) || /స్కాన్|వ్యాధి|లక్షణాలు|చికిత్స|నివారణ/.test(text)) return "crop_scanner";
  if (/\b(crop guidance|crop recommendation|recommend crop|recommended crop|soil analysis|profit estimation|market strategy|npk|\bph\b|net profit|estimated cost)\b/.test(lower) || /పంట సలహా|పంట సిఫార్సు|నేల విశ్లేషణ|లాభం అంచనా|మార్కెట్ వ్యూహం/.test(text)) return "crop_guidance";
  if (/\b(irrigation|soil moisture|watering|water requirement|water saving|water savings|drip)\b/.test(lower) || /నీటిపారుదల|నేల తేమ|నీటి ఆదా|నీరు ఎంత/.test(text)) return "irrigation";
  if (/\b(fertilizer|urea|dap|pesticide|chatbot|ai advisor)\b/.test(lower) || /ఎరువు|యూరియా|డీఏపీ/.test(text)) return "fertilizer";
  if (/\b(drone|spray|sprayer|spraying|operator|operators|provider|providers|booking|bookings)\b/.test(lower) || /డ్రోన్|స్ప్రే|బుకింగ్|ఆపరేటర్/.test(text)) return "drone_spray";
  if (/\b(bulk buyer|bulk buyers|market demand|high demand region|shortage|shortages|production availability|demand and supply|demand supply)\b/.test(lower) || /డిమాండ్|సరఫరా|కొనుగోలుదారు|బయ్యర్|కొరత|ఉత్పత్తి/.test(text)) {
    if (/\b(bulk order|bulk orders|contract|fulfilled|remaining quantity)\b/.test(lower) || /బల్క్ ఆర్డర్/.test(text)) return "bulk_orders";
    return "demand_supply";
  }
  if (/\b(bulk order|bulk orders|contract|remaining quantity)\b/.test(lower) || /బల్క్ ఆర్డర్|మిగిలిన పరిమాణం/.test(text)) return "bulk_orders";
  if (/\b(regional insight|regional insights|regional demand|sowing mix|district|top crop|best profit)\b/.test(lower) || /ప్రాంతీయ|జిల్లా/.test(text)) return "regional_insights";
  if (/\b(govt|government|scheme|schemes|subsidy|subsidies|pm kisan|fasal bima|eligibility|eligible)\b/.test(lower) || /ప్రభుత్వ|పథకం|పథకాలు|సబ్సిడీ|అర్హత/.test(text)) return "govt_schemes";
  if (/\b(agrichrono|agri chrono|chrono|planting date|sowing date|sown|planted|growth stage|growth progress|expected harvest|harvest date|when to harvest|timeline)\b/.test(lower) || /అగ్రి క్రోనో|విత్తిన|నాటిన|కోత తేదీ|పంట దశ/.test(text)) return "agri_chrono";
  if (/\b(traceability|batch origin|certification|packaging date)\b/.test(lower) || /ట్రేసబిలిటీ|బ్యాచ్/.test(text)) return "traceability";
  if (/\b(demand trend|price trend|trends?)\b/.test(lower) || /ట్రెండ్/.test(text)) return "demand_trends";
  if (/\b(farmers directory|find farmers|local farmers)\b/.test(lower) || /రైతుల డైరెక్టరీ/.test(text)) return "farmers_directory";
  if (/\b(order|orders|delivery|logistics|track|tracking|destination|shipment)\b/.test(lower) || /ఆర్డర్|డెలివరీ|ట్రాక్|లాజిస్టిక్స్/.test(text)) return "orders";
  if (/\b(price|prices|rate|rates|msp|market|mandi|dhara|dharalu)\b/.test(lower) || /ధర|ధరలు|రేటు|ఎంఎస్‌పి|మార్కెట్/.test(text)) return "market";
  if (/\b(profile|account|land area|soil type)\b/.test(lower) || /ప్రొఫైల్|ఖాతా/.test(text)) return "profile";

  // Fallback to currently opened module when no domain keyword is spoken (context-aware!)
  const key = contextService.getActiveModuleKey(currentPath);
  const map: Record<string, ModuleDomain> = {
    dashboard: "dashboard",
    weather: "weather",
    cropScan: "crop_scanner",
    cropGuidance: "crop_guidance",
    irrigation: "irrigation",
    fertilizer: "fertilizer",
    droneBooking: "drone_spray",
    droneBookingHistory: "drone_spray",
    providerBookings: "drone_spray",
    demandSupply: "demand_supply",
    regionalInsights: "regional_insights",
    govtSchemes: "govt_schemes",
    farmerOrders: "orders",
    myOrders: "orders",
    orderTracking: "orders",
    agriChrono: "agri_chrono",
    bulkOrders: "bulk_orders",
    demandTrends: "demand_trends",
    farmersDirectory: "farmers_directory",
    agriMarket: "market",
    marketplace: "market",
    traceability: "traceability",
    profile: "profile",
  };
  return key ? map[key] || null : null;
}

export function classifyIntent(
  rawText: string,
  currentPath: string,
  userRole?: string
): IntentClassification {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const activeModuleKey = contextService.getActiveModuleKey(currentPath);

  // Detect "explain that in Telugu" / "say that in English" rephrase follow-ups
  let isLanguageRephrase: "en" | "te" | null = null;
  if (/\b(explain|say|repeat|tell)\s+(?:that|it|this)\s+in\s+telugu\b/i.test(lower) || /తెలుగులో వివరించు|తెలుగులో చెప్పు/.test(text)) {
    isLanguageRephrase = "te";
  } else if (/\b(explain|say|repeat|tell)\s+(?:that|it|this)\s+in\s+english\b/i.test(lower) || /ఇంగ్లీష్‌లో వివరించు|ఇంగ్లీష్‌లో చెప్పు/.test(text)) {
    isLanguageRephrase = "en";
  }

  const isAnalysisQuery = ANALYSIS_RE.test(lower) || ANALYSIS_TE_RE.test(text);
  const isCountQuery = /\b(how many|count|number of|total)\b/i.test(lower) || /(ఎన్ని|మొత్తం|లెక్క)/.test(text);
  const isListQuery = LIST_RE.test(lower) || LIST_TE_RE.test(text);
  const isQuestion =
    text.includes("?") ||
    isAnalysisQuery ||
    isListQuery ||
    QUESTION_EN_RE.test(lower) ||
    QUESTION_TE_RE.test(text);

  const isFollowUp =
    Boolean(isLanguageRephrase) ||
    FOLLOW_UP_RE.test(lower) ||
    FOLLOW_UP_TE_RE.test(text);

  const explicitTabTarget = detectTabSwitch(text, lower, currentPath, isQuestion);

  // Explicit navigation check — NEVER fire when user is asking a question, count, status, price, or list!
  let explicitNavRoute: RouteEntry | null = null;
  const hasExplicitNavPrefix =
    EXPLICIT_NAV_PREFIX_RE.test(lower) ||
    EXPLICIT_NAV_TE_RE.test(text) ||
    /\bshow\s+page\b/i.test(lower);

  if (hasExplicitNavPrefix && !isCountQuery && !isAnalysisQuery && !explicitTabTarget) {
    // Allow "open crop scanner" / "open weather" / "show crop scanner",
    // but reject "open weather temperature" or "open orders how many pending"
    const cleanedNav = text
      .replace(EXPLICIT_NAV_PREFIX_RE, "")
      .replace(/^show\s+(?:page\s+)?/i, "")
      .replace(EXPLICIT_NAV_TE_RE, "")
      .trim();
    const looksLikeDataInsideNav =
      /\b(what|which|how|status|price|rate|count|pending|confirmed|rejected|detected|disease|yield|moisture|names?|temperature|humidity|forecast|today|eligibility|buyers?)\b/i.test(
        cleanedNav
      ) || /(ఏంటి|ఎంత|ఎన్ని|ధర|స్థితి|వ్యాధి|పేర్లు)/.test(cleanedNav);
    if (cleanedNav && !looksLikeDataInsideNav) {
      explicitNavRoute = findRouteByQuery(cleanedNav, userRole);
    }
  } else if (!isQuestion && !isFollowUp && !explicitTabTarget && text.split(/\s+/).length <= 4) {
    // Bare short module name only (e.g., "Weather", "Orders", "Crop Scanner") — and NOT if already inside it with action verbs
    const candidate = findRouteByQuery(text, userRole);
    if (
      candidate &&
      !BOOKING_TX_RE.test(lower) &&
      !BOOKING_TX_TE_RE.test(text) &&
      !CREATE_RE.test(lower) &&
      !UPDATE_RE.test(lower) &&
      !DELETE_RE.test(lower) &&
      candidate.path !== currentPath
    ) {
      explicitNavRoute = candidate;
    }
  }

  // Determine canonical high-level intent
  let intent: HighLevelIntent = "general_question";
  if (explicitNavRoute) {
    intent = "navigation";
  } else if (isFollowUp && !explicitTabTarget) {
    intent = "follow_up";
  } else if (DELETE_RE.test(lower)) {
    intent = "delete_operation";
  } else if (BOOKING_TX_RE.test(lower) || BOOKING_TX_TE_RE.test(text)) {
    intent = "booking_transaction";
  } else if (UPDATE_RE.test(lower)) {
    intent = "update_operation";
  } else if (CREATE_RE.test(lower)) {
    intent = "create_operation";
  } else if (isAnalysisQuery) {
    intent = "data_analysis";
  } else if (/\b(search|find|filter|only|matching)\b/i.test(lower) && !isCountQuery) {
    intent = "record_search_filter";
  } else if (isQuestion) {
    intent = "data_retrieval";
  }

  const targetDomain = detectModuleDomain(lower, text, currentPath);

  return {
    intent,
    targetDomain,
    activeModuleKey,
    explicitNavRoute,
    explicitTabTarget,
    isQuestion,
    isAnalysisQuery,
    isCountQuery,
    isListQuery,
    isFollowUp,
    isLanguageRephrase,
  };
}
