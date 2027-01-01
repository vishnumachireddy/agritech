export interface FarmerCropListing {
  id?: string;
  farmer_id: string;
  farmer_name?: string;
  name?: string;
  crop_name?: string;
  crop_type?: string;
  variety?: string;
  description?: string;
  price?: number;
  expected_price?: number;
  quantity?: number;
  available_quantity?: number;
  unit?: string;
  grade?: string;
  status?: string;
  production_status?: string;
  location?: string;
  region?: string;
  harvest_date?: string;
  expected_harvest_date?: string;
  created_at?: string;
}

export interface FarmerProfileRecord {
  id: string;
  full_name: string;
  farm_name: string | null;
  region: string | null;
  state: string | null;
  district: string | null;
  primary_crop: string | null;
  secondary_crop: string | null;
  crop_names: string[];
  land_area: number | null;
  total_yield: number | null;
  monthly_production: number | null;
  expected_price: number | null;
  water_availability: string | null;
  farming_type: string | null;
  harvest_cycle: string | null;
  irrigation_type: string | null;
  soil_type: string | null;
  years_of_experience: number | null;
  avatar_url: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string | null;
  listings: FarmerCropListing[];
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function toStringOrNull(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function splitCropText(val: unknown): string[] {
  if (typeof val !== "string") return [];
  return val
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function formatFarmerLocation(farmer: Pick<FarmerProfileRecord, "region" | "district" | "state">): string {
  if (farmer.region && farmer.region.trim()) return farmer.region.trim();
  const parts = [farmer.district, farmer.state].filter((p): p is string => Boolean(p && p.trim()));
  return parts.length > 0 ? parts.join(", ") : "Location not specified";
}

export function mergeFarmerProfiles(
  profiles: any[] | null | undefined,
  details: any[] | null | undefined,
  crops: any[] | null | undefined
): FarmerProfileRecord[] {
  const safeProfiles = Array.isArray(profiles) ? profiles : [];
  const safeDetails = Array.isArray(details) ? details : [];
  const safeCrops = Array.isArray(crops) ? crops : [];

  const detailsMap = new Map<string, any>();
  for (const d of safeDetails) {
    const uid = d?.user_id || d?.farmer_id;
    if (uid && !detailsMap.has(String(uid))) {
      detailsMap.set(String(uid), d);
    }
  }

  const cropsByFarmer = new Map<string, FarmerCropListing[]>();
  for (const c of safeCrops) {
    const fid = c?.farmer_id;
    if (!fid) continue;
    const key = String(fid);
    const list = cropsByFarmer.get(key) || [];
    list.push(c as FarmerCropListing);
    cropsByFarmer.set(key, list);
  }

  const merged: FarmerProfileRecord[] = [];
  const seenIds = new Set<string>();

  for (const p of safeProfiles) {
    if (!p?.id) continue;
    const id = String(p.id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const d = detailsMap.get(id) || {};
    const listings = cropsByFarmer.get(id) || [];

    const primaryCrop =
      toStringOrNull(p.primary_crop) ||
      toStringOrNull(d.primary_crop) ||
      splitCropText(p.primary_crops)[0] ||
      null;
    const secondaryCrop =
      toStringOrNull(p.secondary_crop) ||
      toStringOrNull(d.secondary_crop) ||
      null;

    const cropSet = new Map<string, string>();
    const addCrop = (name: unknown) => {
      const s = toStringOrNull(name);
      if (!s) return;
      const lower = s.toLowerCase();
      if (lower === "none" || lower === "n/a") return;
      if (!cropSet.has(lower)) cropSet.set(lower, s);
    };

    for (const part of splitCropText(p.primary_crops)) addCrop(part);
    addCrop(primaryCrop);
    addCrop(secondaryCrop);
    for (const listing of listings) {
      addCrop(listing.name || listing.crop_name || listing.crop_type);
    }

    const region = toStringOrNull(p.region) || toStringOrNull(d.region) || null;
    const district = toStringOrNull(p.district) || null;
    const state = toStringOrNull(p.state) || null;

    merged.push({
      id,
      full_name: toStringOrNull(p.full_name) || "Registered farmer",
      farm_name: toStringOrNull(p.farm_name),
      region,
      state,
      district,
      primary_crop: primaryCrop,
      secondary_crop: secondaryCrop,
      crop_names: Array.from(cropSet.values()),
      land_area: toNumberOrNull(p.land_area) ?? toNumberOrNull(p.total_land_area) ?? toNumberOrNull(d.land_area),
      total_yield: toNumberOrNull(p.total_yield) ?? toNumberOrNull(d.total_yield),
      monthly_production: toNumberOrNull(p.monthly_production) ?? toNumberOrNull(d.monthly_production),
      expected_price: toNumberOrNull(p.expected_price) ?? toNumberOrNull(d.expected_price),
      water_availability: toStringOrNull(p.water_availability) || toStringOrNull(d.water_availability),
      farming_type: toStringOrNull(p.farming_type) || toStringOrNull(d.farming_type),
      harvest_cycle: toStringOrNull(p.harvest_cycle) || toStringOrNull(d.harvest_cycle),
      irrigation_type: toStringOrNull(p.irrigation_type),
      soil_type: toStringOrNull(p.soil_type),
      years_of_experience: toNumberOrNull(p.years_of_experience),
      avatar_url: toStringOrNull(p.avatar_url),
      latitude: typeof d.latitude === "number" ? d.latitude : (typeof p.latitude === "number" ? p.latitude : null),
      longitude: typeof d.longitude === "number" ? d.longitude : (typeof p.longitude === "number" ? p.longitude : null),
      created_at: toStringOrNull(p.created_at),
      listings,
    });
  }

  return merged.sort((a, b) => {
    const aHas = a.listings.length > 0 || a.crop_names.length > 0 ? 1 : 0;
    const bHas = b.listings.length > 0 || b.crop_names.length > 0 ? 1 : 0;
    if (bHas !== aHas) return bHas - aHas;
    if (b.listings.length !== a.listings.length) return b.listings.length - a.listings.length;
    return a.full_name.localeCompare(b.full_name);
  });
}

export function getFarmerInitials(name: string): string {
  const parts = (name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "F";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
