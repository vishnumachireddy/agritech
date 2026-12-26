import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AgriLoader } from "@/components/ui/agri-loader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckCircle, Circle, Package, Truck, Box, ShoppingCart, MapPin, Phone, MessageCircle, ArrowLeft, Clock } from "lucide-react";
import { toast } from "sonner";
import LiveTrackingMap from "@/components/LiveTrackingMap";
import { API_BASE } from "@/config";

const STEPS = [
  { key: "pending", label: "Placed", icon: ShoppingCart },
  { key: "accepted", label: "Accepted", icon: CheckCircle },
  { key: "packed", label: "Packed", icon: Box },
  { key: "out_for_delivery", label: "In transit", icon: Truck },
  { key: "delivered", label: "Delivered", icon: Package },
];

interface OrderDetail {
  id: string;
  crop_name: string;
  quantity: number;
  price_per_kg: number;
  total_price: number;
  status: string;
  created_at: string;
  farmer_name: string;
  farmer_id: string;
  farmer_phone?: string;
}

const OrderTracking = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const { user } = useAuth();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tracking, setTracking] = useState<{ current_latitude: number; current_longitude: number } | null>(null);
  const [consumerLocation, setConsumerLocation] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!user) return;
    const saveConsumerLocation = async () => {
      const { data: profile } = await supabase
        .from("profiles")
        .select("latitude, longitude")
        .eq("id", user.id)
        .single();

      if (profile?.latitude && profile?.longitude) {
        setConsumerLocation({ lat: Number(profile.latitude), lng: Number(profile.longitude) });
        return;
      }

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            setConsumerLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            await supabase
              .from("profiles")
              .update({ latitude: pos.coords.latitude, longitude: pos.coords.longitude } as any)
              .eq("id", user.id);
          },
          () => {
            setConsumerLocation({ lat: 28.6139, lng: 77.209 });
            toast.info("Using default location. Update your profile for accurate tracking.");
          }
        );
      } else {
        setConsumerLocation({ lat: 28.6139, lng: 77.209 });
      }
    };
    saveConsumerLocation();
  }, [user]);

  const fetchOrder = async () => {
    if (!orderId || !user) return;
    const { data } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .eq("consumer_id", user.id)
      .single();

    if (!data) {
      setLoading(false);
      return;
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, phone")
      .eq("id", data.farmer_id)
      .single();

    setOrder({
      id: data.id,
      crop_name: data.crop_name || "",
      quantity: data.quantity,
      price_per_kg: data.price_per_kg || 0,
      total_price: data.total_price,
      status: data.status,
      created_at: data.created_at,
      farmer_name: profile?.full_name || "Unknown",
      farmer_id: data.farmer_id,
      farmer_phone: profile?.phone || undefined,
    });
    setLoading(false);

    if (data.status === "out_for_delivery") {
      const { data: trackData } = await supabase
        .from("delivery_tracking")
        .select("current_latitude, current_longitude")
        .eq("order_id", orderId)
        .single();
      if (trackData) setTracking(trackData);
    }
  };

  const simulateStatusUpdate = async (newStatus: string) => {
    if (!order) return;
    try {
      const res = await fetch(`${API_BASE}/orders?id=${order.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      toast.success(`Order status updated to ${newStatus.replace(/_/g, " ")}`);
      await fetchOrder();
    } catch (e: any) {
      toast.error(e.message || "Failed to update order status");
    }
  };

  useEffect(() => {
    fetchOrder();

    const handleDbChange = (event: any) => {
      const table = event?.detail?.table;
      if (table === "orders" || table === "delivery_tracking") fetchOrder();
    };
    window.addEventListener("supabase_db_change", handleDbChange);

    const orderChannel = supabase
      .channel(`order-${orderId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${orderId}` },
        (payload: any) => {
          const newStatus = payload.new?.status;
          if (newStatus === "out_for_delivery") toast.info("Your order is out for delivery");
          else if (newStatus === "delivered") toast.success("Your order has been delivered");
          fetchOrder();
        }
      )
      .subscribe();

    const trackChannel = supabase
      .channel(`tracking-${orderId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "delivery_tracking" },
        (payload: any) => {
          if (payload.new?.order_id === orderId) {
            setTracking({
              current_latitude: payload.new.current_latitude,
              current_longitude: payload.new.current_longitude,
            });
          }
        }
      )
      .subscribe();

    const interval = setInterval(() => {
      fetchOrder();
    }, 4000);

    return () => {
      window.removeEventListener("supabase_db_change", handleDbChange);
      supabase.removeChannel(orderChannel);
      supabase.removeChannel(trackChannel);
      clearInterval(interval);
    };
  }, [orderId, user]);

  if (loading) {
    return (
      <div className="py-12 flex justify-center">
        <AgriLoader variant="delivery" size="lg" layout="stack" label="Updating delivery status..." />
      </div>
    );
  }
  if (!order) return <p className="text-destructive text-sm py-12 text-center">Order not found.</p>;

  const currentStepIdx = order.status === "rejected" ? -1 : STEPS.findIndex((s) => s.key === order.status);

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl mx-auto">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <Link to="/consumer/orders" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-2">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} /> All orders
          </Link>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Order #{order.id.slice(0, 8)}
          </h1>
        </div>
        <Badge variant={order.status === "rejected" ? "destructive" : order.status === "delivered" ? "default" : "secondary"} className="capitalize self-start sm:self-auto">
          {order.status.replace(/_/g, " ")}
        </Badge>
      </div>

      {/* Order Summary */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>Order summary</CardTitle>
        </CardHeader>
        <CardContent className="pt-5 grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Crop</p>
            <p className="font-medium text-foreground mt-0.5">{order.crop_name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Farmer</p>
            <p className="font-medium text-foreground mt-0.5">{order.farmer_name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Placed</p>
            <p className="meta-mono text-xs text-foreground mt-1">{new Date(order.created_at).toLocaleDateString("en-IN")}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Quantity</p>
            <p className="tabular-nums text-foreground mt-0.5">{order.quantity} kg</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Rate</p>
            <p className="meta-mono text-foreground mt-0.5">₹{order.price_per_kg}/kg</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="font-medium tabular-nums text-foreground mt-0.5">₹{Number(order.total_price).toLocaleString("en-IN")}</p>
          </div>
        </CardContent>
      </Card>

      {order.status !== "delivered" && order.status !== "rejected" && order.farmer_phone && (
        <div className="flex gap-2.5">
          <Button variant="outline" size="sm" className="flex-1 h-10" onClick={() => window.open(`tel:${order.farmer_phone}`)}>
            <Phone className="w-4 h-4" strokeWidth={1.5} /> Call farmer
          </Button>
          <Button variant="outline" size="sm" className="flex-1 h-10" onClick={() => window.open(`sms:${order.farmer_phone}`)}>
            <MessageCircle className="w-4 h-4" strokeWidth={1.5} /> Message farmer
          </Button>
        </div>
      )}

      {/* Progress steps */}
      {order.status !== "rejected" && (
        <Card>
          <CardHeader className="pb-4">
            <CardTitle>Delivery progress</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto no-scrollbar pb-6">
            <div className="flex items-center justify-between min-w-[360px] px-2">
              {STEPS.map((step, idx) => {
                const isCompleted = idx <= currentStepIdx;
                const isCurrent = idx === currentStepIdx;
                return (
                  <div key={step.key} className="flex flex-col items-center relative flex-1">
                    {idx > 0 && (
                      <div className={`absolute top-4 -left-1/2 w-full h-px ${idx <= currentStepIdx ? "bg-primary" : "bg-border"}`} />
                    )}
                    <div
                      className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center border ${
                        isCompleted
                          ? "bg-primary border-primary text-primary-foreground"
                          : "bg-background border-border text-muted-foreground"
                      } ${isCurrent ? "ring-4 ring-primary/15" : ""}`}
                    >
                      {isCompleted ? <CheckCircle className="w-4 h-4" strokeWidth={1.5} /> : <Circle className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    </div>
                    <span className={`text-xs mt-2 text-center whitespace-nowrap ${isCompleted ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {order.status === "pending" && (
        <div className="p-4 bg-card border border-agri-amber/30 rounded-xl text-xs space-y-1.5">
          <p className="font-medium text-agri-amber inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} /> Awaiting farmer acceptance
          </p>
          <p className="text-muted-foreground leading-relaxed">
            Your order with <span className="text-foreground font-medium">{order.farmer_name}</span> must be accepted from the farmer orders console.
          </p>
        </div>
      )}

      {/* Demo producer controls */}
      {order.status !== "delivered" && order.status !== "rejected" && (
        <Card className="border-dashed">
          <CardHeader className="py-4 pb-2 flex flex-row items-center justify-between gap-2 space-y-0">
            <span className="text-xs font-medium text-foreground">Demo producer controls</span>
            <span className="text-xs text-muted-foreground">Advance order stage for testing</span>
          </CardHeader>
          <CardContent className="pb-4 pt-2 flex flex-wrap gap-2">
            {order.status === "pending" && (
              <Button size="sm" variant="outline" onClick={() => simulateStatusUpdate("accepted")}>
                <CheckCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> Accept order
              </Button>
            )}
            {order.status === "accepted" && (
              <Button size="sm" variant="outline" onClick={() => simulateStatusUpdate("packed")}>
                <Box className="w-3.5 h-3.5" strokeWidth={1.5} /> Mark packed
              </Button>
            )}
            {order.status === "packed" && (
              <Button size="sm" variant="outline" onClick={() => simulateStatusUpdate("out_for_delivery")}>
                <Truck className="w-3.5 h-3.5" strokeWidth={1.5} /> Start delivery
              </Button>
            )}
            {order.status === "out_for_delivery" && (
              <Button size="sm" variant="outline" onClick={() => simulateStatusUpdate("delivered")}>
                <CheckCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> Mark delivered
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {order.status === "packed" && (
        <Card>
          <CardContent className="py-8 text-center">
            <Box className="w-7 h-7 mx-auto mb-2.5 text-muted-foreground" strokeWidth={1.5} />
            <p className="text-foreground font-medium text-sm">Order packed</p>
            <p className="text-xs text-muted-foreground mt-1">The live map appears once delivery starts.</p>
          </CardContent>
        </Card>
      )}

      {order.status === "delivered" && (
        <Card>
          <CardContent className="py-8 text-center">
            <CheckCircle className="w-7 h-7 mx-auto mb-2.5 text-primary" strokeWidth={1.5} />
            <p className="text-foreground font-medium text-base">Order delivered</p>
            <p className="text-xs text-muted-foreground mt-1">Delivery has been confirmed for this order.</p>
          </CardContent>
        </Card>
      )}

      {order.status === "out_for_delivery" && consumerLocation && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" strokeWidth={1.5} /> Live delivery tracking
            </CardTitle>
          </CardHeader>
          <CardContent>
            <LiveTrackingMap
              orderId={order.id}
              consumerLat={consumerLocation.lat}
              consumerLng={consumerLocation.lng}
              initialFarmerLat={tracking?.current_latitude || 0}
              initialFarmerLng={tracking?.current_longitude || 0}
              farmerPhone={order.farmer_phone}
              farmerName={order.farmer_name}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default OrderTracking;
