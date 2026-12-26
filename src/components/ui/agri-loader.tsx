import { cn } from "@/lib/utils";

export type AgriLoaderVariant =
  | "sprout"
  | "plant"
  | "scanner"
  | "upload"
  | "seed"
  | "wheat"
  | "weather"
  | "market"
  | "basket"
  | "delivery"
  | "chat";

export type AgriLoaderSize = "xs" | "sm" | "md" | "lg";

const SIZE_PX: Record<AgriLoaderSize, number> = {
  xs: 16,
  sm: 20,
  md: 28,
  lg: 44,
};

interface AgriLoaderIconProps {
  variant: AgriLoaderVariant;
  size?: AgriLoaderSize;
  className?: string;
}

const LoaderSvg = ({ variant, px }: { variant: AgriLoaderVariant; px: number }) => {
  const common = {
    width: px,
    height: px,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "shrink-0",
  };

  switch (variant) {
    case "sprout":
      return (
        <svg {...common}>
          {/* Soil line */}
          <path d="M5 19.5h14" opacity={0.45} />
          {/* Emerging stem */}
          <path className="agri-sprout-stem" d="M12 19.5V11" />
          {/* Cotyledon leaves */}
          <path className="agri-leaf-l" d="M12 13.5C9 13.5 7 11.5 7 8.5c3 0 5 2 5 5Z" fill="currentColor" fillOpacity={0.22} />
          <path className="agri-leaf-r" d="M12 11.5c3 0 5-2 5-5-3 0-5 2-5 5Z" fill="currentColor" fillOpacity={0.22} />
        </svg>
      );

    case "plant":
      return (
        <svg {...common}>
          <path d="M6 20h12" opacity={0.45} />
          <path className="agri-plant-stem" d="M12 20V5.5" />
          <path className="agri-plant-low" d="M12 15.5c-2.8 0-4.8-1.8-4.8-4.2 2.4 0 4.8 1.8 4.8 4.2Z" fill="currentColor" fillOpacity={0.2} />
          <path className="agri-plant-low" d="M12 15.5c2.8 0 4.8-1.8 4.8-4.2-2.4 0-4.8 1.8-4.8 4.2Z" fill="currentColor" fillOpacity={0.2} />
          <path className="agri-plant-mid" d="M12 10.5c-2.2 0-3.8-1.4-3.8-3.4 1.9 0 3.8 1.4 3.8 3.4Z" fill="currentColor" fillOpacity={0.26} />
          <path className="agri-plant-mid" d="M12 9.5c2.2 0 3.8-1.4 3.8-3.4-1.9 0-3.8 1.4-3.8 3.4Z" fill="currentColor" fillOpacity={0.26} />
        </svg>
      );

    case "scanner":
      return (
        <svg {...common}>
          {/* Corner detection brackets */}
          <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" opacity={0.55} />
          {/* Leaf shape */}
          <path d="M12 17c-3.2 0-5-2.2-5-5.2C7 8.4 12 6 12 6s5 2.4 5 5.8c0 3-1.8 5.2-5 5.2Z" fill="currentColor" fillOpacity={0.14} />
          <path d="M12 17v-6.5" opacity={0.65} />
          {/* Moving scan line */}
          <path className="agri-scan-bar" d="M6.5 12h11" strokeWidth={1.8} />
          {/* Subtle detection indicators */}
          <circle className="agri-detect-1" cx="6.2" cy="6.2" r="0.9" fill="currentColor" stroke="none" />
          <circle className="agri-detect-2" cx="17.8" cy="17.8" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );

    case "upload":
      return (
        <svg {...common}>
          {/* Upload tray */}
          <path d="M4.5 15.5v2A2 2 0 0 0 6.5 19.5h11a2 2 0 0 0 2-2v-2" opacity={0.65} />
          {/* Moving seed/leaf into tray */}
          <g className="agri-upload-item">
            <path d="M12 13.5C9.6 13.5 8.5 11.6 8.5 9.6c0-2 3.5-4.1 3.5-4.1s3.5 2.1 3.5 4.1c0 2-1.1 3.9-3.5 3.9Z" fill="currentColor" fillOpacity={0.22} />
            <path d="M12 13.5V9.5" />
          </g>
        </svg>
      );

    case "seed":
      return (
        <svg {...common}>
          <path d="M5 16h14" opacity={0.45} />
          {/* Germinating root */}
          <path className="agri-root" d="M12 16v3.2c0 .6-.7 1.1-1.3 1.3" opacity={0.75} />
          {/* Seed body */}
          <path className="agri-seed-body" d="M12 16.5c-1.8 0-3-1.2-3-2.6 0-1.4 1.6-2.9 3-2.9s3 1.5 3 2.9c0 1.4-1.2 2.6-3 2.6Z" fill="currentColor" fillOpacity={0.25} />
          {/* Emerging green shoot */}
          <path className="agri-sprout-stem" d="M12 11V6.5" />
          <path className="agri-leaf-r" d="M12 7.5c2 0 3.5-1.3 3.5-3-2 0-3.5 1.3-3.5 3Z" fill="currentColor" fillOpacity={0.22} />
        </svg>
      );

    case "wheat":
      return (
        <svg {...common}>
          <path className="agri-plant-stem" d="M12 20V6" />
          {/* Alternating wheat kernels */}
          <g className="agri-wheat-1">
            <path d="M12 17c-2.2-.2-3.4-1.5-3.4-3.1 1.7.1 3.4 1.3 3.4 3.1Z" fill="currentColor" fillOpacity={0.22} />
            <path d="M12 17c2.2-.2 3.4-1.5 3.4-3.1-1.7.1-3.4 1.3-3.4 3.1Z" fill="currentColor" fillOpacity={0.22} />
          </g>
          <g className="agri-wheat-2">
            <path d="M12 13c-2.2-.2-3.4-1.5-3.4-3.1 1.7.1 3.4 1.3 3.4 3.1Z" fill="currentColor" fillOpacity={0.24} />
            <path d="M12 13c2.2-.2 3.4-1.5 3.4-3.1-1.7.1-3.4 1.3-3.4 3.1Z" fill="currentColor" fillOpacity={0.24} />
          </g>
          <g className="agri-wheat-3">
            <path d="M12 9c-1.8-.4-2.5-1.7-2.2-3.2 1.4.4 2.4 1.6 2.2 3.2Z" fill="currentColor" fillOpacity={0.26} />
            <path d="M12 9c1.8-.4 2.5-1.7 2.2-3.2-1.4.4-2.4 1.6-2.2 3.2Z" fill="currentColor" fillOpacity={0.26} />
          </g>
        </svg>
      );

    case "weather":
      return (
        <svg {...common}>
          {/* Subtle moving sun behind cloud */}
          <g className="agri-sun">
            <circle cx="15.5" cy="8.5" r="3" fill="currentColor" fillOpacity={0.18} />
            <path d="M15.5 3.5v1M20 8.5h1M18.6 5.4l.7-.7" />
          </g>
          {/* Drifting cloud */}
          <g className="agri-cloud">
            <path d="M7.5 18.5h9a3 3 0 0 0 .3-6 4.2 4.2 0 0 0-8-1.2A3.2 3.2 0 0 0 7.5 18.5Z" fill="currentColor" fillOpacity={0.12} />
          </g>
        </svg>
      );

    case "market":
      return (
        <svg {...common}>
          {/* Small growing sprout left */}
          <path d="M4.5 19h15" opacity={0.4} />
          <path className="agri-sprout-stem" d="M7.5 19v-5.5" />
          <path className="agri-leaf-l" d="M7.5 15c-1.8 0-3-1.2-3-2.8 1.8 0 3 1.2 3 2.8Z" fill="currentColor" fillOpacity={0.22} />
          {/* Upward trend line right */}
          <path className="agri-trend" d="M10.5 15.5l3-3 2.3 1.8L20 9.2" strokeWidth={1.7} />
          <path className="agri-detect-2" d="M17.2 9.2H20V12" />
        </svg>
      );

    case "basket":
      return (
        <svg {...common}>
          <g className="agri-basket">
            {/* Leaves peeking out */}
            <path d="M9.5 10.5c0-2 1.2-3.5 2.5-3.5s2.5 1.5 2.5 3.5" opacity={0.75} />
            <path d="M7 10.5h10l-1.3 7.5A1.5 1.5 0 0 1 14.2 19h-4.4a1.5 1.5 0 0 1-1.5-1L7 10.5Z" fill="currentColor" fillOpacity={0.16} />
            <path d="M5.5 10.5h13" />
            <path d="M10 13.5v2.5M14 13.5v2.5" opacity={0.65} />
          </g>
        </svg>
      );

    case "delivery":
      return (
        <svg {...common}>
          {/* Agricultural path */}
          <path className="agri-road" d="M3 18.5h18" opacity={0.5} />
          {/* Moving delivery truck */}
          <g className="agri-truck">
            <rect x="4" y="9" width="9.5" height="6.5" rx="1" fill="currentColor" fillOpacity={0.16} />
            <path d="M13.5 11.2h3.1l2.2 2.3v2h-5.3v-4.3Z" fill="currentColor" fillOpacity={0.22} />
            <circle cx="7.8" cy="16.2" r="1.4" fill="currentColor" stroke="none" />
            <circle cx="16.2" cy="16.2" r="1.4" fill="currentColor" stroke="none" />
          </g>
        </svg>
      );

    case "chat":
      return (
        <svg {...common}>
          {/* Three animated leaf-shaped dots */}
          <path className="agri-dot-1" d="M5 16.5c-1.5 0-2.3-1-2.3-2.3 0-1.3 2.3-2.7 2.3-2.7s2.3 1.4 2.3 2.7c0 1.3-.8 2.3-2.3 2.3Z" fill="currentColor" stroke="none" />
          <path className="agri-dot-2" d="M12 16.5c-1.5 0-2.3-1-2.3-2.3 0-1.3 2.3-2.7 2.3-2.7s2.3 1.4 2.3 2.7c0 1.3-.8 2.3-2.3 2.3Z" fill="currentColor" stroke="none" />
          <path className="agri-dot-3" d="M19 16.5c-1.5 0-2.3-1-2.3-2.3 0-1.3 2.3-2.7 2.3-2.7s2.3 1.4 2.3 2.7c0 1.3-.8 2.3-2.3 2.3Z" fill="currentColor" stroke="none" />
        </svg>
      );
  }
};

export interface AgriLoaderProps {
  variant?: AgriLoaderVariant;
  size?: AgriLoaderSize;
  label?: string;
  sublabel?: string;
  layout?: "inline" | "stack";
  className?: string;
  iconClassName?: string;
}

export const AgriLoader = ({
  variant = "sprout",
  size,
  label,
  sublabel,
  layout = label ? "inline" : "inline",
  className,
  iconClassName,
}: AgriLoaderProps) => {
  const resolvedSize: AgriLoaderSize = size ?? (layout === "stack" ? "lg" : "sm");
  const px = SIZE_PX[resolvedSize];

  if (!label && !sublabel) {
    return (
      <span
        role="status"
        aria-label="Loading"
        className={cn("inline-flex items-center justify-center shrink-0", className)}
      >
        <span className={cn("inline-flex", iconClassName)}>
          <LoaderSvg variant={variant} px={px} />
        </span>
      </span>
    );
  }

  if (layout === "stack") {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn("flex flex-col items-center justify-center text-center gap-2.5", className)}
      >
        <span className={cn("inline-flex text-primary", iconClassName)}>
          <LoaderSvg variant={variant} px={px} />
        </span>
        {label && (
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-foreground">{label}</p>
            {sublabel && <p className="text-xs text-muted-foreground">{sublabel}</p>}
          </div>
        )}
      </div>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn("inline-flex items-center gap-2", className)}
    >
      <span className={cn("inline-flex shrink-0", iconClassName)}>
        <LoaderSvg variant={variant} px={px} />
      </span>
      <span>{label}</span>
    </span>
  );
};

export const AgriLoaderIcon = ({ variant, size = "xs", className }: AgriLoaderIconProps) => {
  const px = SIZE_PX[size];
  return (
    <span className={cn("inline-flex items-center justify-center shrink-0", className)} aria-hidden="true">
      <LoaderSvg variant={variant} px={px} />
    </span>
  );
};

export default AgriLoader;
