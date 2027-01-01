import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  Droplets,
  IndianRupee,
  Layers,
  MapPin,
  Package,
  Ruler,
  ShoppingCart,
  Sprout,
  Wheat,
} from "lucide-react";
import {
  formatFarmerLocation,
  getFarmerInitials,
  type FarmerCropListing,
  type FarmerProfileRecord,
} from "@/lib/farmers";

interface FarmerProfileDialogProps {
  farmer: FarmerProfileRecord | null;
  onClose: () => void;
  onOrderListing?: (listing: FarmerCropListing, farmer: FarmerProfileRecord) => void;
}

function formatJoinedDate(iso: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function formatNumber(val: number | null, unit: string): string {
  if (val === null) return "Not specified";
  return `${val.toLocaleString("en-IN")} ${unit}`;
}

export function FarmerProfileDialog({ farmer, onClose, onOrderListing }: FarmerProfileDialogProps) {
  const joined = farmer ? formatJoinedDate(farmer.created_at) : null;

  const detailRows = farmer
    ? [
        { label: "Primary crop", value: farmer.primary_crop || "Not specified", icon: Wheat },
        { label: "Secondary crop", value: farmer.secondary_crop || "Not specified", icon: Sprout },
        { label: "Land area", value: formatNumber(farmer.land_area, "acres"), icon: Ruler },
        { label: "Total yield", value: formatNumber(farmer.total_yield, "kg"), icon: Package },
        { label: "Monthly production", value: formatNumber(farmer.monthly_production, "kg"), icon: Package },
        {
          label: "Expected price",
          value: farmer.expected_price !== null ? `₹${farmer.expected_price.toLocaleString("en-IN")}/kg` : "Not specified",
          icon: IndianRupee,
        },
        { label: "Water availability", value: farmer.water_availability || "Not specified", icon: Droplets },
        { label: "Irrigation type", value: farmer.irrigation_type || "Not specified", icon: Droplets },
        { label: "Soil type", value: farmer.soil_type || "Not specified", icon: Layers },
        { label: "Harvest cycle", value: farmer.harvest_cycle || "Not specified", icon: Calendar },
        {
          label: "Experience",
          value: farmer.years_of_experience !== null ? `${farmer.years_of_experience} years` : "Not specified",
          icon: Calendar,
        },
      ]
    : [];

  return (
    <Dialog open={Boolean(farmer)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[95vw] sm:max-w-2xl max-h-[88vh] overflow-y-auto p-5 sm:p-6">
        {farmer && (
          <div className="space-y-5">
            <DialogHeader className="text-left space-y-3">
              <div className="flex items-start gap-3.5 pr-6">
                {farmer.avatar_url ? (
                  <img
                    src={farmer.avatar_url}
                    alt={farmer.full_name}
                    className="w-12 h-12 rounded-full object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-muted border border-border flex items-center justify-center text-sm font-medium text-foreground shrink-0">
                    {getFarmerInitials(farmer.full_name)}
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <DialogTitle className="text-lg font-display font-medium tracking-tight text-foreground">
                      {farmer.full_name}
                    </DialogTitle>
                    {farmer.farming_type && (
                      <Badge variant="secondary" className="text-[11px] font-normal">
                        {farmer.farming_type}
                      </Badge>
                    )}
                  </div>
                  <DialogDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      {formatFarmerLocation(farmer)}
                    </span>
                    {farmer.farm_name && <span>{farmer.farm_name}</span>}
                    {joined && <span>Joined {joined}</span>}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted-foreground">Crops grown</h3>
              {farmer.crop_names.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {farmer.crop_names.map((crop) => (
                    <Badge key={crop} variant="outline" className="text-xs font-normal gap-1">
                      <Wheat className="w-3 h-3 text-muted-foreground" strokeWidth={1.5} />
                      {crop}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No crops listed yet.</p>
              )}
            </section>

            <section className="space-y-2.5">
              <h3 className="text-xs font-medium text-muted-foreground">Farm profile</h3>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 rounded-lg border border-border divide-y sm:divide-y-0 divide-border bg-card">
                {detailRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:border-b border-border last:border-b-0 text-xs"
                  >
                    <dt className="inline-flex items-center gap-1.5 text-muted-foreground shrink-0">
                      <row.icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      {row.label}
                    </dt>
                    <dd className="font-medium text-foreground tabular-nums text-right truncate">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium text-muted-foreground">
                  Active produce listings ({farmer.listings.length})
                </h3>
              </div>

              {farmer.listings.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-4 text-xs text-muted-foreground">
                  This farmer has not published active marketplace listings yet.
                </div>
              ) : (
                <div className="rounded-lg border border-border divide-y divide-border">
                  {farmer.listings.map((listing, idx) => {
                    const cropTitle = listing.name || listing.crop_name || listing.crop_type || "Produce listing";
                    const unit = listing.unit || "kg";
                    const qty = listing.available_quantity ?? listing.quantity ?? null;
                    const price = listing.price ?? listing.expected_price ?? null;
                    return (
                      <div
                        key={listing.id || `${farmer.id}-${cropTitle}-${idx}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium text-foreground truncate">{cropTitle}</p>
                            {listing.grade && (
                              <Badge variant="outline" className="text-[10px] font-normal">
                                Grade {listing.grade}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {qty !== null ? `${Number(qty).toLocaleString("en-IN")} ${unit} available` : "Quantity not specified"}
                            {price !== null ? ` · ₹${Number(price).toLocaleString("en-IN")}/${unit}` : ""}
                            {listing.location || listing.region ? ` · ${listing.location || listing.region}` : ""}
                          </p>
                        </div>
                        {onOrderListing && price !== null && (
                          <Button
                            size="sm"
                            className="h-8 text-xs gap-1.5 shrink-0"
                            onClick={() => onOrderListing(listing, farmer)}
                          >
                            <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.5} />
                            Order
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <p className="text-[11px] text-muted-foreground border-t border-border pt-3">
              Private contact details are protected and shared only with active order counterparties.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
