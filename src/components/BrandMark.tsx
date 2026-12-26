import React from "react";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  wordmarkClassName?: string;
  subtitle?: string;
}

/**
 * Flat geometric brand glyph for AgroSmart AI:
 * two symmetrical leaves curving up from a single furrow stem.
 */
export const BrandGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={cn("w-5 h-5", className)}
    aria-hidden="true"
  >
    <path
      d="M12 20V11"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
    <path
      d="M12 13C12 8.5 8.5 5 4 5C4 9.5 7.5 13 12 13Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12 11C12 7 15.2 4 20 4C20 8 16.8 11 12 11Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const BrandMark: React.FC<BrandMarkProps> = ({
  className,
  size = "md",
  showWordmark = true,
  wordmarkClassName,
  subtitle,
}) => {
  const iconBox =
    size === "sm"
      ? "w-7 h-7 rounded-md"
      : size === "lg"
      ? "w-10 h-10 rounded-lg"
      : "w-8 h-8 rounded-lg";
  const iconSize =
    size === "sm" ? "w-4 h-4" : size === "lg" ? "w-5 h-5" : "w-[18px] h-[18px]";
  const textSize =
    size === "sm" ? "text-sm" : size === "lg" ? "text-lg" : "text-[15px]";

  return (
    <span className={cn("inline-flex items-center gap-2.5 min-w-0", className)}>
      <span
        className={cn(
          iconBox,
          "bg-primary text-primary-foreground flex items-center justify-center shrink-0"
        )}
      >
        <BrandGlyph className={iconSize} />
      </span>
      {showWordmark && (
        <span className="flex flex-col min-w-0 leading-none">
          <span
            className={cn(
              textSize,
              "font-medium tracking-[-0.015em] text-foreground truncate",
              wordmarkClassName
            )}
          >
            AgroSmart AI
          </span>
          {subtitle && (
            <span className="text-[11px] font-normal text-muted-foreground mt-1 truncate">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
};

export default BrandMark;
