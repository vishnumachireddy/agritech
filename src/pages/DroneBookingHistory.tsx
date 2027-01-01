import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Plane,
  Plus,
  RefreshCw,
  Search,
  Wrench,
  XCircle,
} from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import { API_BASE } from "@/config";
import { contextService } from "@/services/voice/ContextService";

export interface SprayBooking {
  id: string;
  booking_id: string;
  spray_type: string;
  crop: string;
  field_area: number;
  area_unit: string;
  booking_date: string;
  preferred_time: string;
  field_location: string;
  additional_notes?: string;
  rejection_reason?: string;
  cancellation_reason?: string;
  provider_id: string;
  provider_name: string;
  provider_phone: string;
  provider_rate: number;
  estimated_cost: number;
  status: string;
  created_at: string;
}

const STATUS_FILTERS = [
  "ALL",
  "PENDING",
  "ACCEPTED",
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
] as const;

const getStatusBadge = (status: string) => {
  switch (status?.toUpperCase()) {
    case "PENDING":
      return (
        <Badge variant="outline" className="border-agri-amber/40 text-agri-amber bg-agri-amber/10 gap-1">
          <Clock className="w-3 h-3" strokeWidth={1.5} /> Requested
        </Badge>
      );
    case "ACCEPTED":
      return (
        <Badge variant="outline" className="border-agri-blue/40 text-agri-blue bg-agri-blue/10 gap-1">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Accepted
        </Badge>
      );
    case "SCHEDULED":
      return (
        <Badge variant="secondary" className="gap-1">
          <Calendar className="w-3 h-3" strokeWidth={1.5} /> Scheduled
        </Badge>
      );
    case "IN_PROGRESS":
      return (
        <Badge variant="outline" className="border-agri-orange/40 text-agri-orange bg-agri-orange/10 gap-1">
          <Plane className="w-3 h-3" strokeWidth={1.5} /> In progress
        </Badge>
      );
    case "COMPLETED":
      return (
        <Badge variant="default" className="gap-1">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Completed
        </Badge>
      );
    case "REJECTED":
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="w-3 h-3" strokeWidth={1.5} /> Rejected
        </Badge>
      );
    case "CANCELLED":
      return (
        <Badge variant="outline" className="gap-1">
          <XCircle className="w-3 h-3" strokeWidth={1.5} /> Cancelled
        </Badge>
      );
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
};

const DroneBookingHistory = () => {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const fetchBookings = async () => {
    setApiError(null);
    try {
      const farmerId = user?.id;
      if (!farmerId) {
        setBookings([]);
        return;
      }
      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      const res = await fetch(`${API_BASE}/drone-bookings?farmer_id=${encodeURIComponent(farmerId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const list = await res.json();
      setBookings(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error("Failed to fetch booking history:", err);
      setApiError(err?.message || "Could not load booking history.");
      toast.error("Could not load booking history");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookings();
    const handleDbChange = (event: any) => {
      if (event?.detail?.table === "drone_bookings") fetchBookings();
    };
    const handleVoiceRefresh = () => fetchBookings();
    window.addEventListener("supabase_db_change", handleDbChange);
    window.addEventListener("agrosmart_voice_refresh", handleVoiceRefresh);
    return () => {
      window.removeEventListener("supabase_db_change", handleDbChange);
      window.removeEventListener("agrosmart_voice_refresh", handleVoiceRefresh);
    };
  }, [user]);

  const counts = useMemo(() => {
    const pendingCount = bookings.filter((b) => b.status?.toUpperCase() === "PENDING").length;
    const activeCount = bookings.filter((b) =>
      ["PENDING", "ACCEPTED", "SCHEDULED", "IN_PROGRESS"].includes(String(b.status || "").toUpperCase())
    ).length;
    const completedCount = bookings.filter((b) => b.status?.toUpperCase() === "COMPLETED").length;
    const rejectedCount = bookings.filter((b) =>
      ["REJECTED", "CANCELLED"].includes(String(b.status || "").toUpperCase())
    ).length;
    return { pendingCount, activeCount, completedCount, rejectedCount };
  }, [bookings]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      const matchesStatus = statusFilter === "ALL" || b.status?.toUpperCase() === statusFilter;
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        b.booking_id?.toLowerCase().includes(q) ||
        b.crop?.toLowerCase().includes(q) ||
        b.provider_name?.toLowerCase().includes(q) ||
        b.spray_type?.toLowerCase().includes(q) ||
        b.field_location?.toLowerCase().includes(q) ||
        b.rejection_reason?.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, searchQuery]);

  useEffect(() => {
    const rejectedRecords = bookings.filter((b) =>
      ["REJECTED", "CANCELLED"].includes(String(b.status || "").toUpperCase())
    );
    contextService.setScreenData("droneBookingHistory", {
      bookings,
      allRecords: bookings,
      visibleRecords: filtered,
      rejectedRecords,
      filters: { status: statusFilter },
      searchQuery,
      availableActions: ["filter_status", "search_bookings", "cancel_pending_booking", "new_booking"],
      apiError,
      ...counts,
    });
  }, [bookings, filtered, statusFilter, searchQuery, counts, apiError]);

  const handleCancelBooking = async (bookingId: string) => {
    setCancellingId(bookingId);
    try {
      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      const res = await fetch(`${API_BASE}/drone-bookings/${bookingId}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: "CANCELLED", notes: "Cancelled by farmer" }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || "Could not cancel booking");
      }
      toast.success("Booking cancelled");
      await fetchBookings();
    } catch (err: any) {
      toast.error(err.message || "Cancellation failed");
    } finally {
      setCancellingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <AgriLoader variant="plant" size="lg" layout="stack" label="Preparing your dashboard..." />
      </div>
    );
  }

  return (
    <div className="w-full space-y-6 animate-fade-in min-w-0">
      {/* Header */}
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <Link
            to="/farmer/spray-booking"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-2 transition-colors duration-150"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} /> Back to booking form
          </Link>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Drone &amp; Spray Booking History
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Complete record of your drone and motorized pump spray requests, operators, costs, and statuses.
          </p>
        </div>

        <Button asChild size="sm" className="self-start sm:self-auto shrink-0">
          <Link to="/farmer/spray-booking">
            <Plus className="w-4 h-4" strokeWidth={1.5} /> New booking
          </Link>
        </Button>
      </div>

      {/* API Error banner */}
      {apiError && (
        <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> Could not load bookings: {apiError}
          </span>
          <Button size="sm" variant="outline" onClick={fetchBookings} className="self-start sm:self-auto shrink-0 gap-1.5 border-destructive/40 text-destructive">
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </Button>
        </div>
      )}

      {/* Full-width summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: "Total bookings", value: bookings.length },
          { label: "Active requests", value: counts.activeCount },
          { label: "Completed", value: counts.completedCount },
          { label: "Rejected / cancelled", value: counts.rejectedCount },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-medium tabular-nums text-foreground">{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Search & Status filter bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:max-w-sm">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search crop, booking ID, operator, or location"
            aria-label="Search booking history"
            className="pl-9 h-10 bg-card"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`whitespace-nowrap px-3 py-1.5 rounded-lg text-xs border transition-colors duration-150 shrink-0 ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {st === "ALL" ? "All" : st.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
              </button>
            );
          })}
        </div>
      </div>

      {/* Full-width balanced grid — eliminates single-column whitespace */}
      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-muted-foreground text-sm">
            <Wrench className="w-8 h-8 mx-auto mb-3 opacity-30" strokeWidth={1.5} />
            <p className="font-medium text-foreground">No matching spray bookings</p>
            <p className="text-xs mt-1">
              {bookings.length === 0
                ? "Create your first drone or pump spray request to start tracking history here."
                : "Try adjusting your search query or status filter."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((b) => (
            <Card key={b.id} className="flex flex-col justify-between bg-card border-border">
              <CardContent className="p-5 flex-1 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{b.spray_type}</p>
                    <h2 className="font-medium text-foreground text-base truncate">{b.crop}</h2>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-muted-foreground shrink-0">{b.booking_id}</span>
                </div>

                <div>{getStatusBadge(b.status)}</div>

                <div className="grid grid-cols-2 gap-3 text-xs pt-3 border-t border-border">
                  <div>
                    <p className="text-muted-foreground">Area / date</p>
                    <p className="text-foreground tabular-nums mt-0.5 font-medium">
                      {b.field_area} ac · {new Date(b.booking_date).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-muted-foreground">Estimated cost</p>
                    <p className="font-medium text-foreground tabular-nums mt-0.5">
                      ₹{Number(b.estimated_cost || 0).toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>

                {b.preferred_time && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span className="truncate">{b.preferred_time}</span>
                  </p>
                )}

                <div className="text-xs space-y-1 text-muted-foreground">
                  <p className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span className="truncate">
                      {b.provider_name} · {b.provider_phone}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span className="truncate">{b.field_location}</span>
                  </p>
                </div>

                {b.rejection_reason && (
                  <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg p-2.5 leading-relaxed">
                    <strong>Rejection reason:</strong> {b.rejection_reason}
                  </p>
                )}

                {b.cancellation_reason && (
                  <p className="text-xs text-muted-foreground bg-muted border border-border rounded-lg p-2.5 leading-relaxed">
                    <strong>Cancellation reason:</strong> {b.cancellation_reason}
                  </p>
                )}

                {b.additional_notes && (
                  <p className="text-xs text-muted-foreground bg-background border border-border rounded-lg p-2.5 leading-relaxed">
                    {b.additional_notes}
                  </p>
                )}

                {b.status === "PENDING" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={cancellingId === b.id}
                    onClick={() => handleCancelBooking(b.id)}
                    className="w-full mt-auto text-destructive hover:text-destructive"
                  >
                    {cancellingId === b.id ? "Cancelling..." : "Cancel request"}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default DroneBookingHistory;
