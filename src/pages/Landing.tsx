import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ScanLine,
  BookOpen,
  Cloud,
  Plane,
  ShoppingCart,
  ShieldCheck,
  Globe,
  Menu,
  Check,
  MapPin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BrandMark } from "@/components/BrandMark";
import { useLanguage } from "@/hooks/useLanguage";
import heroField from "@/assets/hero-field.webp";

const modules = [
  {
    icon: ScanLine,
    title: "Crop disease scanner",
    description:
      "Upload or capture a leaf photo to review detected disease, confidence score, symptoms, and treatment guidance.",
  },
  {
    icon: BookOpen,
    title: "Crop and soil planning",
    description:
      "Enter soil NPK, pH, rainfall, and season to evaluate recommended crops, nutrient needs, and storage timing.",
  },
  {
    icon: Cloud,
    title: "Hyper-local weather",
    description:
      "GPS-based current conditions, 5-day forecast, spraying wind checks, and email alerts for severe weather.",
  },
  {
    icon: Plane,
    title: "Drone and sprayer booking",
    description:
      "Schedule aerial drone or motorized pump spraying with server-calculated pricing and live operator status updates.",
  },
  {
    icon: ShoppingCart,
    title: "Direct farmer marketplace",
    description:
      "List upcoming harvest batches, receive retail and bulk contract orders, and track fulfillment directly with buyers.",
  },
  {
    icon: ShieldCheck,
    title: "Origin traceability",
    description:
      "Document sowing, input, harvest, and packaging milestones alongside OpenStreetMap farm coordinates and live delivery routes.",
  },
];

const capabilities = [
  { figure: "2", label: "Languages", detail: "English and Telugu interface" },
  { figure: "3", label: "Portals", detail: "Farmer, buyer, and operator" },
  { figure: "12", label: "Modules", detail: "Diagnostics to live delivery" },
  { figure: "IST", label: "Local context", detail: "Indian regions, crops, and ₹ pricing" },
];

const previewOrders = [
  { id: "ORD-801", crop: "Sona Masoori Rice", qty: "120 kg", rate: "₹55/kg", status: "Out for delivery" },
  { id: "ORD-804", crop: "Organic Cotton Bales", qty: "80 kg", rate: "₹120/kg", status: "Accepted" },
  { id: "BLK-901", crop: "Sharbati Wheat", qty: "500 kg", rate: "₹42/kg", status: "Packed" },
];

const Landing = () => {
  const { language, toggleLanguage } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      const navHeight = 64;
      const top = element.getBoundingClientRect().top + window.scrollY - navHeight;
      window.scrollTo({ top, behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Navigation */}
      <header className="sticky top-0 z-40 h-16 bg-card/95 backdrop-blur-sm border-b border-border">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
            <BrandMark size="sm" />
          </Link>

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-8 text-sm">
            <a
              href="#features"
              onClick={(e) => scrollToSection(e, "features")}
              className="text-muted-foreground hover:text-foreground transition-colors duration-150 whitespace-nowrap"
            >
              Modules
            </a>
            <a
              href="#overview"
              onClick={(e) => scrollToSection(e, "overview")}
              className="text-muted-foreground hover:text-foreground transition-colors duration-150 whitespace-nowrap"
            >
              Platform
            </a>
            <a
              href="#get-started"
              onClick={(e) => scrollToSection(e, "get-started")}
              className="text-muted-foreground hover:text-foreground transition-colors duration-150 whitespace-nowrap"
            >
              Get started
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-xs text-muted-foreground transition-colors duration-150 whitespace-nowrap"
              title="Switch language / భాష మార్చండి"
              aria-label="Switch language"
            >
              <Globe className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span className="hidden sm:inline">
                <span className={language === "en" ? "font-medium text-foreground" : ""}>EN</span>
                <span className="text-border mx-1">/</span>
                <span className={language === "te" ? "font-medium text-foreground" : ""}>తెలుగు</span>
              </span>
              <span className="sm:hidden font-medium text-foreground">
                {language === "en" ? "EN" : "తె"}
              </span>
            </button>

            <Link
              to="/auth/login"
              className="hidden sm:inline-flex items-center h-9 px-3 text-sm text-muted-foreground hover:text-foreground transition-colors duration-150 whitespace-nowrap"
            >
              Sign in
            </Link>

            <Button asChild size="sm" className="hidden sm:inline-flex whitespace-nowrap">
              <Link to="/auth/register">Create account</Link>
            </Button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden touch-target flex items-center justify-center rounded-lg hover:bg-muted text-foreground transition-colors duration-150 -mr-2"
            >
              <Menu className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile navigation sheet */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="right" className="w-[280px] p-5 flex flex-col bg-card border-border">
          <SheetHeader className="pb-4 border-b border-border text-left">
            <SheetTitle className="sr-only">Navigation menu</SheetTitle>
            <BrandMark size="sm" />
          </SheetHeader>
          <nav className="flex flex-col gap-1 py-4 text-[15px]">
            <a
              href="#features"
              onClick={(e) => scrollToSection(e, "features")}
              className="h-11 px-3 rounded-lg flex items-center text-foreground hover:bg-muted transition-colors duration-150"
            >
              Modules
            </a>
            <a
              href="#overview"
              onClick={(e) => scrollToSection(e, "overview")}
              className="h-11 px-3 rounded-lg flex items-center text-foreground hover:bg-muted transition-colors duration-150"
            >
              Platform
            </a>
            <a
              href="#get-started"
              onClick={(e) => scrollToSection(e, "get-started")}
              className="h-11 px-3 rounded-lg flex items-center text-foreground hover:bg-muted transition-colors duration-150"
            >
              Get started
            </a>
          </nav>
          <div className="mt-auto pt-4 border-t border-border flex flex-col gap-2">
            <Button asChild variant="outline" className="w-full h-11">
              <Link to="/auth/login" onClick={() => setMobileMenuOpen(false)}>
                Sign in
              </Link>
            </Button>
            <Button asChild className="w-full h-11">
              <Link to="/auth/register" onClick={() => setMobileMenuOpen(false)}>
                Create account
              </Link>
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <main className="flex-1">
        {/* Scene Hero */}
        <section className="relative isolate overflow-hidden border-b border-border">
          <div className="absolute inset-0 z-0">
            <img
              src={heroField}
              alt="Morning sunlight over Indian paddy fields with a spray drone and solar weather station"
              width={1500}
              height={1000}
              fetchPriority="high"
              className="w-full h-full object-cover object-center"
            />
          </div>
          {/* Calm warm-stone scrim keeping text legible in light and dark themes */}
          <div
            className="absolute inset-0 z-[1] bg-gradient-to-r from-[#f7f5f0]/95 via-[#f7f5f0]/75 to-[#f7f5f0]/15 dark:from-[#161816]/95 dark:via-[#161816]/80 dark:to-[#161816]/25"
          />
          <div className="absolute inset-x-0 bottom-0 h-32 z-[1] bg-gradient-to-t from-background to-transparent" />

          <div className="relative z-10 max-w-[1280px] mx-auto px-4 sm:px-6 pt-16 sm:pt-24 lg:pt-28 pb-0">
            <div className="max-w-2xl animate-fade-in">
              <p className="meta-mono text-xs text-muted-foreground mb-4 flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-primary" strokeWidth={1.5} />
                <span>15.77°N, 78.05°E — Built for Indian agriculture</span>
              </p>

              <h1 className="text-[36px] sm:text-[52px] lg:text-[60px] font-medium leading-[1.06] tracking-[-0.028em] text-foreground text-balance">
                Farm operations and direct trade in one field ledger
              </h1>

              <p className="mt-5 text-base sm:text-lg text-secondary-foreground/85 leading-relaxed max-w-[540px]">
                Monitor crop health from leaf photos, plan irrigation and nutrients with local weather, schedule spray operators, and sell harvest batches directly to buyers.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Button asChild size="lg" className="h-12 px-6 text-[15px]">
                  <Link to="/auth/register">
                    Create account
                    <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-12 px-6 text-[15px] bg-card/90">
                  <Link to="/auth/login">Sign in to demo</Link>
                </Button>
              </div>
            </div>

            {/* Product Preview rising from bottom edge */}
            <div className="mt-14 sm:mt-16 rounded-t-2xl border border-b-0 border-border bg-card shadow-[0_8px_32px_rgba(24,28,25,0.08)] overflow-hidden">
              <div className="h-11 px-4 sm:px-5 border-b border-border bg-surface-deep flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 min-w-0">
                  <BrandMark size="sm" subtitle={undefined} wordmarkClassName="text-xs" />
                  <span className="text-border hidden sm:inline">/</span>
                  <span className="text-xs text-muted-foreground hidden sm:inline">Farmer dashboard preview</span>
                </div>
                <span className="meta-mono text-[11px] text-muted-foreground shrink-0">Kurnool, Andhra Pradesh</span>
              </div>

              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
                {/* Summary row */}
                <div className="lg:col-span-8 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Registered crops", value: "2" },
                      { label: "Active orders", value: "3" },
                      { label: "Spray slot", value: "07:00 IST" },
                      { label: "Current temp", value: "30°C" },
                    ].map((metric) => (
                      <div key={metric.label} className="rounded-lg border border-border bg-background p-3">
                        <p className="text-xs text-muted-foreground">{metric.label}</p>
                        <p className="mt-1 text-lg sm:text-xl font-medium tabular-nums text-foreground">
                          {metric.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Ledger table preview */}
                  <div className="rounded-lg border border-border overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-[13px] min-w-[440px]">
                      <thead>
                        <tr className="border-b border-border bg-background text-muted-foreground">
                          <th className="py-2.5 px-3 font-medium">Order</th>
                          <th className="py-2.5 px-3 font-medium">Crop</th>
                          <th className="py-2.5 px-3 font-medium text-right">Quantity</th>
                          <th className="py-2.5 px-3 font-medium text-right">Rate</th>
                          <th className="py-2.5 px-3 font-medium text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {previewOrders.map((row) => (
                          <tr key={row.id} className="bg-card">
                            <td className="py-2.5 px-3 meta-mono text-muted-foreground">{row.id}</td>
                            <td className="py-2.5 px-3 text-foreground font-medium">{row.crop}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">{row.qty}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-foreground">{row.rate}</td>
                            <td className="py-2.5 px-3 text-right text-primary">{row.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Right moment: Field diagnostic summary */}
                <div className="lg:col-span-4 rounded-lg border border-border bg-background p-4 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                      <span className="text-xs font-medium text-foreground">Sample leaf scan output</span>
                      <span className="meta-mono text-[11px] text-primary">Advisory</span>
                    </div>
                    <p className="mt-3 text-sm font-medium text-foreground">Early leaf blight check</p>
                    <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                      Upload a clear leaf photo inside the Crop Scanner to receive live pathology results, symptoms, and treatment steps.
                    </p>
                  </div>
                  <div className="space-y-2 pt-3 border-t border-border text-xs">
                    {[
                      "JPEG, PNG, or WebP compressed locally",
                      "Symptoms and prevention checklist",
                      "English and Telugu voice readouts",
                    ].map((line) => (
                      <div key={line} className="flex items-center gap-2 text-muted-foreground">
                        <Check className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.75} />
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Modules Grid */}
        <section id="features" className="py-20 sm:py-24 px-4 sm:px-6 border-b border-border">
          <div className="max-w-[1280px] mx-auto">
            <div className="max-w-xl mb-12">
              <p className="meta-mono text-xs text-muted-foreground mb-2">Modules</p>
              <h2 className="text-2xl sm:text-4xl font-medium tracking-[-0.02em] text-foreground">
                Six core workflows from field prep to delivery
              </h2>
              <p className="mt-3 text-[15px] text-muted-foreground leading-relaxed">
                Every tool shares one account and syncs across farmer, buyer, and spray-operator views.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {modules.map((mod) => (
                <div
                  key={mod.title}
                  className="rounded-xl border border-border bg-card p-6 card-shadow flex flex-col gap-3"
                >
                  <div className="w-9 h-9 rounded-lg border border-border bg-background flex items-center justify-center text-primary">
                    <mod.icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
                  </div>
                  <h3 className="text-base font-medium text-foreground">{mod.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{mod.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Platform facts band (verifiable facts only — no inflated claims) */}
        <section id="overview" className="py-16 sm:py-20 px-4 sm:px-6 bg-surface-deep border-b border-border">
          <div className="max-w-[1280px] mx-auto">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
              {capabilities.map((item) => (
                <div key={item.label} className="space-y-1">
                  <p className="text-3xl sm:text-4xl font-medium tracking-[-0.025em] tabular-nums text-foreground">
                    {item.figure}
                  </p>
                  <p className="text-sm font-medium text-foreground">{item.label}</p>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Getting Started */}
        <section id="get-started" className="py-20 sm:py-24 px-4 sm:px-6">
          <div className="max-w-[1280px] mx-auto">
            <div className="rounded-2xl border border-border bg-card p-6 sm:p-10 lg:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-foreground">
                  Start with a farmer or buyer account
                </h2>
                <p className="mt-2 text-[15px] text-muted-foreground leading-relaxed">
                  Register with email verification or open the sign-in screen to try the pre-configured farmer and consumer demo accounts.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <Button asChild size="lg" className="h-11 px-6">
                  <Link to="/auth/register">Create account</Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-11 px-6">
                  <Link to="/auth/login">Sign in</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer — extra bottom/right padding keeps Voice Assistant FAB clear of links at all widths */}
      <footer className="border-t border-border bg-card">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 sm:pr-24 pt-8 pb-24 sm:py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <BrandMark size="sm" />
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} AgroSmart AI. All rights reserved.
          </p>
          <div className="flex items-center gap-6 text-xs text-muted-foreground">
            <a
              href="#features"
              onClick={(e) => scrollToSection(e, "features")}
              className="hover:text-foreground transition-colors duration-150"
            >
              Modules
            </a>
            <Link to="/auth/login" className="hover:text-foreground transition-colors duration-150">
              Sign in
            </Link>
            <Link to="/auth/register" className="hover:text-foreground transition-colors duration-150">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
