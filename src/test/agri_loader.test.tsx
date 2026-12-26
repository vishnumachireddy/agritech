import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgriLoader, AgriLoaderIcon, type AgriLoaderVariant } from "@/components/ui/agri-loader";

const ALL_VARIANTS: AgriLoaderVariant[] = [
  "sprout",
  "plant",
  "scanner",
  "upload",
  "seed",
  "wheat",
  "weather",
  "market",
  "basket",
  "delivery",
  "chat",
];

describe("AgriLoader", () => {
  it("renders all 11 agriculture-themed variants with status role and label", () => {
    for (const variant of ALL_VARIANTS) {
      const { unmount } = render(
        <AgriLoader variant={variant} label={`Loading ${variant}...`} layout="stack" />
      );
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.getByText(`Loading ${variant}...`)).toBeInTheDocument();
      unmount();
    }
  });

  it("renders inline icon variant for buttons without visible label", () => {
    const { container } = render(<AgriLoaderIcon variant="delivery" size="xs" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute("width", "16");
    expect(svg).toHaveAttribute("height", "16");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});
