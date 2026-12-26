import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MapPin, Package, ShoppingCart, TrendingUp } from "lucide-react";

export interface MarketCrop {
  farmer_id: string;
  farmer_name: string;
  region: string | null;
  crop_name: string;
  total_yield: number;
  expected_price: number;
  farming_type: string;
  latitude: number | null;
  longitude: number | null;
  demand_level: "high" | "stable";
  distance_km: number | null;
}

interface CropCardProps {
  item: MarketCrop;
  onBuyNow: (item: MarketCrop) => void;
  onBulkOrder: (item: MarketCrop) => void;
}

const CropCard = ({ item, onBuyNow, onBulkOrder }: CropCardProps) => (
  <Card className="border-border card-shadow flex flex-col">
    <CardHeader className="pb-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="text-base font-medium text-foreground truncate">{item.crop_name}</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">{item.farmer_name}</p>
        </div>
        <Badge variant="secondary" className="shrink-0">{item.farming_type}</Badge>
      </div>
      <div className="flex items-center gap-2 pt-2">
        {item.demand_level === "high" ? (
          <Badge variant="outline" className="border-agri-orange/40 text-agri-orange bg-agri-orange/10 gap-1">
            <TrendingUp className="w-3 h-3" strokeWidth={1.5} /> High demand
          </Badge>
        ) : (
          <Badge variant="outline">Stable demand</Badge>
        )}
      </div>
    </CardHeader>
    <CardContent className="space-y-3 text-xs flex-1 flex flex-col justify-between">
      <div className="space-y-2 p-3 rounded-lg border border-border bg-background">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <MapPin className="w-3.5 h-3.5" strokeWidth={1.5} /> Region
          </span>
          <span className="text-foreground truncate">{item.region || "N/A"}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Package className="w-3.5 h-3.5" strokeWidth={1.5} /> Available
          </span>
          <span className="tabular-nums text-foreground">{item.total_yield.toLocaleString("en-IN")} kg</span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border">
          <span className="text-muted-foreground">Rate</span>
          <span className="meta-mono font-medium text-sm text-foreground">₹{item.expected_price}/kg</span>
        </div>
        {item.distance_km !== null && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Distance</span>
            <span className="meta-mono text-muted-foreground">{item.distance_km.toFixed(1)} km</span>
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <Button size="sm" className="flex-1 h-9" onClick={() => onBuyNow(item)}>
          <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.5} /> Buy now
        </Button>
        <Button size="sm" variant="outline" className="flex-1 h-9" onClick={() => onBulkOrder(item)}>
          Bulk order
        </Button>
      </div>
    </CardContent>
  </Card>
);

export default CropCard;
