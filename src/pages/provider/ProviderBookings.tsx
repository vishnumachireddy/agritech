import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, Plane, CheckCircle2, Clock, MapPin, Calendar, XCircle, Play } from "lucide-react";
import { API_BASE } from "@/config";

interface SprayBooking {
  id: string;
  booking_id: string;
  farmer_id: string;
  farmer_name: string;
  farmer_phone: string;
  spray_type: string;
  crop: string;
  field_area: number;
  area_unit: string;
  booking_date: string;
  preferred_time: string;
  field_location: string;
  additional_notes?: string;
  provider_id: string;
  provider_name: string;
  provider_phone: string;
  provider_rate: number;
  estimated_cost: number;
  status: string;
  created_at: string;
}

const ProviderBookings = () => {
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const fetchProviderBookings = async () => {
    try {
      const res = await fetch(`${API_BASE}/drone-bookings`);
      if (res.ok) {
        const data = await res.json();
        setBookings(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error("fetchProviderBookings error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProviderBookings();
    const handleDbChange = (event: any) => {
      const table = event?.detail?.table;
      if (table === "drone_bookings" || table === "spray_providers") {
        fetchProviderBookings();
      }
    };
    window.addEventListener("supabase_db_change", handleDbChange);
    return () => window.removeEventListener("supabase_db_change", handleDbChange);
  }, []);

  const handleUpdateStatus = async (bookingId: string, newStatus: string) => {
    setUpdatingId(bookingId);
    try {
      const res = await fetch(`${API_BASE}/drone-bookings/${bookingId}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || "Failed to update booking status");
      }

      toast.success(`Booking status updated to ${newStatus.replace(/_/g, " ").toLowerCase()}`);
      fetchProviderBookings();
    } catch (err: any) {
      toast.error(err.message || "Status update failed");
    } finally {
      setUpdatingId(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status?.toUpperCase()) {
      case "PENDING":
        return <Badge variant="outline" className="border-agri-amber/40 text-agri-amber bg-agri-amber/10 gap-1"><Clock className="w-3 h-3" strokeWidth={1.5} /> Requested</Badge>;
      case "ACCEPTED":
        return <Badge variant="outline" className="border-agri-blue/40 text-agri-blue bg-agri-blue/10 gap-1"><CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Accepted</Badge>;
      case "SCHEDULED":
        return <Badge variant="secondary" className="gap-1"><Calendar className="w-3 h-3" strokeWidth={1.5} /> Scheduled</Badge>;
      case "IN_PROGRESS":
        return <Badge variant="outline" className="border-agri-orange/40 text-agri-orange bg-agri-orange/10 gap-1"><Plane className="w-3 h-3" strokeWidth={1.5} /> In progress</Badge>;
      case "COMPLETED":
        return <Badge variant="default" className="gap-1"><CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Completed</Badge>;
      case "REJECTED":
        return <Badge variant="destructive" className="gap-1"><XCircle className="w-3 h-3" strokeWidth={1.5} /> Rejected</Badge>;
      case "CANCELLED":
        return <Badge variant="outline" className="gap-1"><XCircle className="w-3 h-3" strokeWidth={1.5} /> Cancelled</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-primary" strokeWidth={1.5} />
        <span>Loading operator dispatch queue...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Spray Operator Queue
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review incoming field spraying requests and advance booking status live.
          </p>
        </div>
        <span className="meta-mono text-xs text-muted-foreground">
          {bookings.length} booking{bookings.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {bookings.length === 0 ? (
          <Card className="col-span-full border-dashed">
            <CardContent className="py-12 text-center text-muted-foreground">
              <Plane className="w-8 h-8 mx-auto mb-3 opacity-30" strokeWidth={1.5} />
              <p className="font-medium text-sm text-foreground">No spray bookings assigned</p>
              <p className="text-xs mt-1">New farmer spray requests will appear here automatically.</p>
            </CardContent>
          </Card>
        ) : (
          bookings.map((b) => (
            <Card key={b.id} className="overflow-hidden border-border card-shadow">
              <CardHeader className="bg-surface-deep border-b border-border pb-3">
                <div className="flex flex-col xs:flex-row xs:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{b.spray_type}</p>
                    <CardTitle className="text-base font-medium truncate mt-0.5">{b.crop}</CardTitle>
                    <CardDescription className="text-xs truncate">
                      {b.farmer_name} · <span className="meta-mono">{b.farmer_phone}</span>
                    </CardDescription>
                  </div>
                  <div className="shrink-0">{getStatusBadge(b.status)}</div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-3 text-xs bg-background p-3.5 rounded-lg border border-border">
                  <div>
                    <span className="text-muted-foreground block">Field area</span>
                    <span className="font-medium text-foreground text-sm tabular-nums">{b.field_area} acres</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Estimated fee</span>
                    <span className="font-medium text-primary text-sm tabular-nums">₹{b.estimated_cost}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Date</span>
                    <span className="meta-mono text-foreground">{new Date(b.booking_date).toLocaleDateString("en-IN")}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Time slot</span>
                    <span className="text-foreground">{b.preferred_time}</span>
                  </div>
                </div>

                <div className="space-y-2 text-xs text-muted-foreground">
                  <p className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span className="text-foreground">{b.field_location}</span>
                  </p>
                  {b.additional_notes && (
                    <p className="bg-background p-2.5 rounded-lg border border-agri-amber/30 text-muted-foreground">
                      <span className="font-medium text-foreground">Notes: </span>
                      {b.additional_notes}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-border flex flex-wrap gap-2">
                  {b.status === "PENDING" && (
                    <>
                      <Button size="sm" disabled={updatingId === b.id} onClick={() => handleUpdateStatus(b.id, "ACCEPTED")} className="flex-1 h-9">
                        {updatingId === b.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} /> : <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                        Accept request
                      </Button>
                      <Button size="sm" variant="outline" disabled={updatingId === b.id} onClick={() => handleUpdateStatus(b.id, "REJECTED")} className="flex-1 h-9 text-destructive hover:text-destructive">
                        <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> Reject
                      </Button>
                    </>
                  )}

                  {b.status === "ACCEPTED" && (
                    <Button size="sm" disabled={updatingId === b.id} onClick={() => handleUpdateStatus(b.id, "SCHEDULED")} className="w-full h-9">
                      {updatingId === b.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} /> : <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      Schedule crew
                    </Button>
                  )}

                  {b.status === "SCHEDULED" && (
                    <Button size="sm" disabled={updatingId === b.id} onClick={() => handleUpdateStatus(b.id, "IN_PROGRESS")} className="w-full h-9">
                      {updatingId === b.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} /> : <Play className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      Start spraying
                    </Button>
                  )}

                  {b.status === "IN_PROGRESS" && (
                    <Button size="sm" disabled={updatingId === b.id} onClick={() => handleUpdateStatus(b.id, "COMPLETED")} className="w-full h-9">
                      {updatingId === b.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} /> : <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      Mark completed
                    </Button>
                  )}

                  {(b.status === "COMPLETED" || b.status === "REJECTED" || b.status === "CANCELLED") && (
                    <span className="text-xs text-muted-foreground w-full text-center py-1">
                      Final status: {b.status.toLowerCase()}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
};

export default ProviderBookings;
