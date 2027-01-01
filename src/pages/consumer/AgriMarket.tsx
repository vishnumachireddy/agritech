import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AgriLoader } from "@/components/ui/agri-loader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { MapPin, IndianRupee, Package, Wheat, ShoppingCart } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { mergeFarmerProfiles } from "@/lib/farmers";
import { contextService } from "@/services/voice/ContextService";

interface MarketItem {
  farmer_id: string;
  farmer_name: string;
  region: string | null;
  crop_name: string;
  total_yield: number;
  expected_price: number;
  farming_type: string;
}

const AgriMarket = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<MarketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cropFilter, setCropFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [sortBy, setSortBy] = useState("price_asc");

  // Order modal state
  const [orderItem, setOrderItem] = useState<MarketItem | null>(null);
  const [orderQty, setOrderQty] = useState("");
  const [ordering, setOrdering] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [profilesRes, detailsRes, cropsRes] = await Promise.all([
          supabase.rpc("get_public_farmer_profiles"),
          supabase.from("farmer_details").select("*"),
          supabase.from("crops").select("*"),
        ]);

        const profiles = Array.isArray(profilesRes.data) ? profilesRes.data : [];
        const details = Array.isArray(detailsRes.data) ? detailsRes.data : [];
        const cropsList = Array.isArray(cropsRes.data) ? cropsRes.data : [];

        const mergedFarmers = mergeFarmerProfiles(profiles, details, cropsList);
        const itemsFromFarmers: MarketItem[] = [];

        for (const farmer of mergedFarmers) {
          if (farmer.listings.length > 0) {
            for (const listing of farmer.listings) {
              itemsFromFarmers.push({
                farmer_id: farmer.id,
                farmer_name: farmer.full_name,
                region: listing.location || listing.region || farmer.region,
                crop_name: listing.name || listing.crop_name || listing.crop_type || "Produce",
                total_yield: Number(listing.available_quantity ?? listing.quantity ?? 0),
                expected_price: Number(listing.price ?? listing.expected_price ?? 0),
                farming_type: farmer.farming_type || "Not specified",
              });
            }
          } else if (farmer.primary_crop) {
            itemsFromFarmers.push({
              farmer_id: farmer.id,
              farmer_name: farmer.full_name,
              region: farmer.region,
              crop_name: farmer.primary_crop,
              total_yield: farmer.total_yield ?? 0,
              expected_price: farmer.expected_price ?? 0,
              farming_type: farmer.farming_type || "Not specified",
            });
          }
        }

        setItems(itemsFromFarmers);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const crops = useMemo(() => [...new Set(items.map((i) => i.crop_name))], [items]);
  const regions = useMemo(() => [...new Set(items.map((i) => i.region).filter(Boolean))], [items]);

  const filtered = useMemo(() => {
    let result = items;
    if (cropFilter !== "all") result = result.filter((i) => i.crop_name === cropFilter);
    if (regionFilter !== "all") result = result.filter((i) => i.region === regionFilter);
    if (sortBy === "price_asc") result = [...result].sort((a, b) => a.expected_price - b.expected_price);
    if (sortBy === "price_desc") result = [...result].sort((a, b) => b.expected_price - a.expected_price);
    if (sortBy === "yield_desc") result = [...result].sort((a, b) => b.total_yield - a.total_yield);
    if (sortBy === "yield_asc") result = [...result].sort((a, b) => a.total_yield - b.total_yield);
    return result;
  }, [items, cropFilter, regionFilter, sortBy]);

  useEffect(() => {
    const mapRec = (m: MarketItem) => ({
      name: m.crop_name,
      price: m.expected_price,
      unit: "kg",
      quantity: m.total_yield,
      farmer_name: m.farmer_name,
      region: m.region,
      farming_type: m.farming_type,
      farmer_id: m.farmer_id,
    });
    contextService.setScreenData("agriMarket", {
      allRecords: items.map(mapRec),
      visibleRecords: filtered.map(mapRec),
      filters: { crop: cropFilter, region: regionFilter, sortBy },
      selectedItem: orderItem ? mapRec(orderItem) : null,
      availableActions: ["filter_crop", "filter_region", "sort_price", "place_order"],
    });
  }, [items, filtered, cropFilter, regionFilter, sortBy, orderItem]);

  const handlePlaceOrder = async () => {
    if (!user || !orderItem) return;
    const qty = parseFloat(orderQty);
    if (!qty || qty <= 0) {
      toast.error("Enter a valid quantity");
      return;
    }
    setOrdering(true);
    const totalPrice = qty * orderItem.expected_price;

    const resolvedCropId = (orderItem as { id?: string; crop_id?: string }).crop_id || (orderItem as { id?: string }).id || undefined;
    const { error } = await supabase.from("orders").insert({
      consumer_id: user.id,
      farmer_id: orderItem.farmer_id,
      ...(resolvedCropId ? { crop_id: resolvedCropId } : {}),
      crop_name: orderItem.crop_name,
      quantity: qty,
      price_per_kg: orderItem.expected_price,
      total_price: totalPrice,
      status: "pending",
    });

    setOrdering(false);
    if (error) {
      toast.error("Failed to place order: " + error.message);
      return;
    }
    toast.success(`Order placed for ${qty} kg of ${orderItem.crop_name}.`);
    setOrderItem(null);
    setOrderQty("");
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-foreground">Agri Market</h1>
        <p className="text-muted-foreground text-xs sm:text-sm">Browse available crops from registered farmers</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 sm:gap-3">
        <Select value={cropFilter} onValueChange={setCropFilter}>
          <SelectTrigger className="w-[calc(50%-4px)] sm:w-[160px] h-10"><SelectValue placeholder="Filter by Crop" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Crops</SelectItem>
            {crops.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={regionFilter} onValueChange={setRegionFilter}>
          <SelectTrigger className="w-[calc(50%-4px)] sm:w-[160px] h-10"><SelectValue placeholder="Filter by Region" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Regions</SelectItem>
            {regions.map((r) => <SelectItem key={r!} value={r!}>{r}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="w-full sm:w-[180px] h-10"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="price_asc">Price: Low → High</SelectItem>
            <SelectItem value="price_desc">Price: High → Low</SelectItem>
            <SelectItem value="yield_desc">Yield: High → Low</SelectItem>
            <SelectItem value="yield_asc">Yield: Low → High</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="py-12 flex justify-center">
          <AgriLoader variant="market" size="lg" layout="stack" label="Fetching market prices..." />
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-sm">No crops available.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item, idx) => (
            <Card key={`${item.farmer_id}-${idx}`} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-1.5 flex-wrap">
                  <CardTitle className="text-base flex items-center gap-1.5 min-w-0">
                    <Wheat className="w-4 h-4 text-primary flex-shrink-0" />
                    <span className="truncate">{item.crop_name}</span>
                  </CardTitle>
                  <Badge variant="secondary" className="text-[10px]">{item.farming_type}</Badge>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground">{item.farmer_name}</p>
              </CardHeader>
              <CardContent className="space-y-2 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-muted-foreground"><MapPin className="w-3.5 h-3.5" /> Region</span>
                  <span>{item.region || "N/A"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-muted-foreground"><Package className="w-3.5 h-3.5" /> Available Yield</span>
                  <span>{item.total_yield} kg</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-muted-foreground"><IndianRupee className="w-3.5 h-3.5" /> Price/kg</span>
                  <span className="font-semibold">₹{item.expected_price}</span>
                </div>
                <Button
                  className="w-full mt-2 h-9 touch-target"
                  size="sm"
                  onClick={() => { setOrderItem(item); setOrderQty(""); }}
                >
                  <ShoppingCart className="w-4 h-4 mr-1" /> Request Order
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Order Modal */}
      <Dialog open={!!orderItem} onOpenChange={(open) => { if (!open) setOrderItem(null); }}>
        <DialogContent className="w-[95vw] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">Place Order — {orderItem?.crop_name}</DialogTitle>
          </DialogHeader>
          {orderItem && (
            <div className="space-y-4">
              <div className="text-xs sm:text-sm text-muted-foreground">
                Farmer: <span className="text-foreground font-medium">{orderItem.farmer_name}</span>
              </div>
              <div className="text-xs sm:text-sm text-muted-foreground">
                Price: <span className="text-foreground font-medium">₹{orderItem.expected_price}/kg</span>
              </div>
              <div className="space-y-2">
                <Label className="text-xs sm:text-sm">Quantity (kg)</Label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={orderQty}
                  onChange={(e) => setOrderQty(e.target.value)}
                  placeholder="Enter quantity in kg"
                  className="h-10 text-sm"
                />
              </div>
              {orderQty && parseFloat(orderQty) > 0 && (
                <div className="bg-muted rounded-md p-3 text-xs sm:text-sm">
                  <div className="flex justify-between">
                    <span>Total Price</span>
                    <span className="font-bold text-foreground">
                      ₹{(parseFloat(orderQty) * orderItem.expected_price).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setOrderItem(null)} className="h-9 touch-target">Cancel</Button>
            <Button onClick={handlePlaceOrder} disabled={ordering} className="h-9 touch-target">
              {ordering ? "Placing..." : "Confirm Order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AgriMarket;
