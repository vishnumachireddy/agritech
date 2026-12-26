// Centralized Route Registry for AgroSmart AI Voice Navigation
// Resolves natural language queries (English and Telugu) to verified application routes.

export interface RouteEntry {
  path: string;
  titleEn: string;
  titleTe: string;
  role: "farmer" | "consumer" | "public" | "all";
  keywordsEn: string[];
  keywordsTe: string[];
  descriptionEn: string;
  descriptionTe: string;
  suggestedActionsEn: string[];
  suggestedActionsTe: string[];
}

export const ROUTE_REGISTRY: RouteEntry[] = [
  // --- Farmer Routes ---
  {
    path: "/farmer/dashboard",
    titleEn: "Dashboard",
    titleTe: "డ్యాష్‌బోర్డ్",
    role: "farmer",
    keywordsEn: ["dashboard", "home", "main page", "overview", "farmer home", "summary", "stats"],
    keywordsTe: ["డ్యాష్‌బోర్డ్", "హోమ్", "ప్రధాన పేజీ", "సారాంశం", "మొదటి పేజీ"],
    descriptionEn: "Your farm overview showing crop status, active orders, revenue, water savings, and recent alerts.",
    descriptionTe: "మీ పంట స్థితి, ఆర్డర్లు, ఆదాయం మరియు హెచ్చరికలను చూపే ప్రధాన డ్యాష్‌బోర్డ్ పేజీ.",
    suggestedActionsEn: ["Check today's crop prices", "View active orders", "Open crop disease scanner"],
    suggestedActionsTe: ["నేటి మార్కెట్ ధరలు చూడండి", "ఆర్డర్లను చూడండి", "పంట వ్యాధి స్కానర్ తెరవండి"]
  },
  {
    path: "/farmer/crop-scanner",
    titleEn: "Crop Disease Scanner",
    titleTe: "పంట వ్యాధి స్కానర్",
    role: "farmer",
    keywordsEn: [
      "crop scanner", "scanner", "disease scanner", "disease check", "leaf scan",
      "plant doctor", "crop disease", "diagnose crop", "scan plant", "photo scan", "camera"
    ],
    keywordsTe: [
      "పంట వ్యాధి స్కానర్", "స్కానర్", "పంట స్కానర్", "వ్యాధి", "ఆకు స్కాన్",
      "పంట జబ్బు", "మొక్క డాక్టర్", "కెమెరా స్కాన్"
    ],
    descriptionEn: "AI Vision crop scanner. Upload or take a leaf photo to diagnose plant diseases and get treatment recommendations.",
    descriptionTe: "ఏఐ విజన్ పంట స్కానర్. ఆకు ఫోటో తీసి పంట వ్యాధులను మరియు నివారణ మందులను తెలుసుకోండి.",
    suggestedActionsEn: ["Take a photo with camera", "Upload leaf image", "Ask fertilizer chatbot"],
    suggestedActionsTe: ["కెమెరాతో ఫోటో తీయండి", "ఆకు ఫోటో అప్‌లోడ్ చేయండి", "ఎరువుల సలహా అడగండి"]
  },
  {
    path: "/farmer/weather",
    titleEn: "Weather Forecast",
    titleTe: "వాతావరణ సమాచారం",
    role: "farmer",
    keywordsEn: [
      "weather", "forecast", "rain", "temperature", "climate", "rainfall",
      "humidity", "wind speed", "storm", "today weather"
    ],
    keywordsTe: [
      "వాతావరణం", "వర్షం", "ఉష్ణోగ్రత", "వాతావరణ సమాచారం", "తుఫాను",
      "నేటి వాతావరణం", "వర్ష సూచన"
    ],
    descriptionEn: "5-day agricultural weather forecast, precipitation chance, humidity, and spraying conditions for your region.",
    descriptionTe: "మీ ప్రాంతం కోసం 5 రోజుల వ్యవసాయ వాతావరణ సమాచారం, వర్షం మరియు ఉష్ణోగ్రత వివరాలు.",
    suggestedActionsEn: ["Check spray safety window", "View 5-day rainfall forecast", "Back to dashboard"],
    suggestedActionsTe: ["స్ప్రే చేయడానికి అనువైన సమయం చూడండి", "5 రోజుల వర్ష సూచన చూడండి", "డ్యాష్‌బోర్డ్‌కు వెళ్ళండి"]
  },
  {
    path: "/farmer/crop-guidance",
    titleEn: "Crop Guidance & Advisory",
    titleTe: "పంట సలహాలు",
    role: "farmer",
    keywordsEn: [
      "crop guidance", "advisory", "crop recommendation", "soil analysis",
      "profit estimation", "crop strategy", "farming advice", "crop plan"
    ],
    keywordsTe: [
      "పంట సలహాలు", "పంట సిఫార్సు", "నేల పరీక్ష", "లాభాల అంచనా",
      "పంట వ్యూహం", "వ్యవసాయ సలహాలు"
    ],
    descriptionEn: "Machine-learning crop recommendations based on your soil NPK, pH, and region, along with profit estimation.",
    descriptionTe: "మీ నేల సారం, వర్షపాతం ఆధారంగా అనువైన పంటల సిఫార్సులు మరియు లాభాల అంచనా.",
    suggestedActionsEn: ["Run soil analysis", "Estimate crop profit", "View market strategy"],
    suggestedActionsTe: ["నేల విశ్లేషణ చేయండి", "లాభాలను అంచనా వేయండి", "మార్కెట్ వ్యూహం చూడండి"]
  },
  {
    path: "/farmer/irrigation",
    titleEn: "Smart Irrigation",
    titleTe: "నీటిపారుదల సలహాలు",
    role: "farmer",
    keywordsEn: ["irrigation", "water", "watering schedule", "soil moisture", "water saving", "drip irrigation"],
    keywordsTe: ["నీటిపారుదల", "నీరు", "నీటి సమయం", "నేల తేమ", "డ్రిప్ నీటిపారుదల"],
    descriptionEn: "Smart water management and scheduling tailored to soil moisture levels and weather predictions.",
    descriptionTe: "నేల తేమ మరియు వాతావరణం ఆధారంగా స్మార్ట్ నీటిపారుదల సమయాలు.",
    suggestedActionsEn: ["Check soil moisture", "View watering recommendation"],
    suggestedActionsTe: ["నేల తేమను తనిఖీ చేయండి", "నీటిపారుదల సమయాన్ని చూడండి"]
  },
  {
    path: "/farmer/spray-booking",
    titleEn: "Drone & Spray Booking",
    titleTe: "డ్రోన్ & స్ప్రే బుకింగ్",
    role: "farmer",
    keywordsEn: [
      "drone", "drone booking", "spray booking", "spray service", "drone spray",
      "pump spray", "book drone", "book spray", "spray operator", "sprayer"
    ],
    keywordsTe: [
      "డ్రోన్ బుకింగ్", "స్ప్రే బుకింగ్", "డ్రోన్ స్ప్రే", "స్ప్రేయింగ్",
      "డ్రోన్", "పంపు స్ప్రే", "మందుల పిచికారీ"
    ],
    descriptionEn: "Book verified precision agricultural drone or heavy pump spray services for pesticide and fertilizer application.",
    descriptionTe: "పురుగు మందులు మరియు ఎరువుల పిచికారీ కోసం ధృవీకరించబడిన డ్రోన్ లేదా పంప్ స్ప్రే సేవలను బుక్ చేసుకోండి.",
    suggestedActionsEn: ["Book a drone for spraying", "View registered spray providers", "Open booking history"],
    suggestedActionsTe: ["స్ప్రే కోసం డ్రోన్ బుక్ చేయండి", "స్ప్రే ప్రొవైడర్లను చూడండి", "బుకింగ్ హిస్టరీ తెరవండి"]
  },
  {
    path: "/farmer/spray-booking/history",
    titleEn: "Drone & Spray Booking History",
    titleTe: "డ్రోన్ బుకింగ్ చరిత్ర",
    role: "farmer",
    keywordsEn: [
      "booking history", "drone history", "spray history", "past bookings",
      "drone booking history", "spray booking history", "all bookings"
    ],
    keywordsTe: [
      "బుకింగ్ చరిత్ర", "బుకింగ్ హిస్టరీ", "డ్రోన్ చరిత్ర", "స్ప్రే చరిత్ర",
      "పాత బుకింగ్స్", "నా బుకింగ్స్"
    ],
    descriptionEn: "Full-width history of all drone and pump spraying requests, operator details, costs, and statuses.",
    descriptionTe: "మీ అన్ని డ్రోన్ మరియు పంప్ స్ప్రే బుకింగ్స్, ప్రొవైడర్ వివరాలు, ఖర్చులు మరియు స్థితుల పూర్తి జాబితా.",
    suggestedActionsEn: ["Filter by booking status", "Cancel a pending request", "Create a new spray booking"],
    suggestedActionsTe: ["స్థితి ప్రకారం ఫిల్టర్ చేయండి", "పెండింగ్ అభ్యర్థనను రద్దు చేయండి", "కొత్త బుకింగ్ చేయండి"]
  },
  {
    path: "/farmer/demand-supply",
    titleEn: "Demand & Supply",
    titleTe: "డిమాండ్ & సరఫరా",
    role: "farmer",
    keywordsEn: ["demand and supply", "demand", "supply", "market gap", "crop demand"],
    keywordsTe: ["డిమాండ్ మరియు సరఫరా", "డిమాండ్", "సరఫరా", "మార్కెట్ డిమాండ్"],
    descriptionEn: "Analyze current market demand against regional supply to choose lucrative crops.",
    descriptionTe: "మార్కెట్ డిమాండ్ మరియు సరఫరా లెక్కలను విశ్లేషించి లాభదాయక పంటలను ఎంచుకోండి.",
    suggestedActionsEn: ["View high demand crops", "Compare regional supplies"],
    suggestedActionsTe: ["అధిక డిమాండ్ ఉన్న పంటలు చూడండి", "ప్రాంతీయ సరఫరాను పోల్చండి"]
  },
  {
    path: "/farmer/regional-insights",
    titleEn: "Regional Insights",
    titleTe: "ప్రాంతీయ సమాచారం",
    role: "farmer",
    keywordsEn: ["regional insights", "district data", "local agriculture", "region yields"],
    keywordsTe: ["ప్రాంతీయ సమాచారం", "జిల్లా సమాచారం", "ప్రాంతీయ దిగుబడి"],
    descriptionEn: "District-level farming statistics, top crops, and localized agricultural insights across states.",
    descriptionTe: "జిల్లా స్థాయి వ్యవసాయ గణాంకాలు, ప్రధాన పంటలు మరియు ప్రాంతీయ సమాచారం.",
    suggestedActionsEn: ["Explore your district data", "Compare with neighboring regions"],
    suggestedActionsTe: ["మీ జిల్లా డేటాను పరిశీలించండి", "పక్క జిల్లాలతో పోల్చండి"]
  },
  {
    path: "/farmer/govt-schemes",
    titleEn: "Government Schemes",
    titleTe: "ప్రభుత్వ పథకాలు",
    role: "farmer",
    keywordsEn: [
      "govt schemes", "schemes", "government subsidies", "pm kisan",
      "fasal bima", "kcc", "subsidies", "farmer loans", "schemes list"
    ],
    keywordsTe: [
      "ప్రభుత్వ పథకాలు", "పథకాలు", "సబ్సిడీలు", "పీఎం కిసాన్", "ఫసల్ బీమా", "రైతు రుణాలు"
    ],
    descriptionEn: "Comprehensive directory of central and state government agricultural schemes, subsidies, and insurance benefits.",
    descriptionTe: "కేంద్ర, రాష్ట్ర ప్రభుత్వాల వ్యవసాయ పథకాలు, సబ్సిడీలు మరియు బీమా ప్రయోజనాల వివరాలు.",
    suggestedActionsEn: ["Read PM-KISAN benefits", "Check Crop Insurance details", "Explore loan subsidies"],
    suggestedActionsTe: ["పీఎం కిసాన్ వివరాలు చదవండి", "పంట బీమా చూడండి", "రైతు సబ్సిడీలను పరిశీలించండి"]
  },
  {
    path: "/farmer/fertilizer",
    titleEn: "Fertilizer & AI Chatbot",
    titleTe: "రైతు AI సహాయకుడు",
    role: "farmer",
    keywordsEn: [
      "ai chatbot", "fertilizer chat", "ask ai", "fertilizer", "crop expert",
      "farming chatbot", "chat with ai", "npk advice", "soil nutrient"
    ],
    keywordsTe: [
      "రైతు ఏఐ సహాయకుడు", "ఎరువుల సలహాలు", "ఏఐ చాట్", "ఎరువులు",
      "వ్యవసాయ నిపుణుడు", "ప్రశ్న అడగండి"
    ],
    descriptionEn: "Ask our agricultural AI expert any questions regarding fertilizers, NPK dosage, pest control, and soil rejuvenation.",
    descriptionTe: "ఎరువులు, పురుగు మందులు మరియు పంట సంరక్షణ గురించి ఏఐ నిపుణుడిని నేరుగా అడగండి.",
    suggestedActionsEn: ["Ask about Urea and DAP dosage", "Ask how to boost soil health"],
    suggestedActionsTe: ["యూరియా మరియు డీఏపీ మోతాదు అడగండి", "నేల సారం ఎలా పెంచాలో అడగండి"]
  },
  {
    path: "/farmer/orders",
    titleEn: "Farmer Orders",
    titleTe: "రైతు ఆర్డర్లు",
    role: "farmer",
    keywordsEn: ["orders", "farmer orders", "buyer orders", "pending orders", "sales", "order status"],
    keywordsTe: ["ఆర్డర్లు", "రైతు ఆర్డర్లు", "కొనుగోలుదారుల ఆర్డర్లు", "అమ్మకాలు", "ఆర్డర్ స్థితి"],
    descriptionEn: "Manage crop orders from buyers, update shipping progress, and track order fulfillment.",
    descriptionTe: "కొనుగోలుదారుల నుండి వచ్చిన ఆర్డర్లను పరిశీలించండి మరియు డెలివరీ స్థితిని అప్‌డేట్ చేయండి.",
    suggestedActionsEn: ["View pending orders", "Check order details", "Update order status"],
    suggestedActionsTe: ["పెండింగ్ ఆర్డర్లు చూడండి", "ఆర్డర్ వివరాలు చూడండి", "స్థితిని అప్‌డేట్ చేయండి"]
  },
  {
    path: "/agri-chrono",
    titleEn: "AgriChrono™ Crop Timeline",
    titleTe: "అగ్రి క్రోనో™",
    role: "farmer",
    keywordsEn: ["agrichrono", "chrono", "crop timeline", "growth stages", "harvest countdown"],
    keywordsTe: ["అగ్రి క్రోనో", "పంట కాలక్రమం", "దిగుబడి సమయం", "పంట దశలు"],
    descriptionEn: "Real-time crop lifecycle timeline showing sowing, vegetative, flowering, and harvest milestones.",
    descriptionTe: "విత్తనం నాటినప్పటి నుండి కోత వరకు పంట దశలను తెలిపే లైవ్ టైమ్‌లైన్.",
    suggestedActionsEn: ["Check current crop growth phase", "View upcoming farm tasks"],
    suggestedActionsTe: ["ప్రస్తుత పంట దశను చూడండి", "రాబోయే పనులను తెలుసుకోండి"]
  },
  {
    path: "/farmer/profile",
    titleEn: "Farmer Profile",
    titleTe: "ప్రొఫైల్",
    role: "farmer",
    keywordsEn: ["profile", "my profile", "account", "settings", "farmer profile", "land details"],
    keywordsTe: ["ప్రొఫైల్", "నా ప్రొఫైల్", "ఖాతా", "రైతు వివరాలు", "భూమి వివరాలు"],
    descriptionEn: "Manage your farm size, primary crops, region, and personal contact information.",
    descriptionTe: "మీ భూమి విస్తీర్ణం, ప్రధాన పంటలు, ప్రాంతం మరియు సంప్రదింపు వివరాలను నిర్వహించండి.",
    suggestedActionsEn: ["Update primary crop", "Edit farm location"],
    suggestedActionsTe: ["ప్రధాన పంటను మార్చండి", "ప్రాంత వివరాలు సరిదిద్దండి"]
  },

  // --- Consumer Routes ---
  {
    path: "/consumer/dashboard",
    titleEn: "Consumer Dashboard",
    titleTe: "వినియోగదారుని డ్యాష్‌బోర్డ్",
    role: "consumer",
    keywordsEn: ["consumer dashboard", "marketplace home", "buyer home", "consumer home"],
    keywordsTe: ["వినియోగదారుని డ్యాష్‌బోర్డ్", "మార్కెట్‌ప్లేస్ హోమ్", "buyer home"],
    descriptionEn: "Marketplace overview featuring fresh crops available directly from local farmers.",
    descriptionTe: "రైతుల నుండి నేరుగా తాజా పంట ఉత్పత్తులను కొనుగోలు చేసే డ్యాష్‌బోర్డ్.",
    suggestedActionsEn: ["Browse fresh crops", "View my orders"],
    suggestedActionsTe: ["తాజా పంటలను చూడండి", "నా ఆర్డర్లను చూడండి"]
  },
  {
    path: "/consumer/farmers",
    titleEn: "Farmers Directory",
    titleTe: "రైతుల డైరెక్టరీ",
    role: "consumer",
    keywordsEn: ["farmers directory", "farmers", "find farmers", "local farmers", "rythulu"],
    keywordsTe: ["రైతుల డైరెక్టరీ", "రైతులు", "స్థానిక రైతులు"],
    descriptionEn: "Connect directly with verified local farmers and explore their harvest offerings.",
    descriptionTe: "ధృవీకరించబడిన స్థానిక రైతులతో నేరుగా సంప్రదించి పంట ఉత్పత్తులను పొందండి.",
    suggestedActionsEn: ["Search farmers by region", "View organic growers"],
    suggestedActionsTe: ["ప్రాంతాల వారీగా రైతులను వెతకండి", "సేంద్రీయ రైతులను చూడండి"]
  },
  {
    path: "/consumer/market",
    titleEn: "Agri Market Prices",
    titleTe: "అగ్రి మార్కెట్ ధరలు",
    role: "consumer",
    keywordsEn: ["agri market", "market prices", "msp", "mandi prices", "crop rates", "panta dharalu", "dhara"],
    keywordsTe: ["అగ్రి మార్కెట్", "మార్కెట్ ధరలు", "మండి ధరలు", "పంట ధరలు", "ఎంఎస్‌పి"],
    descriptionEn: "Live crop market prices, MSP comparisons, and available farm listings.",
    descriptionTe: "ప్రత్యక్ష పంట మార్కెట్ ధరలు, ఎంఎస్‌పి మరియు అందుబాటులో ఉన్న రైతుల పంటలు.",
    suggestedActionsEn: ["List all crop prices", "Check highest-priced crop", "Compare with MSP"],
    suggestedActionsTe: ["అన్ని పంటల ధరలు చూడండి", "అత్యధిక ధర ఉన్న పంటను తెలుసుకోండి"]
  },
  {
    path: "/consumer/marketplace",
    titleEn: "Marketplace",
    titleTe: "మార్కెట్‌ప్లేస్",
    role: "consumer",
    keywordsEn: ["marketplace", "buy crops", "store", "shop crops", "buy grain", "panta konadam"],
    keywordsTe: ["మార్కెట్‌ప్లేస్", "పంటలు కొనండి", "షాపింగ్", "ధాన్యాలు"],
    descriptionEn: "Direct digital marketplace to purchase fresh grains, pulses, and vegetables with farm-to-table transparency.",
    descriptionTe: "రైతుల నుండి నేరుగా బియ్యం, పప్పులు, కూరగాయలను కొనుగోలు చేసే డిజిటల్ మార్కెట్.",
    suggestedActionsEn: ["Search crops", "Place an order", "Filter by region"],
    suggestedActionsTe: ["పంటలు వెతకండి", "ఆర్డర్ చేయండి", "ప్రాంతాల వారీగా ఫిల్టర్ చేయండి"]
  },
  {
    path: "/consumer/demand",
    titleEn: "Demand & Trends",
    titleTe: "డిమాండ్ & ట్రెండ్స్",
    role: "consumer",
    keywordsEn: ["demand trends", "trends", "consumer demand", "market trends", "price trends"],
    keywordsTe: ["డిమాండ్ ట్రెండ్స్", "మార్కెట్ ట్రెండ్స్", "ధరల ట్రెండ్స్"],
    descriptionEn: "Consumer demand trends and market movement analytics across crops.",
    descriptionTe: "పంటల వారీగా మార్కెట్ డిమాండ్ మరియు ధరల ధోరణుల విశ్లేషణ.",
    suggestedActionsEn: ["Read current demand trends", "Compare high-demand crops"],
    suggestedActionsTe: ["ప్రస్తుత డిమాండ్ ధోరణులను చూడండి"]
  },
  {
    path: "/consumer/bulk",
    titleEn: "Bulk Orders",
    titleTe: "బల్క్ ఆర్డర్లు",
    role: "consumer",
    keywordsEn: ["bulk orders", "bulk order", "bulk", "wholesale", "contract order"],
    keywordsTe: ["బల్క్ ఆర్డర్లు", "బల్క్ ఆర్డర్", "హోల్‌సేల్", "పెద్ద ఆర్డర్లు"],
    descriptionEn: "Manage bulk contract crop orders and track fulfillment percentages.",
    descriptionTe: "బల్క్ కాంట్రాక్ట్ ఆర్డర్లు మరియు సరఫరా శాతాన్ని ట్రాక్ చేయండి.",
    suggestedActionsEn: ["Check bulk fulfillment progress", "View remaining quantity"],
    suggestedActionsTe: ["బల్క్ ఆర్డర్ శాతం చూడండి", "మిగిలిన పరిమాణం తెలుసుకోండి"]
  },
  {
    path: "/consumer/spray-bookings",
    titleEn: "Spray Operator Bookings",
    titleTe: "స్ప్రే ఆపరేటర్ బుకింగ్స్",
    role: "consumer",
    keywordsEn: ["spray operator", "operator bookings", "provider bookings", "operator dashboard"],
    keywordsTe: ["స్ప్రే ఆపరేటర్", "ఆపరేటర్ బుకింగ్స్"],
    descriptionEn: "Operator dashboard for managing incoming drone and motorized pump spray requests.",
    descriptionTe: "రైతుల నుండి వచ్చిన డ్రోన్ మరియు పంప్ స్ప్రే అభ్యర్థనలను నిర్వహించే ఆపరేటర్ డ్యాష్‌బోర్డ్.",
    suggestedActionsEn: ["Review pending spray requests", "Inspect rejected requests"],
    suggestedActionsTe: ["పెండింగ్ స్ప్రే అభ్యర్థనలను చూడండి"]
  },
  {
    path: "/provider/spray-bookings",
    titleEn: "Provider Dispatch Portal",
    titleTe: "ప్రొవైడర్ డిస్పాచ్ పోర్టల్",
    role: "consumer",
    keywordsEn: ["provider dispatch", "dispatch portal", "provider bookings"],
    keywordsTe: ["ప్రొవైడర్ పోర్టల్", "డిస్పాచ్ పోర్టల్"],
    descriptionEn: "Accept, reject with reason, schedule, start, and complete field spraying jobs.",
    descriptionTe: "స్ప్రే బుకింగ్స్‌ను ఆమోదించడం, తిరస్కరించడం, షెడ్యూల్ చేయడం మరియు పూర్తి చేయడం.",
    suggestedActionsEn: ["Read pending requests", "Read rejected requests"],
    suggestedActionsTe: ["పెండింగ్ అభ్యర్థనలు చదవండి"]
  },
  {
    path: "/consumer/traceability",
    titleEn: "Crop Traceability",
    titleTe: "పంట ట్రేసబిలిటీ",
    role: "consumer",
    keywordsEn: ["traceability", "farm origin", "supply chain", "batch verification", "qr trace"],
    keywordsTe: ["ట్రేసబిలిటీ", "పంట మూలం", "సప్లై చైన్"],
    descriptionEn: "Trace crop batch origin, farmer harvest details, and verification steps.",
    descriptionTe: "పంట ఎక్కడి నుండి వచ్చింది మరియు రైతు వివరాలను ధృవీకరించండి.",
    suggestedActionsEn: ["Inspect batch records", "Verify origin details"],
    suggestedActionsTe: ["బ్యాచ్ వివరాలు చూడండి"]
  },
  {
    path: "/consumer/orders",
    titleEn: "Consumer Orders",
    titleTe: "వినియోగదారుని ఆర్డర్లు",
    role: "consumer",
    keywordsEn: ["my orders", "orders", "track order", "purchases", "order history", "logistics", "delivery tracking", "naa orders"],
    keywordsTe: ["నా ఆర్డర్లు", "ఆర్డర్లు", "ఆర్డర్ ట్రాకింగ్", "కొనుగోళ్లు", "డెలివరీ ట్రాకింగ్", "లాజిస్టిక్స్"],
    descriptionEn: "Track the dispatch and live delivery progress of your crop orders.",
    descriptionTe: "మీరు కొనుగోలు చేసిన పంట ఆర్డర్ల డెలివరీ స్థితిని మరియు ట్రాకింగ్‌ను చూడండి.",
    suggestedActionsEn: ["Track active delivery", "View past purchases", "Cancel pending order"],
    suggestedActionsTe: ["డెలివరీని ట్రాక్ చేయండి", "గత కొనుగోళ్లు చూడండి"]
  },
  {
    path: "/consumer/profile",
    titleEn: "Consumer Profile",
    titleTe: "వినియోగదారుని ప్రొఫైల్",
    role: "consumer",
    keywordsEn: ["consumer profile", "buyer profile", "my account", "settings"],
    keywordsTe: ["వినియోగదారుని ప్రొఫైల్", "నా ఖాతా"],
    descriptionEn: "Manage your buyer contact details and delivery preferences.",
    descriptionTe: "మీ ఖాతా మరియు డెలివరీ వివరాలను నిర్వహించండి.",
    suggestedActionsEn: ["Review profile info", "Edit contact details"],
    suggestedActionsTe: ["ప్రొఫైల్ వివరాలు చూడండి"]
  },

  // --- Public Routes ---
  {
    path: "/",
    titleEn: "Home",
    titleTe: "హోమ్",
    role: "public",
    keywordsEn: ["home", "landing", "welcome", "front page"],
    keywordsTe: ["హోమ్", "ప్రారంభ పేజీ", "స్వాగతం"],
    descriptionEn: "AgroSmart AI homepage and platform overview.",
    descriptionTe: "అగ్రోస్మార్ట్ ఏఐ వేదిక ప్రధాన ప్రారంభ పేజీ.",
    suggestedActionsEn: ["Login to your farm", "Register as farmer or buyer"],
    suggestedActionsTe: ["లాగిన్ అవ్వండి", "రైతుగా లేదా కొనుగోలుదారుగా నమోదు చేసుకోండి"]
  },
  {
    path: "/auth/login",
    titleEn: "Login",
    titleTe: "లాగిన్",
    role: "public",
    keywordsEn: ["login", "sign in", "log in"],
    keywordsTe: ["లాగిన్", "లాగిన్ అవ్వండి"],
    descriptionEn: "Sign in to access your farmer or consumer account.",
    descriptionTe: "మీ ఖాతాలోకి ప్రవేశించడానికి లాగిన్ పేజీ.",
    suggestedActionsEn: ["Enter your credentials", "Switch to Register"],
    suggestedActionsTe: ["మీ వివరాలు నమోదు చేయండి", "రిజిస్ట్రేషన్‌కు మారండి"]
  },
  {
    path: "/auth/register",
    titleEn: "Register",
    titleTe: "నమోదు",
    role: "public",
    keywordsEn: ["register", "sign up", "create account", "new account"],
    keywordsTe: ["నమోదు", "రిజిస్టర్", "కొత్త ఖాతా"],
    descriptionEn: "Create a new AgroSmart AI farmer or consumer account.",
    descriptionTe: "కొత్త అగ్రోస్మార్ట్ ఏఐ రైతు లేదా కొనుగోలుదారు ఖాతాను సృష్టించండి.",
    suggestedActionsEn: ["Choose your role", "Verify email OTP"],
    suggestedActionsTe: ["మీ పాత్రను ఎంచుకోండి", "ఈమెయిల్ ఓటీపీ ధృవీకరించండి"]
  }
];

export function findRouteByQuery(
  rawQuery: string,
  userRole?: string
): RouteEntry | null {
  if (!rawQuery) return null;
  const q = rawQuery.toLowerCase().trim();

  // 1. Direct path check
  const exactPath = ROUTE_REGISTRY.find((r) => r.path === q);
  if (exactPath) return exactPath;

  // 2. Exact Title match
  for (const entry of ROUTE_REGISTRY) {
    if (
      entry.titleEn.toLowerCase() === q ||
      entry.titleTe === q ||
      entry.titleTe.toLowerCase() === q
    ) {
      return entry;
    }
  }

  // 3. Keyword matching (scored by specificity)
  let bestMatch: RouteEntry | null = null;
  let highestScore = 0;

  for (const entry of ROUTE_REGISTRY) {
    // If user is a farmer, favor farmer routes, etc.
    let roleMultiplier = 1.0;
    if (userRole && entry.role === userRole) {
      roleMultiplier = 1.25;
    }

    let score = 0;

    for (const kw of entry.keywordsEn) {
      if (q.includes(kw)) {
        score = Math.max(score, (kw.length * 2) * roleMultiplier);
      }
    }

    for (const kw of entry.keywordsTe) {
      if (q.includes(kw)) {
        score = Math.max(score, (kw.length * 3) * roleMultiplier);
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestMatch = entry;
    }
  }

  return highestScore > 0 ? bestMatch : null;
}
