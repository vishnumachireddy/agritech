// Language Detection, Sticky Preference, Ordinal & Slot Parsing for AgroSmart AI
// Supports English, Telugu Unicode (తెలుగు), Tenglish (romanized Telugu), and mixed-language commands.

export type DetectedLanguageMode = "en" | "te" | "tenglish" | "mixed" | "uncertain";

const TELUGU_SCRIPT_RE = /[\u0C00-\u0C7F]/;

// Distinct romanized Telugu (Tenglish) words commonly spoken/typed by farmers
const TENGLISH_KEYWORDS = [
  "cheppu", "chepandi", "cheppandi", "cheyyi", "chey", "cheyandi", "cheyamandi",
  "chupinchu", "chupinchandi", "chudu", "chudandi", "teliyajeyandi", "telupu",
  "anni", "annitini", "emiti", "enti", "emitlo", "ela", "ekkada", "epudu", "eppudu",
  "eeroju", "eroju", "repu", "ninna", "ellundi", "ivarala",
  "panta", "pantalu", "dhara", "dharalu", "rate", "varsham", "vaataavaranam", "vatavaranam",
  "endaku", "gaali", "tema", "neeru", "nela", "bhoomi", "eruvulu", "mandulu",
  "modati", "modatidi", "rendava", "rendo", "rendodi", "moodava", "moodo", "moododi",
  "naalugava", "nalugava", "nalugo", "aidava", "aido", "chivari",
  "kavali", "kaavali", "vaddu", "oddu", "avunu", "avnu", "sare", "kaadhu", "kadhu",
  "matladu", "matladandi", "vivarinchu", "vivarinchandi", "chaduvu", "teruvu", "teravandi",
  "vellu", "vellandi", "vellali", "tisukellu", "teesukellu", "venakki", "aapu", "aapandi",
  "malli", "unna", "unnayi", "unnai", "undi", "ledu", "levu", "ayindi", "ayyayi",
  "tiraskarinchina", "naaku", "naku", "naa", "mee", "mana", "ekkuva", "takkuva", "manchi",
  "podhunna", "poddunna", "udayam", "madhyahnam", "sayantram", "ekara", "ekaralu",
  "pichikari", "rythu", "raitu", "prajala", "prabhutva", "pathakam", "pathakalu",
  "biyyam", "vari", "patti", "godhuma", "mirchi", "cheruku", "pasupu", "verusenaga",
  "mokkajonna", "ullipaya", "mamidi", "arati", "pappu", "telugulo", "englishlo",
  "lo", "ki", "gurinchi", "kante", "taruvata", "prastutam", "mottham", "mottam",
  "enno", "enni", "entha", "evaru", "enduku", "ikkada", "akkada", "bagundi", "baagundi",
  "tamata", "tomato", "digubadi", "anchana", "labham", "vyadhi", "chikitsa", "mandhu",
  "lakshanalu", "status", "booking", "kotha", "vaata", "sarafara", "vivaralu", "daani", "dani", "deeni",
];

// Strong English tokens so short English commands are not flagged uncertain
const ENGLISH_COMMON_RE =
  /\b(open|go|back|show|list|all|tell|read|what|which|how|many|where|when|why|weather|rain|temp|temperature|wind|humidity|forecast|price|prices|rate|msp|crop|crops|drone|drones|spray|sprayer|pump|book|booking|bookings|cancel|order|orders|bulk|active|pending|accepted|scheduled|rejected|completed|delivered|reason|reasons|compare|select|choose|click|tap|press|hit|filter|search|find|type|enter|fill|write|clear|reset|scroll|down|up|top|bottom|dropdown|option|options|menu|tab|button|link|form|refresh|retry|second|first|third|fourth|fifth|last|confirm|submit|yes|no|stop|repeat|speak|switch|telugu|english|dashboard|scanner|scan|disease|guidance|plan|planning|irrigation|fertilizer|schemes|scheme|marketplace|market|farmer|farmers|logistics|track|tracking|profile|help|this|page|screen|today|tomorrow|morning|evening|afternoon|acre|acres|kg|highest|lowest|changed|next|status|total|count|errors|hello|hi|hey)\b/i;

export function detectLanguage(text: string): {
  mode: DetectedLanguageMode;
  targetReplyLang: "en" | "te";
  isAmbiguous: boolean;
} {
  const clean = text.trim();
  if (!clean) return { mode: "uncertain", targetReplyLang: "en", isAmbiguous: true };

  const hasTeluguScript = TELUGU_SCRIPT_RE.test(clean);
  const tokens = clean.toLowerCase().replace(/[^\w\s\u0C00-\u0C7F]/g, " ").split(/\s+/).filter(Boolean);
  const latinTokens = tokens.filter((t) => /^[a-z]+$/.test(t));

  // Count distinct Tenglish tokens (avoid over-weighting ambiguous short particles like 'lo'/'ki' alone)
  const strongTenglishHits = latinTokens.filter((t) => t.length > 2 && TENGLISH_KEYWORDS.includes(t));
  const shortTenglishHits = latinTokens.filter((t) => t.length === 2 && (t === "lo" || t === "ki"));
  const hasEnglishSignal = ENGLISH_COMMON_RE.test(clean);

  if (hasTeluguScript && hasEnglishSignal) {
    return { mode: "mixed", targetReplyLang: "te", isAmbiguous: false };
  }
  if (hasTeluguScript) {
    return { mode: "te", targetReplyLang: "te", isAmbiguous: false };
  }
  if (strongTenglishHits.length > 0 && hasEnglishSignal) {
    return { mode: "mixed", targetReplyLang: "te", isAmbiguous: false };
  }
  if (strongTenglishHits.length >= 1 || shortTenglishHits.length >= 2) {
    return { mode: "tenglish", targetReplyLang: "te", isAmbiguous: false };
  }
  if (hasEnglishSignal) {
    return { mode: "en", targetReplyLang: "en", isAmbiguous: false };
  }

  // Non-empty Latin input with neither clear English nor Telugu/Tenglish cues (e.g., unclear noise transcript)
  if (clean.length <= 25 && !/\d/.test(clean)) {
    return { mode: "uncertain", targetReplyLang: "en", isAmbiguous: true };
  }

  return { mode: "en", targetReplyLang: "en", isAmbiguous: false };
}

/**
 * Checks whether the user explicitly asked to switch response language.
 */
export function detectLanguageSwitchCommand(text: string): "en" | "te" | null {
  const lower = text.toLowerCase().trim();
  if (
    lower.includes("switch to telugu") ||
    lower.includes("speak in telugu") ||
    lower.includes("talk in telugu") ||
    lower.includes("reply in telugu") ||
    lower.includes("answer in telugu") ||
    lower.includes("explain in telugu") ||
    lower.includes("change to telugu") ||
    lower.includes("in telugu") ||
    lower.includes("telugu lo matladu") ||
    lower.includes("telugu lo cheppu") ||
    lower.includes("telugulo matladu") ||
    lower.includes("telugulo cheppu") ||
    lower.includes("తెలుగులో మాట్లాడు") ||
    lower.includes("తెలుగులో చెప్పు") ||
    lower.includes("తెలుగు భాష") ||
    lower === "telugu" ||
    lower === "తెలుగు"
  ) {
    return "te";
  }

  if (
    lower.includes("switch to english") ||
    lower.includes("speak in english") ||
    lower.includes("talk in english") ||
    lower.includes("reply in english") ||
    lower.includes("answer in english") ||
    lower.includes("explain in english") ||
    lower.includes("change to english") ||
    lower.includes("in english") ||
    lower.includes("english lo matladu") ||
    lower.includes("english lo cheppu") ||
    lower.includes("englishlo matladu") ||
    lower.includes("englishlo cheppu") ||
    lower.includes("ఇంగ్లీష్ లో మాట్లాడు") ||
    lower.includes("ఇంగ్లీష్") ||
    lower === "english"
  ) {
    return "en";
  }

  return null;
}

/**
 * Parses 0-based ordinal index from English, Telugu Unicode, or Tenglish.
 * Returns -1 for "last", or null if no ordinal is present.
 */
export function parseOrdinal(text: string): number | null {
  const lower = text.toLowerCase();
  if (/\b(first|1st|modati|modatidi)\b/.test(lower) || /మొదటి/.test(text)) return 0;
  if (/\b(second|2nd|rendava|rendo|rendodi)\b/.test(lower) || /రెండవ|రెండో/.test(text)) return 1;
  if (/\b(third|3rd|moodava|moodo|moododi|mudava)\b/.test(lower) || /మూడవ|మూడో/.test(text)) return 2;
  if (/\b(fourth|4th|naalugava|nalugava|nalugo)\b/.test(lower) || /నాలుగవ|నాలుగో/.test(text)) return 3;
  if (/\b(fifth|5th|aidava|aido|ayidava)\b/.test(lower) || /ఐదవ|ఐదో/.test(text)) return 4;
  if (/\b(sixth|6th|aarava|arava)\b/.test(lower) || /ఆరవ|ఆరో/.test(text)) return 5;
  if (/\b(last|chivari)\b/.test(lower) || /చివరి/.test(text)) return -1;
  return null;
}

export function getTodayKolkataISO(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86400000);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(target);
  } catch {
    return target.toISOString().split("T")[0];
  }
}

export function parseDateHint(text: string): string | null {
  const lower = text.toLowerCase();
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  if (/\b(day after tomorrow|ellundi)\b/.test(lower) || /ఎల్లుండి/.test(text)) {
    return getTodayKolkataISO(2);
  }
  if (/\b(tomorrow|repu)\b/.test(lower) || /రేపు/.test(text)) {
    return getTodayKolkataISO(1);
  }
  if (/\b(today|eeroju|eroju|ivarala)\b/.test(lower) || /ఈరోజు|ఈ రోజు/.test(text)) {
    return getTodayKolkataISO(0);
  }
  return null;
}

export function parseTimeSlotHint(text: string): string | null {
  const lower = text.toLowerCase();
  if (/\b(morning|podhunna|poddunna|udayam|7\s*am|8\s*am|9\s*am)\b/.test(lower) || /ఉదయం|పొద్దున/.test(text)) {
    return "Morning (07:00 AM - 10:00 AM)";
  }
  if (/\b(mid-?day|afternoon|noon|madhyahnam|10\s*am|11\s*am|12\s*pm)\b/.test(lower) || /మధ్యాహ్నం/.test(text)) {
    return "Mid-day (10:00 AM - 01:00 PM)";
  }
  if (/\b(evening|sayantram|3\s*pm|4\s*pm|5\s*pm)\b/.test(lower) || /సాయంత్రం/.test(text)) {
    return "Evening (03:00 PM - 06:00 PM)";
  }
  return null;
}

export function parseAreaHint(text: string): number | null {
  const lower = text.toLowerCase();
  const m =
    lower.match(/(\d+(?:\.\d+)?)\s*(?:acres?|acre|ac|ekara|ekaralu)\b/) ||
    text.match(/(\d+(?:\.\d+)?)\s*(?:ఎకరాలు|ఎకరా|ఎకరాల)/);
  if (m) {
    const val = parseFloat(m[1]);
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

export function parseQuantityHint(text: string): number | null {
  const lower = text.toLowerCase();
  const m =
    lower.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilos?|kilograms?|quintals?|units?|bags?|packets?)\b/) ||
    text.match(/(\d+(?:\.\d+)?)\s*(?:కిలోలు|కిలో|కేజీ|క్వింటాళ్ళు|బస్తాలు)/);
  if (m) {
    const val = parseFloat(m[1]);
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

const CROP_SYNONYMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: "Rice", patterns: [/\b(rice|paddy|sona masoori|biyyam|vari|dhanyam)\b/i, /వరి|బియ్యం|ధాన్యం/] },
  { canonical: "Cotton", patterns: [/\b(cotton|patti)\b/i, /పత్తి/] },
  { canonical: "Wheat", patterns: [/\b(wheat|godhuma)\b/i, /గోధుమ/] },
  { canonical: "Tomato", patterns: [/\b(tomato|tomatoes|tamota|tamata|tamato)\b/i, /టమోటా|టమాటా|టమాటో/] },
  { canonical: "Chili", patterns: [/\b(chili|chilli|chillies|mirchi|red chili)\b/i, /మిర్చి|మిరప/] },
  { canonical: "Maize", patterns: [/\b(maize|corn|mokkajonna)\b/i, /మొక్కజొన్న/] },
  { canonical: "Sugarcane", patterns: [/\b(sugarcane|sugar cane|cheruku)\b/i, /చెరకు/] },
  { canonical: "Turmeric", patterns: [/\b(turmeric|pasupu)\b/i, /పసుపు/] },
  { canonical: "Onion", patterns: [/\b(onion|onions|ullipaya)\b/i, /ఉల్లి|ఉల్లిపాయ/] },
  { canonical: "Potato", patterns: [/\b(potato|potatoes|bangaladumpa|aloo)\b/i, /ఆలూ|బంగాళాదుంప/] },
  { canonical: "Groundnut", patterns: [/\b(groundnut|peanut|peanuts|verusenaga)\b/i, /వేరుశెనగ/] },
  { canonical: "Banana", patterns: [/\b(banana|bananas|arati)\b/i, /అరటి/] },
  { canonical: "Mango", patterns: [/\b(mango|mangoes|mamidi)\b/i, /మామిడి/] },
  { canonical: "Soybean", patterns: [/\b(soybean|soya|soyabean)\b/i, /సోయాబీన్/] },
  { canonical: "Pulses", patterns: [/\b(pulses|dal|lentil|pappu|red gram|black gram)\b/i, /పప్పు|కందులు|మినుములు/] },
];

/**
 * Extracts a crop keyword from a user utterance for search/filtering only (never fabricates crop records).
 */
export function parseCropHint(text: string): string | null {
  for (const entry of CROP_SYNONYMS) {
    if (entry.patterns.some((re) => re.test(text))) {
      return entry.canonical;
    }
  }
  return null;
}

export function isConfirmUtterance(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    /\b(yes|confirm|proceed|okay|ok|do it|sure|accept|go ahead|submit|book it|avunu|avnu|sare|cheyyi|khararu)\b/.test(lower) ||
    /సరే|ఖరారు|అవును|ముందుకు సాగండి|ఓకే|సబ్మిట్/.test(text)
  );
}

export function isFollowUpReference(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    /\b(what about it|its price|its status|its treatment|its symptoms|more details|tell me more|that one|this one|explain more|and tomorrow|how about|daani|dani|deeni|mari)\b/i.test(lower) ||
    /(దాని|దీని|అది|ఇది|మరి|వివరంగా|ఇంకా చెప్పు|దానికి|దీనికి)/.test(text)
  );
}

export function isCancelUtterance(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    /\b(no|cancel|stop|abort|don't|dont|never mind|nevermind|vaddu|oddu|raddu|aapu)\b/.test(lower) ||
    /వద్దు|రద్దు|ఆపు|కాదు/.test(text)
  );
}
