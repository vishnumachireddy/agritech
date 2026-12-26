import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { ArrowRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { API_BASE } from "@/config";

const ConsumerDashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({ products: 0, avgPrice: 0, farmers: 0, myOrders: 0 });
  const [region, setRegion] = useState("All regions");
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      if (user.region) setRegion(user.region);

      let cropCount = 0;
      let avgPrice = 0;
      let farmerCount = 0;
      let myOrderCount = 0;

      try {
        const cropsRes = await fetch(`${API_BASE}/crops`);
        if (cropsRes.ok) {
          const cropsList = await cropsRes.json();
          if (Array.isArray(cropsList)) {
            cropCount = cropsList.length;
            const prices = cropsList
              .map((c: any) => Number(c.price || c.expected_price || 0))
              .filter((p: number) => p > 0);
            if (prices.length > 0) {
              avgPrice = prices.reduce((a: number, b: number) => a + b, 0) / prices.length;
            }
            const uniqueFarmers = new Set(cropsList.map((c: any) => c.farmer_id).filter(Boolean));
            farmerCount = uniqueFarmers.size;
          }
        }

        const ordersRes = await fetch(`${API_BASE}/orders?consumer_id=${user.id}`);
        if (ordersRes.ok) {
          const ordersList = await ordersRes.json();
          if (Array.isArray(ordersList)) {
            myOrderCount = ordersList.filter(
              (o: any) => o.status !== "delivered" && o.status !== "rejected"
            ).length;
          }
        }
      } catch (err) {
        console.error("FastAPI stats fetch error:", err);
      }

      setStats({
        products: cropCount,
        avgPrice: Math.round(avgPrice * 100) / 100,
        farmers: farmerCount,
        myOrders: myOrderCount,
      });
    } catch (err) {
      console.error("Consumer dashboard error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    const channel = supabase
      .channel("consumer-dashboard-orders")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `consumer_id=eq.${user?.id}` },
        () => fetchData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  const cards = [
    { label: "Available listings", value: loading ? "—" : String(stats.products), detail: "Direct from farmers" },
    {
      label: "Average rate",
      value: loading ? "—" : stats.avgPrice > 0 ? `₹${stats.avgPrice}/kg` : "—",
      detail: "Across listed batches",
    },
    { label: "Active producers", value: loading ? "—" : String(stats.farmers), detail: "With live crop stock" },
    { label: "Active orders", value: loading ? "—" : String(stats.myOrders), detail: "In progress" },
  ];

  const shortcuts = [
    { to: "/consumer/marketplace", title: "Browse marketplace", desc: "Filter crops by region, farming type, and price per kg." },
    { to: "/consumer/bulk", title: "Bulk orders", desc: "Reserve harvest batches or post a custom volume request." },
    { to: "/consumer/traceability", title: "Traceability", desc: "Inspect sowing, input, harvest, and origin records." },
    { to: "/consumer/orders", title: "My orders", desc: "Track order status and open live delivery maps." },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="meta-mono text-xs text-muted-foreground inline-flex items-center gap-1.5 mb-1.5">
            <MapPin className="w-3.5 h-3.5 text-primary" strokeWidth={1.5} />
            <span>{region}</span>
          </p>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Marketplace overview
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/consumer/orders">My orders</Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/consumer/marketplace">Browse crops</Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-border bg-card p-5 card-shadow flex flex-col justify-between min-h-[112px]"
          >
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className="mt-2 text-2xl sm:text-[28px] font-medium tracking-[-0.02em] leading-none tabular-nums text-foreground">
              {c.value}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{c.detail}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {shortcuts.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="group rounded-xl border border-border bg-card p-5 card-shadow hover:bg-muted/40 transition-colors duration-150 flex items-start justify-between gap-4"
          >
            <div>
              <h2 className="text-sm font-medium text-foreground">{item.title}</h2>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{item.desc}</p>
            </div>
            <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0 mt-0.5 transition-colors duration-150" strokeWidth={1.5} />
          </Link>
        ))}
      </div>
    </div>
  );
};

export default ConsumerDashboard;
