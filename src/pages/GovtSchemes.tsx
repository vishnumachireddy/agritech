import { useEffect, useState } from "react";
import { Landmark, Search, ExternalLink, Shield, ShieldCheck, Leaf, BarChart3, Building, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

const categories = ["All", "Financial", "Insurance", "Organic", "Marketing", "Infrastructure"];

const iconMap: Record<string, React.ComponentType<any>> = {
  Shield,
  ShieldCheck,
  Leaf,
  BarChart3,
  Building,
  Landmark,
};

interface Scheme {
  id: string;
  title: string;
  category: string;
  description: string;
  benefits: string[];
  official_url: string;
  icon_name: string;
}

const DEFAULT_SCHEMES: Scheme[] = [
  {
    id: "scheme-1",
    title: "PM-KISAN (Pradhan Mantri Kisan Samman Nidhi)",
    category: "Financial",
    description: "Income support of ₹6,000 per year in three equal installments to eligible landholding farmer families.",
    benefits: ["₹6,000 direct bank transfer per year", "Direct Benefit Transfer (DBT)", "Central government funded"],
    official_url: "https://pmkisan.gov.in/",
    icon_name: "Landmark",
  },
  {
    id: "scheme-2",
    title: "Pradhan Mantri Fasal Bima Yojana (PMFBY)",
    category: "Insurance",
    description: "Crop insurance coverage against losses caused by natural calamities and adverse weather.",
    benefits: ["1.5% Rabi and 2% Kharif farmer premium", "Sum insured protection for calamities", "Claim settlement tracking"],
    official_url: "https://pmfby.gov.in/",
    icon_name: "ShieldCheck",
  },
  {
    id: "scheme-3",
    title: "Paramparagat Krishi Vikas Yojana (PKVY)",
    category: "Organic",
    description: "Supports organic farming clusters through Participatory Guarantee System (PGS) certification.",
    benefits: ["₹50,000/ha assistance over 3 years", "Organic certification support", "Market linkage for organic produce"],
    official_url: "https://pgsindia-ncof.gov.in/",
    icon_name: "Leaf",
  },
  {
    id: "scheme-4",
    title: "Soil Health Card Scheme",
    category: "Infrastructure",
    description: "Issues soil health cards with 12-parameter nutrient and fertilizer recommendations.",
    benefits: ["12-parameter soil testing", "Targeted nutrient dosage guidance", "Helps lower input costs"],
    official_url: "https://soilhealth.dac.gov.in/",
    icon_name: "Building",
  },
  {
    id: "scheme-5",
    title: "Kisan Credit Card (KCC) Scheme",
    category: "Financial",
    description: "Provides timely institutional credit to farmers for cultivation and allied activities.",
    benefits: ["Subsidized interest rate at 4% p.a.", "Collateral-free credit up to ₹1.60 Lakh", "Harvest-aligned repayment"],
    official_url: "https://myscheme.gov.in/schemes/kcc",
    icon_name: "Landmark",
  },
  {
    id: "scheme-6",
    title: "e-NAM (National Agriculture Market)",
    category: "Marketing",
    description: "Electronic trading portal linking APMC mandis into a unified agricultural market.",
    benefits: ["Electronic price discovery", "Access to buyers across regions", "Online payment settlement"],
    official_url: "https://enam.gov.in/",
    icon_name: "BarChart3",
  },
  {
    id: "scheme-7",
    title: "Pradhan Mantri Krishi Sinchayee Yojana (PMKSY)",
    category: "Infrastructure",
    description: "Micro-irrigation support focused on drip and sprinkler adoption.",
    benefits: ["Up to 55% subsidy on drip/sprinkler", "Water conservation and farm ponds", "Lower energy and water use"],
    official_url: "https://pmksy.gov.in/",
    icon_name: "Shield",
  },
];

const GovtSchemes = () => {
  const [active, setActive] = useState("All");
  const [search, setSearch] = useState("");
  const [schemes, setSchemes] = useState<Scheme[]>(DEFAULT_SCHEMES);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchSchemes = async () => {
      setLoading(true);
      try {
        const { data, error: fetchError } = await supabase
          .from("government_schemes")
          .select("*")
          .order("created_at", { ascending: true });

        if (fetchError || !data || data.length === 0) {
          setSchemes(DEFAULT_SCHEMES);
        } else {
          setSchemes(data as Scheme[]);
        }
      } catch {
        setSchemes(DEFAULT_SCHEMES);
      } finally {
        setLoading(false);
      }
    };
    fetchSchemes();
  }, []);

  const filtered = schemes.filter(
    (s) =>
      (active === "All" || s.category === active) &&
      s.title.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border">
        <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
          Government Schemes
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Central and agricultural welfare schemes with direct links to official portals.
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
          <Input
            type="text"
            aria-label="Search schemes"
            placeholder="Search schemes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-10 text-sm bg-card"
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setActive(c)}
              className={`px-3 h-9 rounded-lg text-xs font-medium border transition-colors duration-150 ${
                active === c
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-primary" strokeWidth={1.5} />
          <span>Loading schemes...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground text-sm rounded-xl border border-dashed border-border bg-card">
          No schemes match your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((s) => {
            const IconComp = iconMap[s.icon_name] || Landmark;
            return (
              <div key={s.id} className="bg-card rounded-xl p-5 card-shadow border border-border flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-9 h-9 rounded-lg border border-border bg-background flex items-center justify-center text-muted-foreground">
                    <IconComp className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <Badge variant="secondary">{s.category}</Badge>
                </div>
                <h2 className="text-[15px] font-medium text-foreground leading-snug">{s.title}</h2>
                <p className="text-xs text-muted-foreground mt-2 leading-relaxed flex-1">{s.description}</p>
                <div className="mt-4 pt-3 border-t border-border">
                  <p className="text-xs font-medium text-foreground mb-1.5">Key benefits</p>
                  <ul className="text-xs text-muted-foreground space-y-1">
                    {s.benefits.map((b) => (
                      <li key={b} className="flex items-start gap-2">
                        <span className="w-1 h-1 rounded-full bg-muted-foreground/60 mt-1.5 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Button asChild variant="outline" className="w-full mt-4 h-10">
                  <a href={s.official_url} target="_blank" rel="noopener noreferrer">
                    Open official portal <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default GovtSchemes;
