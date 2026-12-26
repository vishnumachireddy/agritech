import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Search } from "lucide-react";
import { Label } from "@/components/ui/label";

interface FiltersProps {
  search: string;
  onSearch: (v: string) => void;
  cropFilter: string;
  onCropFilter: (v: string) => void;
  regionFilter: string;
  onRegionFilter: (v: string) => void;
  typeFilter: string;
  onTypeFilter: (v: string) => void;
  priceRange: [number, number];
  onPriceRange: (v: [number, number]) => void;
  maxPrice: number;
  sortBy: string;
  onSortBy: (v: string) => void;
  crops: string[];
  regions: string[];
  farmingTypes: string[];
}

const MarketplaceFilters = ({
  search, onSearch,
  cropFilter, onCropFilter,
  regionFilter, onRegionFilter,
  typeFilter, onTypeFilter,
  priceRange, onPriceRange, maxPrice,
  sortBy, onSortBy,
  crops, regions, farmingTypes,
}: FiltersProps) => (
  <div className="p-4 rounded-xl border border-border bg-card card-shadow space-y-3">
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div className="relative w-full sm:w-64">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
        <Input
          className="pl-9 h-10 w-full bg-background"
          placeholder="Search crops or farmers"
          aria-label="Search crops or farmers"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>
      <Select value={cropFilter} onValueChange={onCropFilter}>
        <SelectTrigger className="w-[calc(50%-4px)] sm:w-[148px] h-10 bg-background"><SelectValue placeholder="Crop" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All crops</SelectItem>
          {crops.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={regionFilter} onValueChange={onRegionFilter}>
        <SelectTrigger className="w-[calc(50%-4px)] sm:w-[148px] h-10 bg-background"><SelectValue placeholder="Region" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All regions</SelectItem>
          {regions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={typeFilter} onValueChange={onTypeFilter}>
        <SelectTrigger className="w-[calc(50%-4px)] sm:w-[148px] h-10 bg-background"><SelectValue placeholder="Type" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All types</SelectItem>
          {farmingTypes.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={sortBy} onValueChange={onSortBy}>
        <SelectTrigger className="w-[calc(50%-4px)] sm:w-[172px] h-10 bg-background"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="price_asc">Price: low to high</SelectItem>
          <SelectItem value="price_desc">Price: high to low</SelectItem>
          <SelectItem value="yield_desc">Yield: high to low</SelectItem>
          <SelectItem value="nearest">Nearest first</SelectItem>
        </SelectContent>
      </Select>
    </div>
    {maxPrice > 0 && (
      <div className="flex items-center gap-4 w-full max-w-md pt-2 border-t border-border">
        <Label className="text-xs text-muted-foreground whitespace-nowrap">Price range</Label>
        <Slider
          min={0}
          max={maxPrice}
          step={1}
          value={[priceRange[0], priceRange[1]]}
          onValueChange={(v) => onPriceRange([v[0], v[1]])}
          className="flex-1"
        />
        <span className="meta-mono text-xs text-foreground whitespace-nowrap">
          ₹{priceRange[0]}–₹{priceRange[1]}
        </span>
      </div>
    )}
  </div>
);

export default MarketplaceFilters;
