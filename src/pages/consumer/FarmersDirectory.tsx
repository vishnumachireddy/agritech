import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { MapPin, Wheat, Ruler, Package, IndianRupee, Droplets, ChevronRight } from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import {
  formatFarmerLocation,
  getFarmerInitials,
  mergeFarmerProfiles,
  type FarmerCropListing,
  type FarmerProfileRecord,
} from "@/lib/farmers";
import { FarmerProfileDialog } from "@/components/consumer/FarmerProfileDialog";
import OrderModal from "@/components/marketplace/OrderModal";
import type { MarketCrop } from "@/components/marketplace/CropCard";
import { contextService } from "@/services/voice/ContextService";

const FarmersDirectory = () => {
  const { user } = useAuth();
  const [farmers, setFarmers] = useState<FarmerProfileRecord[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedFarmer, setSelectedFarmer] = useState<FarmerProfileRecord | null>(null);
  const [orderItem, setOrderItem] = useState<MarketCrop | null>(null);

  const fetchFarmers = useCallback(async () => {
    try {
      const [profilesRes, detailsRes, cropsRes] = await Promise.all([
        supabase.rpc("get_public_farmer_profiles"),
        supabase.from("farmer_details").select("*"),
        supabase.from("crops").select("*"),
      ]);
      const merged = mergeFarmerProfiles(
        Array.isArray(profilesRes.data) ? profilesRes.data : [],
        Array.isArray(detailsRes.data) ? detailsRes.data : [],
        Array.isArray(cropsRes.data) ? cropsRes.data : []
      );
      setFarmers(merged);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFarmers();
    const channel = supabase
      .channel("farmers-directory-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => fetchFarmers())
      .on("postgres_changes", { event: "*", schema: "public", table: "farmer_details" }, () => fetchFarmers())
      .on("postgres_changes", { event: "*", schema: "public", table: "crops" }, () => fetchFarmers())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchFarmers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return farmers;
    return farmers.filter(
      (f) =>
        f.full_name.toLowerCase().includes(q) ||
        (f.region || "").toLowerCase().includes(q) ||
        (f.district || "").toLowerCase().includes(q) ||
        (f.state || "").toLowerCase().includes(q) ||
        f.crop_names.some((c) => c.toLowerCase().includes(q))
    );
  }, [farmers, search]);

  useEffect(() => {
    contextService.setScreenData("farmersDirectory", {
      allRecords: farmers,
      visibleRecords: filtered,
      searchQuery: search,
      availableActions: ["search_farmers", "view_crop_details", "view_farmer_profile"],
    });
  }, [farmers, filtered, search]);

  const handleOrderListing = (listing: FarmerCropListing, farmer: FarmerProfileRecord) => {
    const marketCrop: MarketCrop & { id?: string } = {
      id: listing.id,
      farmer_id: farmer.id,
      farmer_name: farmer.full_name,
      region: listing.location || listing.region || farmer.region,
      crop_name: listing.name || listing.crop_name || listing.crop_type || "Produce",
      total_yield: Number(listing.available_quantity ?? listing.quantity ?? 0),
      expected_price: Number(listing.price ?? listing.expected_price ?? 0),
      farming_type: farmer.farming_type || "Not specified",
      latitude: farmer.latitude,
      longitude: farmer.longitude,
      demand_level: "stable",
      distance_km: null,
    };
    setSelectedFarmer(null);
    setOrderItem(marketCrop);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-display font-medium tracking-tight text-foreground">
          Registered farmers
        </h1>
        <p className="text-muted-foreground text-xs sm:text-sm mt-1">
          Browse all registered farmers, their crops, and select any card to open the full profile.
        </p>
      </div>

      <Input
        placeholder="Search by name, crop, or region..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search farmers"
        className="w-full max-w-md h-10 text-xs sm:text-sm"
      />

      {loading ? (
        <div className="py-12 flex justify-center">
          <AgriLoader variant="basket" size="lg" layout="stack" label="Loading registered farmers..." />
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {farmers.length === 0 ? "No farmers have registered yet." : "No farmers match your search."}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFarmer(f)}
              className="text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full border-border shadow-none hover:bg-muted/30 transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-medium text-foreground shrink-0">
                        {getFarmerInitials(f.full_name)}
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-base font-medium truncate">{f.full_name}</CardTitle>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                          <span className="truncate">{formatFarmerLocation(f)}</span>
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-1" strokeWidth={1.5} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-1 text-muted-foreground shrink-0">
                      <Wheat className="w-3.5 h-3.5" strokeWidth={1.5} /> Crops
                    </span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {f.crop_names.length > 0 ? (
                        f.crop_names.slice(0, 3).map((crop) => (
                          <Badge key={crop} variant="secondary" className="text-[10px] font-normal">
                            {crop}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Not specified</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Ruler className="w-3.5 h-3.5" strokeWidth={1.5} /> Land area
                    </span>
                    <span className="tabular-nums">
                      {f.land_area !== null ? `${f.land_area} acres` : "Not specified"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Package className="w-3.5 h-3.5" strokeWidth={1.5} /> Total yield
                    </span>
                    <span className="tabular-nums">
                      {f.total_yield !== null ? `${f.total_yield.toLocaleString("en-IN")} kg` : "Not specified"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <IndianRupee className="w-3.5 h-3.5" strokeWidth={1.5} /> Price/kg
                    </span>
                    <span className="font-medium text-foreground tabular-nums">
                      {f.expected_price !== null ? `₹${f.expected_price}` : "Not specified"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Droplets className="w-3.5 h-3.5" strokeWidth={1.5} /> Water
                    </span>
                    <Badge variant="outline" className="text-[10px] font-normal">
                      {f.water_availability || "Not specified"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-border">
                    <span className="text-muted-foreground">Farming type</span>
                    <span className="font-medium text-foreground">{f.farming_type || "Not specified"}</span>
                  </div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>
      )}

      <FarmerProfileDialog
        farmer={selectedFarmer}
        onClose={() => setSelectedFarmer(null)}
        onOrderListing={handleOrderListing}
      />

      <OrderModal
        item={orderItem}
        mode="buy"
        userId={user?.id}
        onClose={() => setOrderItem(null)}
      />
    </div>
  );
};

export default FarmersDirectory;
