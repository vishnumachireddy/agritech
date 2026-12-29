import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { toast } from "sonner";
import { API_BASE } from "@/config";

const Login = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setSlowNotice(false);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    const slowTimer = setTimeout(() => setSlowNotice(true), 4000);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new Error("The server is temporarily rate-limiting requests (HTTP 429). Please wait 1 minute and try again.");
      }

      const contentType = res.headers.get("content-type") || "";
      const data = contentType.includes("application/json") ? await res.json() : {};
      if (!res.ok) {
        throw new Error(data.detail || `Login failed (HTTP ${res.status})`);
      }

      login(data.user, data.token);
      toast.success(`Welcome back, ${data.user.full_name || 'User'}!`);

      if (data.user?.role === "consumer") {
        navigate("/consumer/dashboard");
      } else {
        navigate("/farmer/dashboard");
      }
    } catch (err: any) {
      const msg =
        err?.name === "AbortError"
          ? "Login timed out while the server was waking up. Please try again in a few seconds."
          : err?.message === "Failed to fetch"
          ? "Could not reach the backend server (temporarily rate-limited or blocked by edge protection). Please close extra tabs, wait a minute, and try again."
          : err?.message || "Login failed. Please check your credentials.";
      toast.error(msg);
    } finally {
      clearTimeout(timeoutId);
      clearTimeout(slowTimer);
      setSlowNotice(false);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-3 sm:p-4">
      <Card className="w-full max-w-md shadow-md border-border">
        <CardHeader className="text-center px-4 sm:px-6">
          <div className="mx-auto w-12 h-12 rounded-full agri-gradient flex items-center justify-center mb-2">
            <span className="text-lg font-bold text-primary-foreground">A</span>
          </div>
          <CardTitle className="font-display text-xl sm:text-2xl">Welcome to AgriAssist</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Sign in with your email & password. Your account role is loaded automatically.</CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required className="h-10 text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required className="h-10 text-sm" />
            </div>
            <Button type="submit" className="w-full h-10 text-sm font-semibold" disabled={loading}>
              {loading ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" className="mr-1.5" />
                  {slowNotice ? "Waking up server..." : "Signing in..."}
                </>
              ) : (
                "Sign In"
              )}
            </Button>
          </form>

          <p className="text-center text-sm text-muted-foreground mt-4">
            Don't have an account?{" "}
            <Link to="/auth/register" className="text-primary underline">Create Account</Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
