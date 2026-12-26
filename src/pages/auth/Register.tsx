import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { BrandMark } from "@/components/BrandMark";
import { ArrowLeft, Eye, EyeOff, MapPin, Mail } from "lucide-react";
import { toast } from "sonner";
import { API_BASE } from "@/config";

const cropOptions = [
  "Rice", "Wheat", "Maize", "Sugarcane", "Cotton",
  "Soybean", "Groundnut", "Mustard", "Potato", "Tomato",
  "Onion", "Chilli", "Turmeric", "Banana", "Mango",
];

const Register = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [role, setRole] = useState<string>("farmer");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [showOtpDialog, setShowOtpDialog] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Farmer-specific fields
  const [primaryCrop, setPrimaryCrop] = useState("");
  const [secondaryCrop, setSecondaryCrop] = useState("");
  const [landArea, setLandArea] = useState("");
  const [totalYield, setTotalYield] = useState("");
  const [monthlyProduction, setMonthlyProduction] = useState("");
  const [expectedPrice, setExpectedPrice] = useState("");
  const [waterAvailability, setWaterAvailability] = useState("Medium");
  const [farmingType, setFarmingType] = useState("Mixed");
  const [harvestCycle, setHarvestCycle] = useState("Seasonal");

  // Location state
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locationStatus, setLocationStatus] = useState<string>("");

  useEffect(() => {
    if (role === "farmer" && navigator.geolocation) {
      setLocationStatus("Detecting location...");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatitude(pos.coords.latitude);
          setLongitude(pos.coords.longitude);
          setLocationStatus(`Coordinates detected (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
        },
        () => {
          setLocationStatus("Location access denied — region will be saved manually");
          setLatitude(null);
          setLongitude(null);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [role]);

  const handleInitiateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes("@")) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (!phone.trim() || !region.trim()) {
      toast.error("Phone and region are required");
      return;
    }
    if (role === "farmer" && (!primaryCrop || !landArea || !totalYield || !monthlyProduction || !expectedPrice)) {
      toast.error("Please fill all farming details");
      return;
    }

    setSendingOtp(true);
    try {
      const res = await fetch(`${API_BASE}/auth/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), purpose: "registration" }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to send verification code");
      }

      setShowOtpDialog(true);
      toast.success(`Verification code sent to ${email}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to send OTP. Please check your connection.");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyAndCompleteRegister = async () => {
    if (!otpCode || otpCode.trim().length !== 6) {
      toast.error("Please enter the 6-digit verification code");
      return;
    }

    setVerifyingOtp(true);
    try {
      const payload: Record<string, any> = {
        email: email.trim().toLowerCase(),
        password,
        full_name: fullName,
        role,
        phone,
        region,
        otp: otpCode.trim(),
      };

      if (role === "farmer") {
        payload.primary_crop = primaryCrop;
        payload.secondary_crop = secondaryCrop === "none" ? "" : secondaryCrop;
        payload.land_area = parseFloat(landArea) || 0;
        payload.total_yield = parseFloat(totalYield) || 0;
        payload.monthly_production = parseFloat(monthlyProduction) || 0;
        payload.expected_price = parseFloat(expectedPrice) || 0;
        payload.water_availability = waterAvailability;
        payload.farming_type = farmingType;
        payload.harvest_cycle = harvestCycle;
        if (latitude !== null && longitude !== null) {
          payload.latitude = latitude;
          payload.longitude = longitude;
        }
      }

      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Registration failed");
      }

      login(data.user, data.token);
      toast.success("Account created and verified");
      setShowOtpDialog(false);
      if (role === "consumer") {
        navigate("/consumer/dashboard");
      } else {
        navigate("/farmer/dashboard");
      }
    } catch (err: any) {
      toast.error(err.message || "Verification failed. Please check your OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-16 px-4 sm:px-6 flex items-center justify-between max-w-[1280px] w-full mx-auto">
        <Link to="/" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
          <BrandMark size="sm" />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors duration-150"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          Back to home
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 pb-24">
        <Card className="w-full max-w-xl border-border">
          <CardHeader className="space-y-1.5 px-6 pt-6 pb-4">
            <CardTitle className="text-2xl font-medium tracking-[-0.02em] text-foreground">
              Create your account
            </CardTitle>
            <CardDescription className="text-sm">
              Register as a farmer or consumer on AgroSmart AI.
            </CardDescription>
          </CardHeader>

          <CardContent className="px-6 pb-6">
            <form onSubmit={handleInitiateRegister} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="role">Account role</Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger id="role" className="h-10 text-sm">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="farmer">Farmer</SelectItem>
                    <SelectItem value="consumer">Consumer / buyer</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full name</Label>
                  <Input
                    id="fullName"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    required
                    className="h-10 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone number</Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 9876543210"
                    required
                    className="h-10 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  className="h-10 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      required
                      className="h-10 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors duration-150"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="region">Region or district</Label>
                  <Input
                    id="region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Kurnool, Andhra Pradesh"
                    required
                    className="h-10 text-sm"
                  />
                </div>
              </div>

              {role === "farmer" && (
                <div className="space-y-4 border-t border-border pt-5 mt-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <h2 className="text-sm font-medium text-foreground">Farm details</h2>
                    {locationStatus && (
                      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground meta-mono">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-primary" strokeWidth={1.5} />
                        <span>{locationStatus}</span>
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="primaryCrop">Primary crop</Label>
                      <Select value={primaryCrop} onValueChange={setPrimaryCrop}>
                        <SelectTrigger id="primaryCrop" className="h-10 text-sm">
                          <SelectValue placeholder="Select crop" />
                        </SelectTrigger>
                        <SelectContent>
                          {cropOptions.map((c) => (
                            <SelectItem key={c} value={c}>{c}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="secondaryCrop">Secondary crop (optional)</Label>
                      <Select value={secondaryCrop} onValueChange={setSecondaryCrop}>
                        <SelectTrigger id="secondaryCrop" className="h-10 text-sm">
                          <SelectValue placeholder="Select crop" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {cropOptions.map((c) => (
                            <SelectItem key={c} value={c}>{c}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="landArea">Total land area (acres)</Label>
                      <Input
                        id="landArea"
                        type="number"
                        step="0.1"
                        value={landArea}
                        onChange={(e) => setLandArea(e.target.value)}
                        placeholder="5"
                        required
                        className="h-10 text-sm tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="totalYield">Total yield (kg)</Label>
                      <Input
                        id="totalYield"
                        type="number"
                        step="1"
                        value={totalYield}
                        onChange={(e) => setTotalYield(e.target.value)}
                        placeholder="2000"
                        required
                        className="h-10 text-sm tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="monthlyProduction">Monthly production (kg)</Label>
                      <Input
                        id="monthlyProduction"
                        type="number"
                        step="1"
                        value={monthlyProduction}
                        onChange={(e) => setMonthlyProduction(e.target.value)}
                        placeholder="500"
                        required
                        className="h-10 text-sm tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="expectedPrice">Expected price (₹/kg)</Label>
                      <Input
                        id="expectedPrice"
                        type="number"
                        step="0.5"
                        value={expectedPrice}
                        onChange={(e) => setExpectedPrice(e.target.value)}
                        placeholder="25"
                        required
                        className="h-10 text-sm tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="waterAvailability">Water availability</Label>
                      <Select value={waterAvailability} onValueChange={setWaterAvailability}>
                        <SelectTrigger id="waterAvailability" className="h-10 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Low">Low</SelectItem>
                          <SelectItem value="Medium">Medium</SelectItem>
                          <SelectItem value="High">High</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="farmingType">Farming type</Label>
                      <Select value={farmingType} onValueChange={setFarmingType}>
                        <SelectTrigger id="farmingType" className="h-10 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Organic">Organic</SelectItem>
                          <SelectItem value="Mixed">Mixed</SelectItem>
                          <SelectItem value="Chemical">Chemical</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="harvestCycle">Harvest cycle</Label>
                      <Select value={harvestCycle} onValueChange={setHarvestCycle}>
                        <SelectTrigger id="harvestCycle" className="h-10 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Monthly">Monthly</SelectItem>
                          <SelectItem value="Seasonal">Seasonal</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}

              <Button type="submit" className="w-full h-11 text-sm font-medium mt-2" disabled={sendingOtp}>
                {sendingOtp ? (
                  <>
                    <AgriLoaderIcon variant="sprout" size="xs" />
                    Creating your account...
                  </>
                ) : (
                  "Verify email and register"
                )}
              </Button>
            </form>

            <p className="text-center text-sm text-muted-foreground mt-6">
              Already have an account?{" "}
              <Link to="/auth/login" className="text-primary font-medium hover:underline">
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>

      <Dialog open={showOtpDialog} onOpenChange={setShowOtpDialog}>
        <DialogContent className="w-[95vw] sm:max-w-md max-h-[90vh] overflow-y-auto p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-medium flex items-center gap-2 text-foreground">
              <Mail className="w-4 h-4 text-primary" strokeWidth={1.5} />
              Verify email address
            </DialogTitle>
            <DialogDescription className="text-sm">
              Enter the 6-digit verification code sent to <span className="font-medium text-foreground">{email}</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-3">
            <div className="space-y-1.5">
              <Label htmlFor="otp">6-digit code</Label>
              <Input
                id="otp"
                maxLength={6}
                inputMode="numeric"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                className="text-center text-2xl tracking-[0.35em] meta-mono font-medium h-12"
                autoFocus
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Verification codes expire in 10 minutes.
            </p>
          </div>

          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleInitiateRegister({ preventDefault: () => {} } as any)}
              disabled={sendingOtp || verifyingOtp}
              className="w-full sm:w-auto"
            >
              {sendingOtp ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" />
                  Creating your account...
                </>
              ) : (
                "Resend code"
              )}
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={handleVerifyAndCompleteRegister}
              disabled={verifyingOtp || otpCode.length !== 6}
            >
              {verifyingOtp ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" />
                  Verifying your session...
                </>
              ) : (
                "Verify and complete"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Register;
