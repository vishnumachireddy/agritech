import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShoppingCart, TrendingUp, Users, Package, MapPin, AlertTriangle } from "lucide-react";
import { API_BASE } from "@/config";
import { apiFetch } from "@/lib/monitoring";
import { contextService } from "@/services/voice/ContextService";

const ConsumerDashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({ products: 0, avgPrice: 0, farmers: 0, myOrders: 0 });
  const [profile, setProfile] = useState<{ full_name: string; region: string } | null>(null);
  const [loadError, setLoadError] = useState(false);

  const fetchData = async () => {
    if (!user) return;

    try {
      if (user.full_name || user.region) {
        setProfile({ full_name: user.full_name || "Buyer", region: user.region || "All regions" });
      }

      let cropCount = 0;
      let avgPrice = 0;
      let farmerCount = 0;
      let myOrderCount = 0;
      let loadedCrops: any[] = [];

      const [cropsRes, ordersRes] = await Promise.allSettled([
        apiFetch<any[]>(`${API_BASE}/crops`, { timeoutMs: 8000 }),
        apiFetch<any[]>(`${API_BASE}/orders?consumer_id=${encodeURIComponent(user.id)}`, { requireAuth: true, timeoutMs: 8000 }),
      ]);

      if (cropsRes.status === "fulfilled" && Array.isArray(cropsRes.value)) {
        const cropsList = cropsRes.value;
        loadedCrops = cropsList;
        cropCount = cropsList.length;
        const prices = cropsList
          .map((c: any) => Number(c.price ?? c.price_per_kg))
          .filter((p: number) => Number.isFinite(p) && p > 0);
        if (prices.length > 0) {
          avgPrice = prices.reduce((s: number, p: number) => s + p, 0) / prices.length;
        }
        farmerCount = new Set(cropsList.map((c: any) => c.farmer_id).filter(Boolean)).size;
      }

      if (ordersRes.status === "fulfilled" && Array.isArray(ordersRes.value)) {
        const mine = ordersRes.value.filter((o: any) => o.consumer_id === user.id || o.customer_id === user.id);
        myOrderCount = mine.filter((o: any) => o.status !== "delivered" && o.status !== "rejected" && o.status !== "cancelled").length;
      }

      setLoadError(cropsRes.status === "rejected" || ordersRes.status === "rejected");

      const nextStats = {
        products: cropCount,
        avgPrice: Math.round(avgPrice * 100) / 100,
        farmers: farmerCount,
        myOrders: myOrderCount,
      };
      setStats(nextStats);
      contextService.setScreenData("consumerDashboard", {
        ...nextStats,
        allRecords: loadedCrops,
        visibleRecords: loadedCrops,
        availableActions: ["browse_marketplace", "check_orders", "list_crop_prices"],
      });
    } catch {
      setLoadError(true);
    }
  };

  useEffect(() => {
    fetchData();

    const channel = supabase
      .channel("consumer-dashboard-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `consumer_id=eq.${user?.id}` }, () => fetchData())
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const cards = [
    { label: "Available products", value: stats.products, icon: ShoppingCart },
    { label: "Average price", value: `₹${stats.avgPrice}/kg`, icon: TrendingUp },
    { label: "Active farmers", value: stats.farmers, icon: Users },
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
          Source produce directly from verified farmers, compare live listing prices, and track active deliveries.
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
    </div>
  );
};

export default ConsumerDashboard;
