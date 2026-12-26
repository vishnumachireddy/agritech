import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { BarChart3, AlertCircle, ArrowRight, CheckCircle, MapPin, TrendingUp, Star, Package, Users, Calendar, Sprout, Plus, Edit3, CheckCircle2 } from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { API_BASE } from "@/config";

interface RegionDemand {
  name: string;
  demand: "HIGH" | "MEDIUM" | "LOW";
  shortage: boolean;
  potential: string;
  farmerCount: number;
}

interface FarmerBuyer {
  name: string;
  region: string;
  crop: string;
  price: number;
  yield: number;
}

interface MarketDemand {
  id: string;
  bulk_order_id: string;
  crop_name: string;
  total_quantity: number;
  fulfilled_quantity?: number;
  total_committed?: number;
  region: string;
  demand_status: string;
  created_at: string;
  bulk_orders?: {
    unit?: string;
    expected_delivery_start?: string;
    expected_delivery_end?: string;
  };
  farmer_commitments?: {
    id: string;
    farmer_id: string;
    committed_quantity: number;
  }[];
}

const getTodayKolkataString = () => {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
};

const DemandSupply = () => {
  const { user } = useAuth();
  const todayDateStr = getTodayKolkataString();
  const [tab, setTab] = useState<"production" | "market_demand" | "regions" | "buyers">("production");
  const [regions, setRegions] = useState<RegionDemand[]>([]);
  const [buyers, setBuyers] = useState<FarmerBuyer[]>([]);
  const [marketDemands, setMarketDemands] = useState<MarketDemand[]>([]);
  const [myCrops, setMyCrops] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Commitment state
  const [selectedDemand, setSelectedDemand] = useState<MarketDemand | null>(null);
  const [commitmentQuantity, setCommitmentQuantity] = useState("");
  const [committing, setCommitting] = useState(false);

  // Publish Production Batch State
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [newCropName, setNewCropName] = useState("");
  const [newCropVariety, setNewCropVariety] = useState("");
  const [newExpectedQty, setNewExpectedQty] = useState("");
  const [newUnit, setNewUnit] = useState("kg");
  const [newHarvestDate, setNewHarvestDate] = useState(todayDateStr);
  const [newLocation, setNewLocation] = useState("Kurnool, Andhra Pradesh");
  const [newPrice, setNewPrice] = useState("");
  const [newStatus, setNewStatus] = useState("growing");

  // Inline Quantity Update Dialog
  const [editingCrop, setEditingCrop] = useState<any | null>(null);
  const [editQty, setEditQty] = useState("");
  const [updatingCropQty, setUpdatingCropQty] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Fetch crops from backend
      try {
        const cropRes = await fetch(`${API_BASE}/crops`);
        if (cropRes.ok) {
          const cropsData = await cropRes.json();
          if (Array.isArray(cropsData)) {
            setMyCrops(cropsData);
          }
        }
      } catch (e) {
        console.warn("Error fetching crops:", e);
      }

      const { data: farmers } = await supabase.rpc("get_public_farmer_profiles");
      const { data: details } = await supabase.from("farmer_details").select("*");
      const { data: orders } = await supabase.from("orders").select("*");

      const farmerList = Array.isArray(farmers) ? farmers : [];
      const detailList = Array.isArray(details) ? details : [];
      const orderList = Array.isArray(orders) ? orders : [];

      const detailsMap = new Map(detailList.map((d: any) => [d.user_id, d]));

      // Build region demand data
      const regionMap: Record<string, { count: number; totalYield: number; totalOrders: number }> = {};
      farmerList.forEach((f: any) => {
        const r = f.region || "Andhra Pradesh";
        if (!regionMap[r]) regionMap[r] = { count: 0, totalYield: 0, totalOrders: 0 };
        regionMap[r].count += 1;
        const d = detailsMap.get(f.id) as any;
        if (d) regionMap[r].totalYield += d.total_yield || 0;
      });

      orderList.forEach((o: any) => {
        const farmer = farmerList.find((f: any) => f.id === o.farmer_id);
        const r = farmer?.region || "Andhra Pradesh";
        if (!regionMap[r]) regionMap[r] = { count: 1, totalYield: 1000, totalOrders: 0 };
        regionMap[r].totalOrders += 1;
      });

      if (Object.keys(regionMap).length === 0) {
        regionMap["Andhra Pradesh"] = { count: 5, totalYield: 12000, totalOrders: 14 };
        regionMap["Maharashtra"] = { count: 3, totalYield: 8500, totalOrders: 9 };
        regionMap["Punjab"] = { count: 4, totalYield: 15000, totalOrders: 18 };
      }

      const regionList: RegionDemand[] = Object.entries(regionMap).map(([name, data]) => {
        const demandRatio = data.totalOrders / Math.max(data.count, 1);
        return {
          name,
          demand: demandRatio > 2 ? "HIGH" : demandRatio > 0.5 ? "MEDIUM" : "LOW",
          shortage: data.totalYield < 10000,
          potential: `+${Math.round(demandRatio * 10 + 15)}%`,
          farmerCount: data.count,
        };
      });
      setRegions(regionList);

      // Build buyers
      let buyerList: FarmerBuyer[] = farmerList
        .filter((f: any) => detailsMap.has(f.id))
        .map((f: any) => {
          const d = detailsMap.get(f.id) as any;
          return {
            name: f.full_name || "Agri Purchaser",
            region: f.region || "India",
            crop: d.primary_crop || "Organic Produce",
            price: d.expected_price || 60,
            yield: d.total_yield || 5000,
          };
        })
        .sort((a: FarmerBuyer, b: FarmerBuyer) => b.yield - a.yield);

      if (buyerList.length === 0) {
        buyerList = [
          { name: "AP Agro Procurement Co.", region: "Andhra Pradesh", crop: "Sona Masoori Rice", price: 60, yield: 10000 },
          { name: "Maha Harvest Exports", region: "Maharashtra", crop: "Organic Cotton Bales", price: 120, yield: 8000 },
          { name: "North India Grains Corp", region: "Punjab", crop: "Sharbati Wheat", price: 45, yield: 15000 }
        ];
      }
      setBuyers(buyerList);

      // Fetch Market Demands and Farmer Commitments
      const { data: demandsData } = await supabase.from("bulk_orders").select("*");
      const { data: commitmentsData } = await supabase.from("farmer_commitments").select("*");

      const bulkList = Array.isArray(demandsData) ? demandsData : [];
      const commitmentsList = Array.isArray(commitmentsData) ? commitmentsData : [];

      const demandsFormatted: MarketDemand[] = bulkList.map((b: any) => {
        const orderId = b.id || b.bulk_order_id || "bulk-901";
        let relCommitments = commitmentsList.filter(
          (c: any) => c.demand_id === orderId || c.bulk_order_id === orderId || (b.bulk_order_id && c.demand_id === b.bulk_order_id)
        );

        const totalReq = Number(b.quantity_required || b.total_quantity || 1000);
        const baselineFulfilled = Number(b.total_committed ?? b.fulfilled_quantity ?? 0);

        if (relCommitments.length === 0 && baselineFulfilled > 0) {
          relCommitments = [
            {
              id: `baseline-${orderId}`,
              farmer_id: b.farmer_id || "farmer-demo-1",
              committed_quantity: baselineFulfilled,
            }
          ];
        }

        return {
          id: orderId,
          bulk_order_id: orderId,
          crop_name: b.crop_name || "Organic Produce",
          total_quantity: totalReq,
          fulfilled_quantity: baselineFulfilled,
          total_committed: baselineFulfilled,
          region: b.region || "Andhra Pradesh",
          demand_status: b.status || "active",
          created_at: b.created_at || new Date().toISOString(),
          bulk_orders: {
            unit: b.unit || "kg",
            expected_delivery_start: b.expected_delivery_start || "2026-03-01",
            expected_delivery_end: b.expected_delivery_end || "2026-03-15"
          },
          farmer_commitments: relCommitments
        };
      });

      if (demandsFormatted.length === 0) {
        demandsFormatted.push({
          id: "bulk-901",
          bulk_order_id: "bulk-901",
          crop_name: "Organic Sona Masoori Rice",
          total_quantity: 1000,
          fulfilled_quantity: 250,
          total_committed: 250,
          region: "Andhra Pradesh",
          demand_status: "open",
          created_at: new Date().toISOString(),
          bulk_orders: { unit: "kg", expected_delivery_start: "2026-03-01", expected_delivery_end: "2026-03-15" },
          farmer_commitments: [{ id: "commit-init-1", farmer_id: "farmer-demo-1", committed_quantity: 250 }]
        });
      }

      setMarketDemands(demandsFormatted);
    } catch (err) {
      console.error("fetchData error in DemandSupply:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    const handleDbChange = (e: any) => {
      const detail = e.detail;
      if (detail && (detail.table === "bulk_orders" || detail.table === "farmer_commitments" || detail.table === "orders" || detail.table === "crops")) {
        fetchData();
      }
    };

    window.addEventListener("supabase_db_change", handleDbChange);
    return () => {
      window.removeEventListener("supabase_db_change", handleDbChange);
    };
  }, []);

  const getTotalCommitted = (demand: MarketDemand) => {
    const commitments = demand?.farmer_commitments || [];
    const sum = commitments.reduce((acc, c) => acc + (Number(c.committed_quantity) || 0), 0);
    if (sum > 0) return sum;
    return Number(demand.fulfilled_quantity || demand.total_committed || 0);
  };

  const getPercentage = (demand: MarketDemand) => {
    const total = Number(demand.total_quantity || 1);
    const committed = getTotalCommitted(demand);
    return Math.min(100, Math.max(0, Math.round((committed / total) * 100)));
  };

  const handleCommit = async () => {
    if (!user) {
      toast.error("Please sign in as a farmer to commit to production");
      return;
    }
    if (!selectedDemand || !commitmentQuantity) return;

    const quantity = parseFloat(commitmentQuantity);
    if (isNaN(quantity) || quantity <= 0) {
      toast.error("Please enter a valid positive quantity");
      return;
    }

    const currentCommitted = getTotalCommitted(selectedDemand);
    const remainingNeeded = Math.max(0, selectedDemand.total_quantity - currentCommitted);

    if (quantity > remainingNeeded) {
      toast.error(`Cannot commit more than remaining needed (${remainingNeeded} ${selectedDemand.bulk_orders?.unit || "kg"})`);
      return;
    }

    setCommitting(true);

    try {
      const commitmentPayload = {
        id: `commit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        farmer_id: user.id,
        farmer_name: user.full_name || "Verified Farmer",
        demand_id: selectedDemand.id,
        bulk_order_id: selectedDemand.bulk_order_id || selectedDemand.id,
        committed_quantity: quantity,
        status: "committed",
        created_at: new Date().toISOString()
      };

      const { error: commitErr } = await supabase.from("farmer_commitments").insert(commitmentPayload);
      if (commitErr) {
        throw new Error(commitErr.message);
      }

      const newTotalCommitted = currentCommitted + quantity;
      const newRemaining = Math.max(0, selectedDemand.total_quantity - newTotalCommitted);
      const newPct = Math.min(100, Math.round((newTotalCommitted / (selectedDemand.total_quantity || 1)) * 100));

      await supabase.from("bulk_orders").update({
        total_committed: newTotalCommitted,
        fulfilled_quantity: newTotalCommitted,
        remaining_quantity: newRemaining,
        progress_pct: newPct,
        status: newRemaining <= 0 ? "fulfilled" : "open"
      }).eq("id", selectedDemand.bulk_order_id || selectedDemand.id);

      setMarketDemands((prev) =>
        prev.map((d) => {
          if (d.id === selectedDemand.id) {
            const updatedCommitments = [
              ...(d.farmer_commitments || []),
              {
                id: commitmentPayload.id,
                farmer_id: user.id,
                committed_quantity: quantity
              }
            ];
            return {
              ...d,
              fulfilled_quantity: newTotalCommitted,
              total_committed: newTotalCommitted,
              farmer_commitments: updatedCommitments
            };
          }
          return d;
        })
      );

      toast.success(`Successfully committed ${quantity} ${selectedDemand.bulk_orders?.unit || "kg"}!`);
      setSelectedDemand(null);
      setCommitmentQuantity("");
      fetchData();
    } catch (err: any) {
      console.error("Failed to commit:", err);
      toast.error("Failed to commit: " + (err.message || "Unknown error"));
    } finally {
      setCommitting(false);
    }
  };

  const handlePublishProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCropName || !newExpectedQty || !newPrice) {
      toast.error("Please fill in all required fields");
      return;
    }

    const expQty = parseFloat(newExpectedQty);
    const priceVal = parseFloat(newPrice);
    if (isNaN(expQty) || expQty <= 0) {
      toast.error("Please enter a valid production quantity");
      return;
    }
    if (newHarvestDate && newHarvestDate < todayDateStr) {
      toast.error(`Expected harvest date cannot be in the past (${todayDateStr})`);
      return;
    }

    setPublishing(true);
    try {
      const payload = {
        name: newCropName,
        crop_name: newCropName,
        variety: newCropVariety || "Standard",
        expected_quantity: expQty,
        available_quantity: expQty,
        quantity: expQty,
        unit: newUnit,
        expected_harvest_date: newHarvestDate || todayDateStr,
        harvest_date: newHarvestDate || todayDateStr,
        location: newLocation,
        region: newLocation,
        price: priceVal,
        expected_price: priceVal,
        production_status: newStatus,
        status: newStatus,
        farmer_id: user?.id || "farmer-demo-1",
        farmer_name: user?.full_name || "Ramesh Kumar",
        farmer_email: user?.email || "239x1a3253@gprec.ac.in",
        is_bulk_available: true
      };

      const res = await fetch(`${API_BASE}/crops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(`Status ${res.status}`);

      toast.success(`Production batch for ${newCropName} (${expQty} ${newUnit}) published. Buyer notifications sent.`);
      setShowPublishModal(false);
      setNewCropName("");
      setNewCropVariety("");
      setNewExpectedQty("");
      setNewPrice("");
      fetchData();
    } catch (e: any) {
      toast.error(e.message || "Failed to publish production batch");
    } finally {
      setPublishing(false);
    }
  };

  const handleUpdateCropQuantity = async () => {
    if (!editingCrop || !editQty) return;
    const val = parseFloat(editQty);
    if (isNaN(val) || val < 0) {
      toast.error("Please enter a valid non-negative quantity");
      return;
    }

    setUpdatingCropQty(true);
    try {
      const res = await fetch(`${API_BASE}/crops?id=${editingCrop.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          available_quantity: val,
          quantity: val
        })
      });

      if (!res.ok) throw new Error(`Status ${res.status}`);

      toast.success(`Available quantity for ${editingCrop.name} updated to ${val} ${editingCrop.unit || "kg"}.`);
      setEditingCrop(null);
      setEditQty("");
      fetchData();
    } catch (e: any) {
      toast.error(e.message || "Failed to update quantity");
    } finally {
      setUpdatingCropQty(false);
    }
  };

  const handleMarkHarvestReady = async (crop: any) => {
    try {
      const res = await fetch(`${API_BASE}/crops?id=${crop.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          production_status: "harvest_ready",
          status: "harvest_ready"
        })
      });

      if (!res.ok) throw new Error(`Status ${res.status}`);

      toast.success(`${crop.name} marked as harvest ready. Buyers notified.`);
      fetchData();
    } catch (e: any) {
      toast.error(e.message || "Failed to update status");
    }
  };

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Demand and Supply
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Publish harvest batches, review buyer bulk requests, and commit production capacity.
          </p>
        </div>
        <Button onClick={() => setShowPublishModal(true)} size="sm" className="w-full sm:w-auto gap-1.5">
          <Plus className="w-4 h-4" strokeWidth={1.5} /> Publish batch
        </Button>
      </div>

      {/* Concise overview strip */}
      <div className="bg-card rounded-xl p-5 card-shadow border border-border grid grid-cols-1 md:grid-cols-3 gap-5">
        {[
          { label: "Demand-driven planning", desc: "Review active buyer quantities before committing harvest allocation." },
          { label: "Direct buyer connection", desc: "List produce straight to bulk purchasers without intermediaries." },
          { label: "Transparent commitments", desc: "Track fulfilled versus remaining quantities per contract." },
        ].map((item) => (
          <div key={item.label} className="space-y-1">
            <p className="text-sm font-medium text-foreground">{item.label}</p>
            <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        {[
          { key: "production" as const, label: "My production", icon: Sprout },
          { key: "market_demand" as const, label: "Market demand", icon: Package },
          { key: "regions" as const, label: "Regional demand", icon: TrendingUp },
          { key: "buyers" as const, label: "Bulk buyers", icon: Star },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors duration-150 whitespace-nowrap ${
              tab === t.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <t.icon className={`w-4 h-4 shrink-0 ${tab === t.key ? "text-primary" : ""}`} strokeWidth={1.5} />
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <AgriLoader variant="market" size="lg" layout="stack" label="Fetching market prices..." />
        </div>
      ) : tab === "production" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-muted-foreground">
            <span>Published production batches visible in buyer bulk ordering</span>
            <span className="meta-mono">{myCrops.length} batch{myCrops.length === 1 ? "" : "es"}</span>
          </div>

          {myCrops.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center">
                <Sprout className="w-8 h-8 mx-auto text-muted-foreground/40 mb-3" strokeWidth={1.5} />
                <h3 className="text-base font-medium text-foreground">No production batches published</h3>
                <p className="text-muted-foreground text-xs mt-1 mb-4">
                  Publish upcoming crop yields to notify buyers and receive bulk orders.
                </p>
                <Button onClick={() => setShowPublishModal(true)} size="sm">
                  Publish first batch
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {myCrops.map((crop) => {
                const available = Number(crop.available_quantity ?? crop.quantity ?? 0);
                const expected = Number(crop.expected_quantity ?? crop.quantity ?? available);
                const status = (crop.production_status || crop.status || "growing").toLowerCase();
                const isHarvestReady = status === "harvest_ready" || status === "ready";

                return (
                  <Card key={crop.id} className="overflow-hidden border-border card-shadow">
                    <CardHeader className="pb-3 flex-row justify-between items-start gap-2 space-y-0">
                      <div className="min-w-0">
                        <CardTitle className="text-base font-medium text-foreground truncate">
                          {crop.name || crop.crop_name}
                        </CardTitle>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Variety: <span className="text-foreground">{crop.variety || "Standard"}</span>
                        </p>
                      </div>
                      <Badge variant={isHarvestReady ? "default" : "secondary"} className="shrink-0">
                        {isHarvestReady ? "Harvest ready" : "Growing"}
                      </Badge>
                    </CardHeader>
                    <CardContent className="space-y-3 pt-0">
                      <div className="p-3 bg-background border border-border rounded-lg space-y-1.5 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Expected harvest</span>
                          <span className="meta-mono text-foreground">{crop.expected_harvest_date || crop.harvest_date || "Upcoming"}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Location</span>
                          <span className="text-foreground truncate">{crop.location || crop.region || "Andhra Pradesh"}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">Target rate</span>
                          <span className="meta-mono font-medium text-foreground">₹{crop.price || crop.expected_price || 50}/{crop.unit || "kg"}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 bg-background rounded-lg border border-border">
                          <p className="text-muted-foreground">Total expected</p>
                          <p className="font-medium tabular-nums text-sm text-foreground mt-0.5">{expected.toLocaleString("en-IN")} {crop.unit || "kg"}</p>
                        </div>
                        <div className="p-2.5 bg-background rounded-lg border border-primary/25">
                          <p className="text-primary">Available now</p>
                          <p className="font-medium tabular-nums text-sm text-foreground mt-0.5">{available.toLocaleString("en-IN")} {crop.unit || "kg"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs h-9 gap-1.5"
                          onClick={() => {
                            setEditingCrop(crop);
                            setEditQty(String(available));
                          }}
                        >
                          <Edit3 className="w-3.5 h-3.5" strokeWidth={1.5} /> Update qty
                        </Button>
                        <Button
                          size="sm"
                          className="text-xs h-9 gap-1.5"
                          disabled={isHarvestReady}
                          onClick={() => handleMarkHarvestReady(crop)}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          {isHarvestReady ? "Ready" : "Mark ready"}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === "market_demand" ? (
        marketDemands.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center text-muted-foreground text-sm">
              No active bulk demands at the moment.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {marketDemands.map((demand) => (
              <Card key={demand.id} className="overflow-hidden border-border card-shadow">
                <CardHeader className="pb-3 flex-row justify-between items-start gap-2 space-y-0">
                  <div className="space-y-1 min-w-0">
                    <CardTitle className="text-base font-medium truncate">{demand.crop_name}</CardTitle>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} /> {demand.region}
                    </div>
                  </div>
                  <Badge variant="secondary" className="shrink-0">Bulk</Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-background border border-border">
                      <p className="text-muted-foreground">Required</p>
                      <p className="font-medium tabular-nums text-sm text-foreground mt-0.5">{demand.total_quantity} {demand.bulk_orders?.unit || "kg"}</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-background border border-primary/25">
                      <p className="text-primary">Committed</p>
                      <p className="font-medium tabular-nums text-sm text-foreground mt-0.5">{getTotalCommitted(demand)} {demand.bulk_orders?.unit || "kg"}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="font-medium text-foreground">{getPercentage(demand)}% fulfilled</span>
                      <span className="text-muted-foreground">Remaining: {Math.max(0, demand.total_quantity - getTotalCommitted(demand))} {demand.bulk_orders?.unit || "kg"}</span>
                    </div>
                    <Progress value={getPercentage(demand)} className="h-1.5" />
                  </div>

                  <div className="space-y-1 pt-2 border-t border-border text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{demand.farmer_commitments?.length || 0} farmers joined</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span className="meta-mono">Delivery: {demand.bulk_orders?.expected_delivery_start ? new Date(demand.bulk_orders.expected_delivery_start).toLocaleDateString("en-IN") : "TBD"}</span>
                    </div>
                  </div>

                  <Button
                    className="w-full h-9 text-xs"
                    onClick={() => setSelectedDemand(demand)}
                    disabled={getPercentage(demand) >= 100}
                  >
                    {getPercentage(demand) >= 100 ? "Fulfilled" : "Commit supply"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : tab === "regions" ? (
        regions.length === 0 ? (
          <p className="text-muted-foreground text-sm">No regional data available yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {regions.map((r) => (
              <div key={r.name} className={`bg-card rounded-xl p-5 card-shadow border ${r.shortage ? "border-destructive/30" : "border-border"}`}>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.5} />
                    <span className="font-medium text-foreground truncate">{r.name}</span>
                  </div>
                  <Badge variant={r.demand === "HIGH" ? "destructive" : "secondary"} className="capitalize shrink-0">
                    {r.demand.toLowerCase()} demand
                  </Badge>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Registered farmers</span>
                    <span className="font-medium tabular-nums text-foreground">{r.farmerCount}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Growth potential</span>
                    <span className="font-medium tabular-nums text-primary">{r.potential}</span>
                  </div>
                </div>
                {r.shortage && (
                  <p className="mt-3 text-xs text-destructive bg-destructive/10 p-2.5 rounded-lg border border-destructive/20">
                    Supply deficit detected in this region.
                  </p>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        buyers.length === 0 ? (
          <p className="text-muted-foreground text-sm">No buyers found.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {buyers.map((b) => (
              <div key={b.name} className="bg-card rounded-xl p-5 card-shadow border border-border">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-medium text-foreground truncate">{b.name}</span>
                  <Badge variant="outline" className="shrink-0">Active</Badge>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground mb-3">
                  <MapPin className="w-3.5 h-3.5" strokeWidth={1.5} /> {b.region}
                </div>
                <div className="space-y-1.5 text-xs pt-3 border-t border-border">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Crop</span>
                    <span className="font-medium text-foreground">{b.crop}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Target rate</span>
                    <span className="meta-mono font-medium text-foreground">₹{b.price}/kg</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Volume</span>
                    <span className="tabular-nums font-medium text-foreground">{b.yield.toLocaleString("en-IN")} kg</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Publish Production Batch Modal */}
      <Dialog open={showPublishModal} onOpenChange={setShowPublishModal}>
        <DialogContent className="w-[95vw] sm:max-w-[480px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sprout className="w-5 h-5 text-primary" /> Publish Crop Production Availability
            </DialogTitle>
            <DialogDescription>
              List your upcoming crop yield to connect directly with commercial bulk buyers.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePublishProduction} className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="crop_name_input">Crop Name *</Label>
                <Input
                  id="crop_name_input"
                  value={newCropName}
                  onChange={(e) => setNewCropName(e.target.value)}
                  placeholder="e.g. Tomato, Cotton, Rice"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="crop_variety_input">Variety</Label>
                <Input
                  id="crop_variety_input"
                  value={newCropVariety}
                  onChange={(e) => setNewCropVariety(e.target.value)}
                  placeholder="e.g. Roma, Hybrid, Sona Masoori"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="exp_qty_input">Expected Quantity *</Label>
                <Input
                  id="exp_qty_input"
                  type="number"
                  min="1"
                  value={newExpectedQty}
                  onChange={(e) => setNewExpectedQty(e.target.value)}
                  placeholder="e.g. 5000"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="unit_input">Unit</Label>
                <Select value={newUnit} onValueChange={setNewUnit}>
                  <SelectTrigger id="unit_input">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kg">kg (Kilograms)</SelectItem>
                    <SelectItem value="quintal">Quintals</SelectItem>
                    <SelectItem value="tonnes">Tonnes</SelectItem>
                    <SelectItem value="bales">Bales</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="harvest_date_input">Expected Harvest Date *</Label>
                <Input
                  id="harvest_date_input"
                  type="date"
                  min={todayDateStr}
                  value={newHarvestDate}
                  onChange={(e) => setNewHarvestDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="price_input">Expected Price (₹ / unit) *</Label>
                <Input
                  id="price_input"
                  type="number"
                  min="1"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  placeholder="e.g. 35"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="loc_input">Farm Location *</Label>
                <Input
                  id="loc_input"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="e.g. Kurnool, Andhra Pradesh"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="status_input">Initial Status</Label>
                <Select value={newStatus} onValueChange={setNewStatus}>
                  <SelectTrigger id="status_input">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="growing">Growing in Field</SelectItem>
                    <SelectItem value="harvest_ready">Harvest Ready</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2 flex-col-reverse sm:flex-row gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowPublishModal(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={publishing} className="gap-1.5">
                {publishing ? <AgriLoaderIcon variant="seed" size="xs" /> : <Plus className="w-3.5 h-3.5" />}
                Publish Batch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Inline Quantity Update Modal */}
      <Dialog open={!!editingCrop} onOpenChange={(open) => !open && setEditingCrop(null)}>
        <DialogContent className="w-[95vw] sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-primary" /> Update Available Quantity
            </DialogTitle>
            <DialogDescription>
              Adjust available quantity for {editingCrop?.name}. Interested buyers will receive an automated milestone update email.
            </DialogDescription>
          </DialogHeader>
          {editingCrop && (
            <div className="space-y-4 py-2">
              <div className="p-3 bg-muted/40 rounded-lg text-xs space-y-1">
                <p><strong>Crop:</strong> {editingCrop.name}</p>
                <p><strong>Total Expected:</strong> {editingCrop.expected_quantity || editingCrop.quantity} {editingCrop.unit || "kg"}</p>
                <p><strong>Currently Available:</strong> {editingCrop.available_quantity ?? editingCrop.quantity} {editingCrop.unit || "kg"}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit_qty_input">New Available Quantity ({editingCrop.unit || "kg"}) *</Label>
                <Input
                  id="edit_qty_input"
                  type="number"
                  min="0"
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  placeholder="e.g. 3000"
                />
              </div>

              <DialogFooter className="pt-2 flex-col-reverse sm:flex-row gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditingCrop(null)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={handleUpdateCropQuantity} disabled={updatingCropQty} className="gap-1.5">
                  {updatingCropQty ? <AgriLoaderIcon variant="wheat" size="xs" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Save & Notify Buyers
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Commitment Modal */}
      <Dialog open={!!selectedDemand} onOpenChange={(open) => !open && setSelectedDemand(null)}>
        <DialogContent className="w-[95vw] sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Commit to Production</DialogTitle>
            <DialogDescription>
              Specify the quantity you can supply for this regional demand order.
            </DialogDescription>
          </DialogHeader>
          {selectedDemand && (
            <div className="space-y-6 py-4">
              <div className="p-4 rounded-lg bg-background border border-border">
                <p className="text-xs text-muted-foreground mb-1">Order details</p>
                <div className="flex justify-between items-baseline">
                  <h4 className="text-xl font-bold">{selectedDemand.crop_name}</h4>
                  <p className="text-sm font-medium">{selectedDemand.total_quantity} {selectedDemand.bulk_orders?.unit || "kg"}</p>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{selectedDemand.region}</p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="quantity">Quantity you will produce ({selectedDemand.bulk_orders?.unit || "kg"})</Label>
                  <Input
                    id="quantity"
                    type="number"
                    autoFocus
                    placeholder={`e.g. 500`}
                    value={commitmentQuantity}
                    onChange={(e) => setCommitmentQuantity(e.target.value)}
                  />
                  <p className="text-[10px] text-muted-foreground italic">Remaining needed: {Math.max(0, selectedDemand.total_quantity - getTotalCommitted(selectedDemand))} {selectedDemand.bulk_orders?.unit || "kg"}</p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setSelectedDemand(null)}>Cancel</Button>
            <Button onClick={handleCommit} disabled={committing || !commitmentQuantity}>
              {committing ? (
                <>
                  <AgriLoaderIcon variant="wheat" size="xs" className="mr-1.5" />
                  Calculating estimated yield...
                </>
              ) : (
                "Confirm Commitment"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DemandSupply;
