import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ShoppingCart, TrendingUp, Users, AlertTriangle } from "lucide-react";
import { API_BASE } from "@/config";
import { contextService } from "@/services/voice/ContextService";

const ConsumerDashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({ products: 0, avgPrice: 0, farmers: 0, myOrders: 0 });
  const [profile, setProfile] = useState<{ full_name: string; region: string } | null>(null);

  const fetchData = async () => {
    if (!user) return;

    try {
      if (user.full_name || user.region) {
        setProfile({ full_name: user.full_name || "Consumer", region: user.region || "All Regions" });
      }

      let cropCount = 0;
      let avgPrice = 0;
      let farmerCount = 0;
      let myOrderCount = 0;
      let loadedCrops: any[] = [];

      try {
        const cropsRes = await fetch(`${API_BASE}/crops`);
        if (cropsRes.ok) {
          const cropsList = await cropsRes.json();
          if (Array.isArray(cropsList) && cropsList.length > 0) {
            loadedCrops = cropsList;
            cropCount = cropsList.length;
            const prices = cropsList
              .map((c: any) => Number(c.price ?? c.price_per_kg))
              .filter((p: number) => Number.isFinite(p) && p > 0);
            if (prices.length > 0) {
              avgPrice = prices.reduce((s: number, p: number) => s + p, 0) / prices.length;
            }
            const uniqueFarmers = new Set(cropsList.map((c: any) => c.farmer_id).filter(Boolean));
            farmerCount = uniqueFarmers.size;
          }
        }

        const ordersRes = await fetch(`${API_BASE}/orders?consumer_id=${encodeURIComponent(user.id)}`);
        if (ordersRes.ok) {
          const ordersList = await ordersRes.json();
          if (Array.isArray(ordersList)) {
            const mine = ordersList.filter((o: any) => o.consumer_id === user.id || o.customer_id === user.id);
            myOrderCount = mine.filter((o: any) => o.status !== "delivered" && o.status !== "rejected" && o.status !== "cancelled").length;
          }
        }
      } catch (err) {
        console.error("FastAPI stats fetch error:", err);
      }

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
    } catch (err) {
      console.error("Consumer dashboard error:", err);
    }
  };

  useEffect(() => {
    fetchData();

    // Realtime for orders
    const channel = supabase
      .channel("consumer-dashboard-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `consumer_id=eq.${user?.id}` }, () => fetchData())
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const cards = [
    { label: "Available Products", value: stats.products, icon: ShoppingCart, color: "text-primary" },
    { label: "Avg Market Price", value: `₹${stats.avgPrice}/kg`, icon: TrendingUp, color: "text-agri-teal" },
    { label: "Verified Farmers", value: stats.farmers, icon: Users, color: "text-agri-blue" },
    { label: "My Active Orders", value: stats.myOrders, icon: AlertTriangle, color: "text-agri-orange" },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Hero */}
      <div className="rounded-xl border bg-card p-4 sm:p-6 card-shadow">
        <Badge variant="secondary" className="mb-2 text-[10px] sm:text-xs">SMART AGRI MARKETPLACE</Badge>
        <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">
          Welcome to AgriAssist Consumer
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-xl leading-relaxed">
          Buy fresh produce directly from verified farmers. Compare prices, track quality, and support sustainable agriculture.
        </p>
        {profile?.region && (
          <p className="text-xs text-muted-foreground mt-3">📍 Serving: <span className="font-medium text-foreground">{profile.region || "All Regions"}</span></p>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((c) => (
          <Card key={c.label}>
            <CardHeader className="flex flex-row items-center justify-between pb-2 p-3 sm:p-6">
              <CardTitle className="text-xs sm:text-sm font-medium text-muted-foreground truncate">{c.label}</CardTitle>
              <c.icon className={`w-4 h-4 ${c.color} flex-shrink-0`} />
            </CardHeader>
            <CardContent className="p-3 sm:p-6 pt-0 sm:pt-0">
              <div className="text-lg sm:text-2xl font-display font-bold">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default ConsumerDashboard;
