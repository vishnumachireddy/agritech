import { Card, CardContent } from "@/components/ui/card";

interface StatsProps {
  totalCrops: number;
  avgPrice: number;
  activeFarmers: number;
  totalQuantity: number;
  loading: boolean;
}

const StatCard = ({ label, value, loading }: { label: string; value: string; loading: boolean }) => (
  <Card className="border-border card-shadow">
    <CardContent className="p-5 flex flex-col justify-between min-h-[100px]">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl sm:text-[26px] font-medium tracking-[-0.02em] tabular-nums text-foreground mt-2">
        {loading ? "—" : value}
      </p>
    </CardContent>
  </Card>
);

const MarketplaceStats = ({ totalCrops, avgPrice, activeFarmers, totalQuantity, loading }: StatsProps) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
    <StatCard label="Available crops" value={String(totalCrops)} loading={loading} />
    <StatCard label="Average rate" value={`₹${avgPrice.toFixed(0)}/kg`} loading={loading} />
    <StatCard label="Active farmers" value={String(activeFarmers)} loading={loading} />
    <StatCard label="Listed quantity" value={`${totalQuantity.toLocaleString("en-IN")} kg`} loading={loading} />
  </div>
);

export default MarketplaceStats;
