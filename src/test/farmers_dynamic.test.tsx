import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { mergeFarmerProfiles } from "@/lib/farmers";
import ConsumerDashboard from "@/pages/consumer/ConsumerDashboard";

const mockUser = { id: "buyer-1", full_name: "Nithin Buyer", role: "consumer", region: "Prakasam" };

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: mockUser,
    role: "consumer",
  }),
}));

vi.mock("@/integrations/supabase/client", () => {
  const ch = {
    on: () => ch,
    subscribe: () => ch,
  };
  return {
    supabase: {
      channel: () => ch,
      removeChannel: vi.fn(),
    },
  };
});

describe("mergeFarmerProfiles & ConsumerDashboard dynamic farmers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("includes registered farmers even when farmer_details row is missing and deduplicates crops", () => {
    const merged = mergeFarmerProfiles(
      [
        {
          id: "f-real-1",
          full_name: "Kiran Reddy",
          region: "Prakasam",
          primary_crop: "Chilli",
          secondary_crop: "Cotton",
          land_area: 6,
          total_yield: 4200,
          monthly_production: 350,
          expected_price: 120,
          farming_type: "Organic",
          water_availability: "High",
          harvest_cycle: "Seasonal",
        },
        {
          id: "f-real-2",
          full_name: "Lakshmi Devi",
          region: "Kurnool",
          primary_crop: "Groundnut",
        },
      ],
      [],
      [
        { id: "c-1", farmer_id: "f-real-1", name: "Chilli", price: 125, quantity: 300, unit: "kg" },
        { id: "c-2", farmer_id: "f-real-1", name: "Red Gram", price: 95, quantity: 200, unit: "kg" },
      ]
    );

    expect(merged).toHaveLength(2);
    const kiran = merged.find((f) => f.id === "f-real-1")!;
    expect(kiran.crop_names).toEqual(["Chilli", "Cotton", "Red Gram"]);
    expect(kiran.listings).toHaveLength(2);

    const lakshmi = merged.find((f) => f.id === "f-real-2")!;
    expect(lakshmi.crop_names).toEqual(["Groundnut"]);
    expect(lakshmi.land_area).toBeNull();
  });

  it("shows registered farmers with crop names on Buyer Dashboard and opens full profile on click", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/rpc/get_public_farmer_profiles")) {
        return new Response(
          JSON.stringify([
            {
              id: "farmer-live-1",
              full_name: "MKV Vishnu",
              region: "Kurnool, Andhra Pradesh",
              primary_crop: "Rice",
              secondary_crop: "Groundnut",
              land_area: 7.5,
              total_yield: 5000,
              monthly_production: 450,
              expected_price: 68,
              farming_type: "Organic",
              water_availability: "High",
              harvest_cycle: "Seasonal",
              created_at: "2027-01-01T00:00:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/farmer_details")) {
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/crops")) {
        return new Response(
          JSON.stringify([
            {
              id: "crop-live-1",
              farmer_id: "farmer-live-1",
              farmer_name: "MKV Vishnu",
              name: "Sweet Potato",
              price: 45,
              quantity: 800,
              unit: "kg",
              location: "Kurnool, Andhra Pradesh",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/orders")) {
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    render(
      <MemoryRouter>
        <ConsumerDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("MKV Vishnu")).toBeInTheDocument();
    });

    expect(screen.getByText("Rice")).toBeInTheDocument();
    expect(screen.getByText("Sweet Potato")).toBeInTheDocument();
    expect(screen.queryByText(/Ramesh Kumar/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /MKV Vishnu/i }));

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
    expect(screen.getByText("7.5 acres")).toBeInTheDocument();
    expect(screen.getByText("5,000 kg")).toBeInTheDocument();
    expect(screen.getByText("Active produce listings (1)")).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalled();
  });
});
