// Universal Live Module Data & Follow-Up Resolver for AgroSmart AI
// Reads strictly from live ContextService state (always updated on mount, tab switch, filter, search, CRUD)
// and authorized backend fetches via ActionRegistry. NEVER invents sample records or static counts.

import { contextService } from "./ContextService";
import { conversationState } from "./ConversationState";
import { parseCropHint, parseOrdinal } from "./LanguageService";
import type { IntentClassification } from "./IntentClassifier";
import type { ResolvedIntent } from "./IntentResolver";

function recordName(r: any): string {
  return String(
    r?.name ||
      r?.crop_name ||
      r?.crop ||
      r?.buyer_name ||
      r?.consumer_name ||
      r?.provider_name ||
      r?.title ||
      r?.scheme_name ||
      r?.full_name ||
      r?.booking_id ||
      r?.id ||
      "Record"
  );
}

function recordPrice(r: any): number | null {
  for (const k of ["price", "target_price", "price_per_kg", "rate_per_acre", "total_price", "estimated_cost"]) {
    const v = Number(r?.[k]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return null;
}

function summarizeItemShort(r: any): string {
  const parts = [recordName(r)];
  if (r?.status || r?.demand_status) parts.push(`status ${r.status || r.demand_status}`);
  if (r?.price !== undefined && Number(r.price) > 0) parts.push(`₹${r.price}/${r.unit || "kg"}`);
  else if (r?.rate_per_acre !== undefined) parts.push(`₹${r.rate_per_acre}/acre`);
  else if (r?.total_price !== undefined) parts.push(`₹${r.total_price}`);
  if (r?.region || r?.service_region) parts.push(String(r.region || r.service_region));
  if (r?.crop && r.name) parts.push(`crop ${r.crop}`);
  if (r?.yield !== undefined && Number(r.yield) > 0) parts.push(`${r.yield} kg`);
  if (r?.total_quantity !== undefined) parts.push(`req ${r.total_quantity} ${r.bulk_orders?.unit || r.unit || "kg"}`);
  if (r?.shortage !== undefined) parts.push(r.shortage ? "shortage" : "sufficient");
  return parts.join(", ");
}

function getFreshRecordsForCurrentModule(pathname: string): { label: string; records: any[]; moduleKey: string | null } | null {
  const key = contextService.getActiveModuleKey(pathname);
  if (!key) return null;
  const d = contextService.getScreenData<any>(key);
  if (!d) return null;

  if (key === "demandSupply") {
    const tab = d.activeTab || "production";
    if (tab === "buyers" && Array.isArray(d.buyers)) return { label: "bulk buyers", records: d.buyers, moduleKey: key };
    if (tab === "market_demand" && Array.isArray(d.marketDemands)) return { label: "market demands", records: d.marketDemands, moduleKey: key };
    if (tab === "regions" && Array.isArray(d.regions)) return { label: "regions", records: d.regions, moduleKey: key };
    const prod = Array.isArray(d.productionBatches) ? d.productionBatches : Array.isArray(d.allRecords) ? d.allRecords : [];
    return { label: "production batches", records: prod, moduleKey: key };
  }
  if (Array.isArray(d.visibleRecords) && d.visibleRecords.length > 0) {
    return { label: key, records: d.visibleRecords, moduleKey: key };
  }
  if (Array.isArray(d.allRecords)) {
    return { label: key, records: d.allRecords, moduleKey: key };
  }
  if (Array.isArray(d.bookings)) {
    return { label: "bookings", records: d.bookings, moduleKey: key };
  }
  if (Array.isArray(d.contracts)) {
    return { label: "bulk contracts", records: d.contracts, moduleKey: key };
  }
  return null;
}

export function resolveFollowUp(
  text: string,
  lower: string,
  lang: "en" | "te",
  currentPath: string,
  cls: IntentClassification
): ResolvedIntent | null {
  // 1. "Explain that in Telugu" / "Say that in English"
  if (cls.isLanguageRephrase) {
    const targetLang = cls.isLanguageRephrase;
    conversationState.setLanguageLock(targetLang);
    const prev = targetLang === "te" ? conversationState.lastReplyTe : conversationState.lastReplyEn;
    if (prev) {
      return {
        type: "control_repeat",
        effectiveLanguage: targetLang,
        spokenResponseEn: conversationState.lastReplyEn || prev,
        spokenResponseTe: conversationState.lastReplyTe || prev,
      };
    }
    const expl = contextService.buildPageExplanation(currentPath, targetLang);
    return {
      type: "explain_page",
      effectiveLanguage: targetLang,
      spokenResponseEn: contextService.buildPageExplanation(currentPath, "en"),
      spokenResponseTe: contextService.buildPageExplanation(currentPath, "te"),
      executedData: { fallbackExplanation: expl },
    };
  }

  // Always prefer fresh records from the currently mounted module if newer than conversationState!
  const currentKey = contextService.getActiveModuleKey(currentPath);
  const currentUpdatedAt = currentKey ? contextService.getScreenDataUpdatedAt(currentKey) || 0 : 0;
  let records = conversationState.lastRecords;
  let label = conversationState.lastDatasetLabel || "records";

  const fresh = getFreshRecordsForCurrentModule(currentPath);
  if (fresh && (records.length === 0 || (currentKey === conversationState.lastModuleKey && currentUpdatedAt >= conversationState.lastUpdatedAt))) {
    records = fresh.records;
    label = fresh.label;
  } else if (records.length === 0 && conversationState.lastCrops.length > 0) {
    records = conversationState.lastCrops;
    label = "crops";
  } else if (records.length === 0 && conversationState.lastBookings.length > 0) {
    records = conversationState.lastBookings;
    label = "bookings";
  } else if (records.length === 0 && conversationState.lastOrders.length > 0) {
    records = conversationState.lastOrders;
    label = "orders";
  } else if (records.length === 0 && conversationState.lastDroneProviders.length > 0) {
    records = conversationState.lastDroneProviders;
    label = "operators";
  }

  if (records.length === 0) return null;

  // 2. "How many are there?"
  if (cls.isCountQuery) {
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `There ${records.length === 1 ? "is" : "are"} ${records.length} ${label} in the current live dataset.`,
      spokenResponseTe: `ప్రస్తుత లైవ్ డేటాలో మొత్తం ${records.length} ${label} ఉన్నాయి.`,
    };
  }

  // 3. "Tell me their names" / "who are they"
  if (cls.isListQuery || /names|who are|పేర్లు/.test(lower + text)) {
    const names = records.slice(0, 20).map((r) => recordName(r)).join(", ");
    const extra = records.length > 20 ? ` and ${records.length - 20} more` : "";
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `${label} (${records.length}): ${names}${extra}.`,
      spokenResponseTe: `${label} (${records.length}): ${names}${records.length > 20 ? ` మరియు మరో ${records.length - 20}` : ""}.`,
    };
  }

  // 4. "What is the highest / lowest price?"
  if (/\b(highest|max|best|most expensive|lowest|min|cheapest)\b/i.test(lower) || /అత్యధిక|అత్యల్ప|తక్కువ ధర|ఎక్కువ ధర/.test(text)) {
    const priced = records.map((r) => ({ r, p: recordPrice(r) })).filter((x) => x.p !== null) as Array<{ r: any; p: number }>;
    if (priced.length === 0) {
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: `None of the current ${records.length} ${label} include a numeric price field.`,
        spokenResponseTe: `ప్రస్తుత ${records.length} ${label} రికార్డులలో ధర వివరాలు లేవు.`,
      };
    }
    const wantLow = /\b(lowest|min|cheapest)\b/i.test(lower) || /అత్యల్ప|తక్కువ/.test(text);
    priced.sort((a, b) => (wantLow ? a.p - b.p : b.p - a.p));
    const top = priced[0];
    conversationState.selectedEntity = { type: label, item: top.r, index: 0 };
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `${wantLow ? "Lowest" : "Highest"} priced in ${label}: ${summarizeItemShort(top.r)} (₹${top.p}).`,
      spokenResponseTe: `${label} లో ${wantLow ? "అత్యల్ప" : "అత్యధిక"} ధర: ${summarizeItemShort(top.r)} (₹${top.p}).`,
    };
  }

  // 5. "Show me pending/confirmed/accepted/rejected/completed/open ones"
  const statusMatch = lower.match(/\b(pending|confirmed|accepted|scheduled|active|packed|completed|delivered|rejected|cancelled|canceled|open)\b/i);
  if (statusMatch) {
    const target = statusMatch[1].toLowerCase();
    const matched = records.filter((r) => {
      const s = String(r?.status || r?.demand_status || r?.production_status || "").toLowerCase();
      if (target === "confirmed") return ["accepted", "scheduled", "confirmed"].includes(s);
      if (target === "cancelled" || target === "canceled" || target === "rejected") return ["rejected", "cancelled", "canceled"].includes(s);
      if (target === "completed" || target === "delivered") return ["completed", "delivered", "fulfilled", "harvested"].includes(s);
      return s === target;
    });
    const listText = matched.slice(0, 12).map(summarizeItemShort).join("; ");
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn:
        matched.length === 0
          ? `There are 0 ${target} items among the ${records.length} ${label}.`
          : `Found ${matched.length} ${target} item${matched.length > 1 ? "s" : ""} out of ${records.length} ${label}: ${listText}.`,
      spokenResponseTe:
        matched.length === 0
          ? `మొత్తం ${records.length} ${label} లో ${target} స్థితిలో ఉన్నవి ఏవీ లేవు.`
          : `మొత్తం ${records.length} ${label} లో ${matched.length} ${target} స్థితిలో ఉన్నాయి: ${listText}.`,
    };
  }

  // 6. Ordinal or "this one" / "its status"
  const ord = parseOrdinal(text);
  const selected =
    ord !== null
      ? records[ord === -1 ? records.length - 1 : ord]
      : conversationState.selectedEntity?.item || records[0];
  if (selected) {
    conversationState.selectedEntity = { type: label, item: selected };
    const st = selected.status || selected.demand_status || selected.production_status || "";
    const reason = selected.rejection_reason || selected.cancellation_reason;
    const detail = summarizeItemShort(selected) + (reason ? `, reason: ${reason}` : "");
    if (lower.includes("status") || text.includes("స్థితి") || text.includes("స్టేటస్")) {
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: st
          ? `The status of ${recordName(selected)} is ${st}${reason ? ` (reason: ${reason})` : ""}.`
          : `No status field is recorded for ${recordName(selected)}. Details: ${detail}.`,
        spokenResponseTe: st
          ? `${recordName(selected)} స్థితి: ${st}${reason ? ` (కారణం: ${reason})` : ""}.`
          : `${recordName(selected)} వివరాలు: ${detail}.`,
      };
    }
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `Details: ${detail}.`,
      spokenResponseTe: `వివరాలు: ${detail}.`,
    };
  }

  return null;
}

export function resolveModuleLiveQuery(
  text: string,
  lower: string,
  lang: "en" | "te",
  currentPath: string,
  cls: IntentClassification
): ResolvedIntent | null {
  const cropHint = parseCropHint(text);

  // --- DEMAND & SUPPLY (Buyers, Market Demand, Regions/Shortages, Production Availability) ---
  if (cls.targetDomain === "demand_supply") {
    const d = contextService.getScreenData<any>("demandSupply");
    if (!d) return null;

    const prod: any[] = Array.isArray(d.productionBatches) ? d.productionBatches : Array.isArray(d.allRecords) ? d.allRecords : [];
    const demands: any[] = Array.isArray(d.marketDemands) ? d.marketDemands : [];
    const regions: any[] = Array.isArray(d.regions) ? d.regions : [];
    const buyers: any[] = Array.isArray(d.buyers) ? d.buyers : [];

    if (d.isLoading && prod.length === 0 && demands.length === 0 && regions.length === 0 && buyers.length === 0) {
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: "Demand & Supply live data is still loading from the server. Please ask again in a moment.",
        spokenResponseTe: "డిమాండ్ & సరఫరా లైవ్ డేటా ఇంకా సర్వర్ నుండి లోడ్ అవుతోంది. దయచేసి కొద్ది క్షణాల్లో మళ్లీ అడగండి.",
      };
    }

    // Buyers sub-query
    const asksBuyers =
      /\b(buyer|buyers|purchaser|purchasers)\b/i.test(lower) ||
      /(బయ్యర్|కొనుగోలుదారు)/.test(text) ||
      (d.activeTab === "buyers" && !/\b(market demand|regions?|shortage|production)\b/i.test(lower));

    if (asksBuyers) {
      const list = cropHint
        ? buyers.filter((b) => String(b.crop || "").toLowerCase().includes(cropHint.toLowerCase()))
        : buyers;
      conversationState.recordDataset("buyers", "bulk buyers", list, "demandSupply");
      if (list.length === 0) {
        return {
          type: "query_farmers",
          effectiveLanguage: lang,
          spokenResponseEn: cropHint
            ? `No bulk buyers/producers matching ${cropHint} are currently listed on Demand & Supply.`
            : "There are 0 bulk buyer/producer records currently available on Demand & Supply.",
          spokenResponseTe: cropHint
            ? `డిమాండ్ & సరఫరాలో ${cropHint} కోసం బల్క్ కొనుగోలుదారులు ఎవరూ లేరు.`
            : "డిమాండ్ & సరఫరాలో ప్రస్తుతం బల్క్ కొనుగోలుదారుల రికార్డులు ఏవీ లేవు.",
        };
      }
      if (/\b(highest|max|best)\b/i.test(lower) && /\bprice\b/i.test(lower)) {
        const sorted = [...list].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        const top = sorted[0];
        return {
          type: "query_farmers",
          effectiveLanguage: lang,
          spokenResponseEn: `Highest target price among ${list.length} buyer/producer record(s) is ${top.name} (${top.region}) for ${top.crop} at ₹${top.price}/kg (${top.yield} kg).`,
          spokenResponseTe: `మొత్తం ${list.length} కొనుగోలుదారులలో అత్యధిక ధర: ${top.name} (${top.region}), పంట ${top.crop}, ధర ₹${top.price}/kg (${top.yield} kg).`,
        };
      }
      const details = list
        .slice(0, 15)
        .map((b, i) => `${i + 1}. ${b.name} (${b.region}, ${b.crop}, ₹${b.price}/kg, ${b.yield} kg${b.status ? `, ${b.status}` : ""})`)
        .join("; ");
      return {
        type: "query_farmers",
        effectiveLanguage: lang,
        spokenResponseEn: `There ${list.length === 1 ? "is" : "are"} ${list.length} buyer/producer record${list.length !== 1 ? "s" : ""} on Demand & Supply: ${details}${list.length > 15 ? ` and ${list.length - 15} more` : ""}.`,
        spokenResponseTe: `డిమాండ్ & సరఫరాలో మొత్తం ${list.length} బల్క్ కొనుగోలుదారులు/రైతులు ఉన్నారు: ${details}.`,
      };
    }

    // Regions / Shortage sub-query
    const asksRegions =
      /\b(region|regions|shortage|shortages|high demand region)\b/i.test(lower) ||
      /(ప్రాంతాలు|కొరత|అధిక డిమాండ్ ప్రాంతాలు)/.test(text) ||
      (d.activeTab === "regions" && !/\b(market demand|production|buyer)\b/i.test(lower));

    if (asksRegions) {
      const wantShortageOnly = /\bshortage|shortages\b/i.test(lower) || /కొరత/.test(text);
      const list = wantShortageOnly ? regions.filter((r) => r.shortage) : regions;
      conversationState.recordDataset("regions", wantShortageOnly ? "shortage regions" : "regions", list, "demandSupply");
      if (list.length === 0) {
        return {
          type: "explain_page",
          effectiveLanguage: lang,
          spokenResponseEn: wantShortageOnly
            ? `None of the ${regions.length} regions currently show a supply shortage.`
            : "No regional demand records are currently available.",
          spokenResponseTe: wantShortageOnly
            ? `మొత్తం ${regions.length} ప్రాంతాలలో ప్రస్తుతం ఎక్కడా సరఫరా కొరత లేదు.`
            : "ప్రస్తుతం ప్రాంతీయ డిమాండ్ వివరాలు అందుబాటులో లేవు.",
        };
      }
      const details = list
        .map((r, i) => `${i + 1}. ${r.name} (demand ${r.demand}, shortage: ${r.shortage ? "YES" : "NO"}, potential ${r.potential}, ${r.farmerCount} farmers)`)
        .join("; ");
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: `${wantShortageOnly ? `${list.length} shortage region(s) out of ${regions.length}` : `${list.length} region(s)`}: ${details}.`,
        spokenResponseTe: `${wantShortageOnly ? `మొత్తం ${regions.length} ప్రాంతాలలో ${list.length} కొరత ఉన్నవి` : `మొత్తం ${list.length} ప్రాంతాలు`}: ${details}.`,
      };
    }

    // Market Demand sub-query
    const asksMarketDemand =
      /\b(market demand|open demand|demand)\b/i.test(lower) ||
      /మార్కెట్ డిమాండ్|డిమాండ్/.test(text) ||
      d.activeTab === "market_demand";

    if (asksMarketDemand && !/\bproduction\b/i.test(lower)) {
      const list = cropHint
        ? demands.filter((m) => String(m.crop_name || "").toLowerCase().includes(cropHint.toLowerCase()))
        : demands;
      conversationState.recordDataset("demand_supply", "market demands", list, "demandSupply");
      if (list.length === 0) {
        return {
          type: "explain_page",
          effectiveLanguage: lang,
          spokenResponseEn: "There are currently 0 open market demand entries displayed on Demand & Supply.",
          spokenResponseTe: "డిమాండ్ & సరఫరాలో ప్రస్తుతం మార్కెట్ డిమాండ్ ఎంట్రీలు ఏవీ లేవు.",
        };
      }
      const details = list
        .slice(0, 12)
        .map((m, i) => {
          const unit = m.bulk_orders?.unit || m.unit || "kg";
          const committed = Number(m.total_committed ?? m.fulfilled_quantity ?? 0);
          const rem = Math.max(0, Number(m.total_quantity || 0) - committed);
          return `${i + 1}. ${m.crop_name} (${m.region}, required ${m.total_quantity} ${unit}, committed ${committed}, remaining ${rem}, status ${m.demand_status})`;
        })
        .join("; ");
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: `Found ${list.length} market demand record${list.length !== 1 ? "s" : ""}: ${details}.`,
        spokenResponseTe: `మొత్తం ${list.length} మార్కెట్ డిమాండ్ రికార్డులు ఉన్నాయి: ${details}.`,
      };
    }

    // Production availability sub-query
    if (/\b(production|batch|batches|availability)\b/i.test(lower) || /ఉత్పత్తి/.test(text) || d.activeTab === "production") {
      conversationState.recordDataset("demand_supply", "production batches", prod, "demandSupply");
      if (prod.length === 0) {
        return {
          type: "explain_page",
          effectiveLanguage: lang,
          spokenResponseEn: "You currently have 0 production batches published on Demand & Supply.",
          spokenResponseTe: "ప్రస్తుతం మీ ఉత్పత్తి బ్యాచ్‌లు ఏవీ ప్రచురించబడలేదు.",
        };
      }
      const details = prod.slice(0, 12).map((p, i) => `${i + 1}. ${summarizeItemShort(p)}`).join("; ");
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: `You have ${prod.length} production batch${prod.length !== 1 ? "es" : ""}: ${details}.`,
        spokenResponseTe: `మీకు మొత్తం ${prod.length} ఉత్పత్తి బ్యాచ్‌లు ఉన్నాయి: ${details}.`,
      };
    }
  }

  // --- DASHBOARD (Stats, notifications, alerts, revenue, recent activity, production) ---
  if (cls.targetDomain === "dashboard" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getFreshScreenData<any>("dashboard", 15 * 60 * 1000);
    if (!d) return null;
    const asksNotifs = /\b(notification|notifications|alert|alerts|recent activity|activity)\b/i.test(lower) || /నోటిఫికేషన్|హెచ్చరిక/.test(text);
    if (asksNotifs && Array.isArray(d.notifications)) {
      const unread = d.notifications.filter((n: any) => !n.read).length;
      const titles = d.notifications.slice(0, 5).map((n: any) => n.title).join("; ");
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn:
          d.notifications.length === 0
            ? "You have 0 notifications right now."
            : `You have ${d.notifications.length} notification(s) (${unread} unread): ${titles}.`,
        spokenResponseTe:
          d.notifications.length === 0
            ? "ప్రస్తుతం మీకు నోటిఫికేషన్లు ఏవీ లేవు."
            : `మీకు ${d.notifications.length} నోటిఫికేషన్లు ఉన్నాయి (${unread} చదవనివి): ${titles}.`,
      };
    }
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: contextService.buildPageExplanation("/farmer/dashboard", "en"),
      spokenResponseTe: contextService.buildPageExplanation("/farmer/dashboard", "te"),
    };
  }

  // --- REGIONAL INSIGHTS ---
  if (cls.targetDomain === "regional_insights" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("regionalInsights");
    if (!d) return null;
    if (d.isLoading && !d.topCrop && !d.bestProfit) {
      return {
        type: "explain_page",
        effectiveLanguage: lang,
        spokenResponseEn: `Regional Insights for ${d.region} is still loading live data. Please ask again in a moment.`,
        spokenResponseTe: `${d.region} ప్రాంతీయ సమాచారం ఇంకా లోడ్ అవుతోంది. దయచేసి కొద్ది క్షణాల్లో మళ్లీ అడగండి.`,
      };
    }
    const sowing = Array.isArray(d.sowingData) ? d.sowingData.map((s: any) => `${s.name} ${s.value}%`).join(", ") : "";
    const profit = Array.isArray(d.profitData) ? d.profitData.map((p: any) => `${p.name} ₹${p.value}/kg`).join(", ") : "";
    conversationState.recordDataset("regional_insights", "regional crops", d.profitData || d.sowingData || [], "regionalInsights");
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `Regional Insights for ${d.region} (${d.season || "current"} season, source: ${d.dataSource || "live"}): top crop is ${d.topCrop || "unavailable"}, best profit crop is ${d.bestProfit || "unavailable"}.${sowing ? ` Sowing mix: ${sowing}.` : ""}${profit ? ` Average prices: ${profit}.` : ""}`,
      spokenResponseTe: `ప్రాంతీయ సమాచారం (${d.region}, సీజన్ ${d.season || "ప్రస్తుతం"}, మూలం: ${d.dataSource || "live"}): ప్రధాన పంట ${d.topCrop || "అందుబాటులో లేదు"}, అత్యధిక లాభదాయక పంట ${d.bestProfit || "అందుబాటులో లేదు"}.${sowing ? ` విత్తే నిష్పత్తి: ${sowing}.` : ""}${profit ? ` సగటు ధరలు: ${profit}.` : ""}`,
    };
  }

  // --- IRRIGATION ---
  if (cls.targetDomain === "irrigation" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("irrigation");
    if (!d) return null;
    const sched = Array.isArray(d.dailySchedule)
      ? d.dailySchedule.map((s: any) => `${s.day}: ${s.completed}L/${s.scheduled}L`).join(", ")
      : "";
    const asksSched = /\b(schedule|schedules|history|previous|mon|tue|wed|thu|fri|sat|sun)\b/i.test(lower) || /షెడ్యూల్|గత/.test(text);
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: asksSched && sched
        ? `Your weekly irrigation schedule (completed/scheduled): ${sched}. Next irrigation: ${d.nextSchedule || "6:00 AM Tomorrow"}.`
        : `Smart Irrigation status: water availability ${d.waterAvailability}, soil moisture ${d.soilMoisture}%, recommended water ${d.recommendedWater} L per cycle, water savings ${d.waterSavings}%.${sched ? ` Weekly schedule: ${sched}.` : ""}`,
      spokenResponseTe: asksSched && sched
        ? `మీ వారపు నీటిపారుదల షెడ్యూల్ (పూర్తయినవి/షెడ్యూల్): ${sched}. తదుపరి సమయం: ${d.nextSchedule || "రేపు ఉదయం 6:00"}.`
        : `స్మార్ట్ నీటిపారుదల స్థితి: నీటి లభ్యత ${d.waterAvailability}, నేల తేమ ${d.soilMoisture}%, సిఫార్సు నీరు ${d.recommendedWater} లీటర్లు, నీటి ఆదా ${d.waterSavings}%.`,
    };
  }

  // --- AGRICHRONO (Planting date, sowing date, progress, growth stage, harvest date) ---
  if (cls.targetDomain === "agri_chrono" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getFreshScreenData<any>("agriChrono", 30 * 60 * 1000);
    if (!d) return null;
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `AgriChrono is tracking ${d.selectedCrop} (${d.region || "unspecified region"}): sown on ${d.sowingDate}, day ${d.daysElapsed ?? 0} of ${d.totalDurationDays ?? "N/A"} (${d.currentProgress ?? 0}% complete), current stage "${d.currentStage}", expected harvest ${d.expectedHarvestDate || "not calculated"}.`,
      spokenResponseTe: `అగ్రి క్రోనో టైమ్‌లైన్ — పంట: ${d.selectedCrop} (${d.region || "ప్రాంతం నమోదు కాలేదు"}), విత్తిన తేదీ: ${d.sowingDate}, ${d.totalDurationDays ?? "N/A"} రోజుల్లో ${d.daysElapsed ?? 0}వ రోజు (${d.currentProgress ?? 0}% పూర్తయింది), ప్రస్తుత దశ: ${d.currentStage}, అంచనా కోత తేదీ: ${d.expectedHarvestDate || "లెక్కించలేదు"}.`,
    };
  }

  // --- CROP GUIDANCE (Soil analysis, NPK, pH, profit estimation, market strategy, recommendation) ---
  if (cls.targetDomain === "crop_guidance" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getFreshScreenData<any>("cropGuidance", 20 * 60 * 1000);
    if (!d) return null;
    const f = d.form;
    const r = d.result;
    if (/\b(input|inputs|npk|soil|ph|season|district)\b/i.test(lower) && f && !r?.predicted_ph) {
      return {
        type: "query_crop_plan",
        effectiveLanguage: lang,
        spokenResponseEn: `Current Crop Guidance inputs (${d.activeTab || "recommendation"}): state ${f.state || "—"}, district ${f.district || "—"}, soil ${f.soil_type || "—"}, season ${f.season || "—"}, pH ${f.ph ?? "—"}, NPK ${f.nitrogen ?? "—"}/${f.phosphorus ?? "—"}/${f.potassium ?? "—"}, temp ${f.temperature ?? "—"}°C, humidity ${f.humidity ?? "—"}%, rainfall ${f.rainfall ?? "—"}mm.`,
        spokenResponseTe: `ప్రస్తుత పంట సలహా ఇన్‌పుట్‌లు (${d.activeTab || "recommendation"}): జిల్లా ${f.district || "—"}, నేల ${f.soil_type || "—"}, సీజన్ ${f.season || "—"}, pH ${f.ph ?? "—"}, NPK ${f.nitrogen ?? "—"}/${f.phosphorus ?? "—"}/${f.potassium ?? "—"}, ఉష్ణోగ్రత ${f.temperature ?? "—"}°C, తేమ ${f.humidity ?? "—"}%, వర్షపాతం ${f.rainfall ?? "—"}mm.`,
      };
    }
    if (r) {
      return {
        type: "query_crop_plan",
        effectiveLanguage: lang,
        spokenResponseEn: contextService.buildPageExplanation("/farmer/crop-guidance", "en"),
        spokenResponseTe: contextService.buildPageExplanation("/farmer/crop-guidance", "te"),
      };
    }
  }

  // --- FERTILIZER CHATBOT (Only when asking about last chat/reply, NOT a fresh advisory question) ---
  if (
    cls.targetDomain === "fertilizer" &&
    (/\b(last reply|last answer|last question|chat history|how many messages)\b/i.test(lower) || /చివరి సమాధానం|చివరి ప్రశ్న/.test(text))
  ) {
    const d = contextService.getScreenData<any>("fertilizer");
    if (!d) return null;
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `Fertilizer AI Advisor has ${d.messageCount ?? 0} message(s).${d.lastUserQuestion ? ` Last question: "${d.lastUserQuestion}".` : ""}${d.lastBotReply ? ` Latest advisor reply: ${String(d.lastBotReply).slice(0, 350)}` : ""}`,
      spokenResponseTe: `ఎరువుల AI సహాయకుడిలో ${d.messageCount ?? 0} సందేశాలు ఉన్నాయి.${d.lastBotReply ? ` చివరి సలహా: ${String(d.lastBotReply).slice(0, 350)}` : ""}`,
    };
  }

  // --- GOVERNMENT SCHEMES (Eligibility, categories, filtered count, details) ---
  if (cls.targetDomain === "govt_schemes" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("govtSchemes");
    if (!d || !Array.isArray(d.allRecords)) return null;
    const all = d.allRecords;
    const vis = Array.isArray(d.visibleRecords) ? d.visibleRecords : all;
    conversationState.recordDataset("schemes", "government schemes", vis, "govtSchemes");
    if (d.apiError && all.length === 0) {
      return {
        type: "query_schemes",
        effectiveLanguage: lang,
        spokenResponseEn: `Could not retrieve government schemes (${d.apiError}).`,
        spokenResponseTe: `ప్రభుత్వ పథకాలను పొందలేకపోయాను (${d.apiError}).`,
      };
    }
    const wantsElig = /\b(eligib\w*|benefits?|details?|about)\b/i.test(lower) || /అర్హత|ప్రయోజన|వివరాలు/.test(text);
    const listText = vis
      .slice(0, 12)
      .map((s: any, i: number) => `${i + 1}. ${s.title || s.name} (${s.category || "General"})${wantsElig && s.eligibility ? ` — eligibility: ${s.eligibility}` : wantsElig && s.description ? ` — ${String(s.description).slice(0, 110)}` : ""}`)
      .join("; ");
    return {
      type: "query_schemes",
      effectiveLanguage: lang,
      spokenResponseEn:
        vis.length === 0
          ? `0 schemes match your current filter out of ${all.length} total schemes.`
          : `Showing ${vis.length} of ${all.length} government scheme(s): ${listText}.`,
      spokenResponseTe:
        vis.length === 0
          ? `మొత్తం ${all.length} పథకాలలో ప్రస్తుత ఫిల్టర్‌కు ఏవీ సరిపోలలేదు.`
          : `మొత్తం ${all.length} ప్రభుత్వ పథకాలలో ${vis.length} కనిపిస్తున్నాయి: ${listText}.`,
      cardType: "schemes",
      cardData: vis,
    };
  }

  // --- TRACEABILITY ---
  if (cls.targetDomain === "traceability" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("traceability");
    if (!d?.selectedItem) return null;
    const t = d.selectedItem;
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `Traceability for ${t.crop_name}: farm ${t.farm_location || "N/A"}, sown ${t.sowing_date || "N/A"}, harvested ${t.harvest_date || "N/A"}, packaged ${t.packaging_date || "N/A"}, soil ${t.soil_type || "N/A"}, fertilizer ${t.fertilizer_used || "N/A"}, pesticide ${t.pesticide_used || "N/A"}, certification ${t.certification_type || "None"}.`,
      spokenResponseTe: `${t.crop_name} ట్రేసబిలిటీ వివరాలు: పొలం ${t.farm_location || "లేదు"}, విత్తిన తేదీ ${t.sowing_date || "లేదు"}, కోత ${t.harvest_date || "లేదు"}, ప్యాకింగ్ ${t.packaging_date || "లేదు"}, సర్టిఫికేషన్ ${t.certification_type || "లేదు"}.`,
    };
  }

  // --- DEMAND TRENDS ---
  if (cls.targetDomain === "demand_trends" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("demandTrends");
    if (!d) return null;
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: contextService.buildPageExplanation("/consumer/demand", "en"),
      spokenResponseTe: contextService.buildPageExplanation("/consumer/demand", "te"),
    };
  }

  // --- PROFILE ---
  if (cls.targetDomain === "profile" && (cls.isQuestion || cls.isAnalysisQuery)) {
    const d = contextService.getScreenData<any>("profile");
    if (!d) return null;
    return {
      type: "explain_page",
      effectiveLanguage: lang,
      spokenResponseEn: `Profile (${d.role}): ${d.fullName}, region ${d.region || "not set"}, crops ${d.primaryCrops || "not set"}, land area ${d.landArea || "not set"}, soil ${d.soilType || "not set"}, expected yield ${d.totalYield ?? "not set"}.`,
      spokenResponseTe: `ప్రొఫైల్ (${d.role}): ${d.fullName}, ప్రాంతం ${d.region || "లేదు"}, పంటలు ${d.primaryCrops || "లేదు"}, భూమి ${d.landArea || "లేదు"}, ఆశించిన దిగుబడి ${d.totalYield ?? "లేదు"}.`,
    };
  }

  // Avoid unused var warning
  void currentPath;
  return null;
}
