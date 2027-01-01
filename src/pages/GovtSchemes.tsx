import { useEffect, useState } from "react";
import { Landmark, Search, ExternalLink, Shield, ShieldCheck, Leaf, BarChart3, Building } from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import { supabase } from "@/integrations/supabase/client";
import { contextService } from "@/services/voice/ContextService";

const categories = ["All", "Financial", "Insurance", "Organic", "Marketing", "Infrastructure"];

const iconMap: Record<string, React.ComponentType<any>> = {
  Shield, ShieldCheck, Leaf, BarChart3, Building, Landmark,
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

const GovtSchemes = () => {
  const [active, setActive] = useState("All");
  const [search, setSearch] = useState("");
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<"live" | "unavailable">("live");

  useEffect(() => {
    const fetchSchemes = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: fetchError } = await supabase
          .from("government_schemes")
          .select("*")
          .order("created_at", { ascending: true });

        if (fetchError) {
          setSchemes([]);
          setDataSource("unavailable");
          setError(fetchError.message || "Unable to fetch live government schemes.");
        } else if (!data || !Array.isArray(data) || data.length === 0) {
          setSchemes([]);
          setDataSource("live");
        } else {
          setSchemes(data as Scheme[]);
          setDataSource("live");
        }
      } catch (err: any) {
        setSchemes([]);
        setDataSource("unavailable");
        setError(err?.message || "Network error while loading government schemes.");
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

  useEffect(() => {
    contextService.setScreenData("govtSchemes", {
      dataSource,
      apiError: error || undefined,
      allRecords: schemes,
      visibleRecords: filtered,
      filters: { category: active },
      searchQuery: search,
      availableActions: ["search_schemes", "filter_category", "open_official_link"],
    });
  }, [schemes, filtered, active, search, dataSource, error]);

  return (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-1">
        <Landmark className="w-6 h-6 text-primary flex-shrink-0" />
        <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">Government Schemes (Sarkari Yojna)</h1>
        <span className="px-2 py-0.5 bg-agri-amber/20 text-agri-amber text-[10px] font-bold uppercase rounded-full">Official Links</span>
      </div>
      <p className="text-xs sm:text-sm text-muted-foreground mb-4 sm:mb-6">Access real-time information and direct application links for major government agricultural schemes.</p>

      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 mb-6">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search schemes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 h-11 rounded-lg border border-input bg-card text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
        <div className="flex gap-1.5 sm:gap-2 flex-wrap">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setActive(c)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors min-h-[36px] flex items-center ${
                active === c
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-foreground hover:bg-muted"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <AgriLoader variant="plant" size="lg" layout="stack" label="Loading schemes..." />
        </div>
      ) : error ? (
        <div className="text-center py-10 text-destructive text-sm">Failed to load schemes: {error}</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground text-sm">No schemes found matching your criteria.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((s) => {
            const IconComp = iconMap[s.icon_name] || Landmark;
            return (
              <div key={s.id} className="bg-card rounded-xl p-5 card-shadow border border-border flex flex-col">
                <div className="flex items-start justify-between mb-3">
                  <IconComp className="w-6 h-6 text-primary" />
                  <span className="px-2 py-0.5 bg-accent text-secondary-foreground text-[10px] font-bold rounded-full">{s.category}</span>
                </div>
                <h3 className="font-display font-bold text-sm mb-2">{s.title}</h3>
                <p className="text-xs text-muted-foreground mb-3 flex-1">{s.description}</p>
                <div className="mb-4">
                  <p className="text-[11px] font-medium text-muted-foreground mb-1">Benefits</p>
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    {s.benefits.map((b) => (
                      <li key={b}>• {b}</li>
                    ))}
                  </ul>
                </div>
                <a
                  href={/^https?:\/\//i.test(s.official_url || "") ? s.official_url : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] py-2.5 bg-primary hover:bg-primary/90 transition-colors text-primary-foreground rounded-lg font-medium text-xs flex items-center justify-center gap-2 touch-target"
                >
                  Visit official portal <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default GovtSchemes;
