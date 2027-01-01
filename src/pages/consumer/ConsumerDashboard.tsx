import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  ChevronRight,
  MapPin,
  Package,
  Search,
  ShoppingCart,
  TrendingUp,
  Users,
  Wheat,
} from "lucide-react";
import { API_BASE } from "@/config";
import { apiFetch } from "@/lib/monitoring";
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

const ConsumerDashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({ products: 0, avgPrice: 0, farmers: 0, myOrders: 0 });
  const [farmers, setFarmers] = useState<FarmerProfileRecord[]>([]);
  const [search, setSearch] = useState("");
  const [selectedFarmer, setSelectedFarmer] = useState<FarmerProfileRecord | null>(null);
  const [orderItem, setOrderItem] = useState<MarketCrop | null>(null);
  const [loadingFarmers, setLoadingFarmers] = useState(true);
  const [profile, setProfile] = useState<{ full_name: string; region: string } | null>(null);
  const [loadError, setLoadError] = useState(false);

  const fetchData = useCallback(async () => {
    if (!user) return;

    try {
      if (user.full_name || user.region) {
        setProfile({ full_name: user.full_name || "Buyer", region: user.region || "All regions" });
      }

      const [profilesRes, detailsRes, cropsRes, ordersRes] = await Promise.allSettled([
        apiFetch<any[]>(`${API_BASE}/rpc/get_public_farmer_profiles`, { timeoutMs: 8000 }),
        apiFetch<any[]>(`${API_BASE}/farmer_details`, { timeoutMs: 8000 }),
        apiFetch<any[]>(`${API_BASE}/crops`, { timeoutMs: 8000 }),
        apiFetch<any[]>(`${API_BASE}/orders?consumer_id=${encodeURIComponent(user.id)}`, {
          requireAuth: true,
          timeoutMs: 8000,
        }),
      ]);

      const loadedProfiles = profilesRes.status === "fulfilled" && Array.isArray(profilesRes.value) ? profilesRes.value : [];
      const loadedDetails = detailsRes.status === "fulfilled" && Array.isArray(detailsRes.value) ? detailsRes.value : [];
      const loadedCrops = cropsRes.status === "fulfilled" && Array.isArray(cropsRes.value) ? cropsRes.value : [];

      const mergedFarmers = mergeFarmerProfiles(loadedProfiles, loadedDetails, loadedCrops);
      setFarmers(mergedFarmers);

      const prices = loadedCrops
        .map((c: any) => Number(c.price ?? c.price_per_kg))
        .filter((p: number) => Number.isFinite(p) && p > 0);
      const avgPrice = prices.length > 0 ? prices.reduce((s: number, p: number) => s + p, 0) / prices.length : 0;

      let myOrderCount = 0;
      if (ordersRes.status === "fulfilled" && Array.isArray(ordersRes.value)) {
        const mine = ordersRes.value.filter((o: any) => o.consumer_id === user.id || o.customer_id === user.id);
        myOrderCount = mine.filter(
          (o: any) => o.status !== "delivered" && o.status !== "rejected" && o.status !== "cancelled"
        ).length;
      }

      setLoadError(
        profilesRes.status === "rejected" ||
          cropsRes.status === "rejected" ||
          ordersRes.status === "rejected"
      );

      const nextStats = {
        products: loadedCrops.length,
        avgPrice: Math.round(avgPrice * 100) / 100,
        farmers: mergedFarmers.length,
        myOrders: myOrderCount,
      };
      setStats(nextStats);
      contextService.setScreenData("consumerDashboard", {
        ...nextStats,
        allRecords: loadedCrops,
        visibleRecords: loadedCrops,
        farmers: mergedFarmers.map((f) => ({
          id: f.id,
          full_name: f.full_name,
          region: f.region,
          crops: f.crop_names,
          listings: f.listings.length,
        })),
        availableActions: ["browse_marketplace", "view_farmer_profile", "check_orders", "list_crop_prices"],
      });
    } catch {
      setLoadError(true);
    } finally {
      setLoadingFarmers(false);
    }
  }, [user]);

  useEffect(() => {
    fetchData();

    const channel = supabase
      .channel("consumer-dashboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `consumer_id=eq.${user?.id}` }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "farmer_details" }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "crops" }, () => fetchData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, fetchData]);

  const filteredFarmers = useMemo(() => {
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

  const handleOrderListing = (listing: FarmerCropListing, farmer: FarmerProfileRecord) => {
    const price = Number(listing.price ?? listing.expected_price ?? 0);
    const qty = Number(listing.available_quantity ?? listing.quantity ?? 0);
    const marketCrop: MarketCrop & { id?: string } = {
      id: listing.id,
      farmer_id: farmer.id,
      farmer_name: farmer.full_name,
      region: listing.location || listing.region || farmer.region,
      crop_name: listing.name || listing.crop_name || listing.crop_type || "Produce",
      total_yield: qty,
      expected_price: price,
      farming_type: farmer.farming_type || "Not specified",
      latitude: farmer.latitude,
      longitude: farmer.longitude,
      demand_level: "stable",
      distance_km: null,
    };
    setSelectedFarmer(null);
    setOrderItem(marketCrop);
  };

  const cards = [
    { label: "Available products", value: stats.products, icon: ShoppingCart },
    { label: "Average price", value: `₹${stats.avgPrice}/kg`, icon: TrendingUp },
    { label: "Registered farmers", value: stats.farmers, icon: Users },
    { label: "Active orders", value: stats.myOrders, icon: Package },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <p className="text-xs text-muted-foreground mb-1">AgroSmart AI marketplace</p>
        <h1 className="text-2xl font-display font-medium tracking-tight text-foreground">
          Buyer dashboard
        </h1>
        <p className="text-sm text-muted-foreground mt-1.5 max-w-xl leading-relaxed">
          Source produce directly from registered farmers, compare live listing prices, and track active deliveries.
        </p>
        {profile?.region && (
          <p className="text-xs text-muted-foreground mt-3 inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" strokeWidth={1.5} />
            Serving <span className="font-medium text-foreground">{profile.region}</span>
          </p>
        )}
      </div>

      {loadError && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          Some marketplace figures could not be refreshed right now.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <Card key={c.label} className="border-border shadow-none">
            <CardHeader className="flex flex-row items-center justify-between pb-2 p-4 sm:p-5">
              <CardTitle className="text-xs font-normal text-muted-foreground truncate">{c.label}</CardTitle>
              <c.icon className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.5} />
            </CardHeader>
            <CardContent className="p-4 sm:p-5 pt-0">
              <div className="text-xl sm:text-2xl font-display font-medium tabular-nums">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-border shadow-none">
        <CardHeader className="p-4 sm:p-5 pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-display font-medium text-foreground">
                Registered farmers
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Select any farmer to view their complete farm profile and active crop listings.
              </p>
            </div>
            <Button variant="outline" size="sm" asChild className="h-8 text-xs self-start sm:self-auto">
              <Link to="/consumer/farmers">Full directory</Link>
            </Button>
          </div>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by farmer name, crop, or region..."
              aria-label="Search registered farmers"
              className="pl-9 h-9 text-xs sm:text-sm"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loadingFarmers ? (
            <div className="px-5 py-8 text-xs text-muted-foreground border-t border-border">
              Loading registered farmers...
            </div>
          ) : filteredFarmers.length === 0 ? (
            <div className="px-5 py-8 text-xs text-muted-foreground border-t border-border">
              {farmers.length === 0
                ? "No farmers have registered yet."
                : "No registered farmers match your search."}
            </div>
          ) : (
            <ul className="divide-y divide-border border-t border-border" role="list">
              {filteredFarmers.map((farmer) => {
                const location = formatFarmerLocation(farmer);
                const visibleCrops = farmer.crop_names.slice(0, 3);
                const extraCount = farmer.crop_names.length - visibleCrops.length;

                return (
                  <li key={farmer.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedFarmer(farmer)}
                      className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-muted/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-medium text-foreground shrink-0">
                          {getFarmerInitials(farmer.full_name)}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-medium text-foreground truncate">
                              {farmer.full_name}
                            </span>
                            {farmer.farming_type && (
                              <span className="text-[11px] text-muted-foreground">
                                {farmer.farming_type}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground inline-flex items-center gap-1 truncate max-w-full">
                            <MapPin className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                            <span className="truncate">{location}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-4 pl-12 sm:pl-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleCrops.length > 0 ? (
                            <>
                              {visibleCrops.map((crop) => (
                                <Badge key={crop} variant="secondary" className="text-[11px] font-normal gap-1">
                                  <Wheat className="w-3 h-3 text-muted-foreground" strokeWidth={1.5} />
                                  {crop}
                                </Badge>
                              ))}
                              {extraCount > 0 && (
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                  +{extraCount} more
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">No crops specified</span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground tabular-nums">
                          {farmer.expected_price !== null && (
                            <span className="font-medium text-foreground">
                              ₹{farmer.expected_price.toLocaleString("en-IN")}/kg
                            </span>
                          )}
                          <span className="hidden md:inline">View profile</span>
                          <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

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

export default ConsumerDashboard;
