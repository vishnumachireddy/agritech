import React from "react";
import { Leaf, Shield, ShoppingCart, ArrowRight, Sprout, Sun, Plane, Globe, LineChart } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/hooks/useLanguage";
import BgImage from "@/assets/BGIMG.png";

const FeatureItem = ({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
}) => (
  <div className="bg-card p-6 rounded-xl border border-border">
    <div className="w-9 h-9 rounded-lg bg-accent flex items-center justify-center text-primary mb-4">
      <Icon className="w-4 h-4" strokeWidth={1.75} />
    </div>
    <h3 className="text-base font-semibold text-foreground mb-1.5">{title}</h3>
    <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
  </div>
);

const Landing = () => {
  const { language, toggleLanguage } = useLanguage();

  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const element = document.getElementById(id);
    if (element) {
      const top = element.getBoundingClientRect().top + window.scrollY - 72;
      window.scrollTo({ top, behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground overflow-x-clip font-sans">
      <nav className="fixed top-0 left-0 right-0 z-50 bg-background/90 backdrop-blur-sm border-b border-border">
        <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
              <Leaf className="w-4 h-4 text-primary-foreground" strokeWidth={1.75} />
            </div>
            <span className="text-base font-display font-semibold tracking-tight">AgroSmart AI</span>
          </div>

          <div className="hidden md:flex items-center gap-8 text-sm">
            <a href="#features" onClick={(e) => scrollToSection(e, "features")} className="text-muted-foreground hover:text-foreground transition-colors">
              Features
            </a>
            <a href="#platform" onClick={(e) => scrollToSection(e, "platform")} className="text-muted-foreground hover:text-foreground transition-colors">
              Platform
            </a>
            <a href="#getting-started" onClick={(e) => scrollToSection(e, "getting-started")} className="text-muted-foreground hover:text-foreground transition-colors">
              Get started
            </a>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleLanguage}
              aria-label="Switch language between English and Telugu"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium transition-colors h-8 sm:h-9"
            >
              <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" strokeWidth={1.5} />
              <span className="hidden sm:inline">
                <span className={language === "en" ? "text-foreground font-medium" : "text-muted-foreground"}>English</span>
                <span className="text-muted-foreground/40 mx-1">|</span>
                <span className={language === "te" ? "text-foreground font-medium" : "text-muted-foreground"}>తెలుగు</span>
              </span>
              <span className="sm:hidden text-[11px] text-foreground">{language === "en" ? "EN" : "తె"}</span>
            </button>

            <Link to="/auth/login" className="hidden sm:inline-flex text-sm text-muted-foreground hover:text-foreground transition-colors px-2">
              Sign in
            </Link>
            <Link to="/auth/register">
              <Button size="sm" className="h-8 sm:h-9 px-3 sm:px-4 text-xs sm:text-sm font-medium rounded-lg">
                Get started
              </Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative pt-24 pb-16 sm:pt-32 sm:pb-24 px-4 sm:px-6 min-h-[78vh] flex items-center">
        <div className="absolute inset-0 -z-20">
          <img src={BgImage} alt="Agricultural field landscape" className="w-full h-full object-cover" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-background/70 via-background/65 to-background -z-10" />

        <div className="container mx-auto px-4 sm:px-6 text-left">
          <div className="max-w-3xl">
          <h1 className="text-3xl sm:text-5xl md:text-6xl font-display font-medium tracking-tight leading-[1.08] text-foreground mb-6 text-balance">
            Field planning, crop diagnostics, and direct sales for Indian farms
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mb-8 leading-relaxed">
            Built for farmers and wholesale buyers in English and Telugu. Track weather advisories, diagnose leaf diseases, schedule drone spraying, and manage bulk orders in one workspace.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Link to="/auth/register">
              <Button size="lg" className="w-full sm:w-auto h-11 px-6 rounded-lg text-sm font-medium gap-2">
                Create account
                <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
              </Button>
            </Link>
            <Link to="/auth/login">
              <Button size="lg" variant="outline" className="w-full sm:w-auto h-11 px-6 rounded-lg text-sm font-medium bg-background/80">
                Sign in
              </Button>
            </Link>
          </div>
          </div>
        </div>
      </section>

      {/* Modules */}
      <section id="features" className="py-16 sm:py-20 border-t border-border bg-card/40">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-display font-medium tracking-tight mb-3">
              Connected tools across the crop cycle
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Every module reads from shared farm profile, order, and live weather data.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FeatureItem
              icon={Sprout}
              title="Crop disease scanner"
              description="Upload or capture leaf photos for disease classification, severity estimates, and treatment guidance."
            />
            <FeatureItem
              icon={Sun}
              title="Location weather alerts"
              description="Hourly forecasts, spray suitability windows, and proactive rain, wind, or heat warnings."
            />
            <FeatureItem
              icon={LineChart}
              title="Crop and profit planning"
              description="Soil NPK and pH estimates, seasonal price comparison, and per-acre cost calculations from historical datasets."
            />
            <FeatureItem
              icon={Plane}
              title="Drone and spray booking"
              description="Schedule regional spray operators with IST date validation, live status tracking, and booking history."
            />
            <FeatureItem
              icon={ShoppingCart}
              title="Direct marketplace and bulk orders"
              description="Connect farmers with retail and wholesale buyers with real-time fulfillment progress tracking."
            />
            <FeatureItem
              icon={Shield}
              title="Batch traceability"
              description="Record farm origin, harvest details, and delivery updates from field listing through buyer receipt."
            />
          </div>
        </div>
      </section>

      {/* Platform facts */}
      <section id="platform" className="py-14 border-t border-border bg-background">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 sm:gap-8 py-4">
            {[
              { value: "2", label: "Languages: English & Telugu" },
              { value: "INR (₹)", label: "Domestic mandi pricing" },
              { value: "RBAC", label: "Farmer, buyer & admin roles" },
              { value: "Live", label: "API health & WebSocket monitoring" },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="text-2xl sm:text-3xl font-display font-medium tabular-nums text-foreground">
                  {item.value}
                </div>
                <div className="text-xs sm:text-sm text-muted-foreground">{item.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section id="getting-started" className="py-16 border-t border-border bg-card/40">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="max-w-3xl rounded-xl border border-border bg-card p-8 sm:p-10">
            <h2 className="text-2xl sm:text-3xl font-display font-medium tracking-tight mb-3">
              Start managing your farm or sourcing produce
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground mb-6">
              Register as a farmer or consumer to access personalized advisories, orders, and spray scheduling.
            </p>
            <Link to="/auth/register">
              <Button size="lg" className="h-11 px-6 rounded-lg text-sm font-medium">
                Create free account
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <footer className="bg-background border-t border-border py-8">
        <div className="container mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <Leaf className="w-4 h-4 text-primary" strokeWidth={1.75} />
            <span className="font-medium text-foreground">AgroSmart AI</span>
          </div>
          <p>© {new Date().getFullYear()} AgroSmart AI</p>
          <div className="flex gap-5">
            <Link to="/auth/login" className="hover:text-foreground transition-colors">Sign in</Link>
            <Link to="/auth/register" className="hover:text-foreground transition-colors">Register</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
