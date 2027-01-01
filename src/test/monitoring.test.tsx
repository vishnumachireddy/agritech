import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { scrubPII, shouldRetryRequest, inferModule, __resetMonitoringForTests } from "@/lib/monitoring";
import RoleGuard from "@/components/RoleGuard";

describe("Frontend monitoring telemetry utilities", () => {
  beforeEach(() => {
    __resetMonitoringForTests();
  });

  it("scrubs emails, phone numbers, JWTs, Bearer tokens, and API keys", () => {
    const raw =
      "User farmer@example.com phone 9876543210 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abcdefg.hijklmn key=gsk_abcdefghijklmno12345";
    const cleaned = scrubPII(raw);
    expect(cleaned).not.toContain("farmer@example.com");
    expect(cleaned).not.toContain("9876543210");
    expect(cleaned).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(cleaned).not.toContain("gsk_abcdefghijklmno12345");
    expect(cleaned).toContain("[REDACTED_EMAIL]");
    expect(cleaned).toContain("[REDACTED_PHONE]");
  });

  it("retries ONLY idempotent GET/HEAD on transient 502/503/504 or network drop", () => {
    expect(shouldRetryRequest("GET", 503, 0)).toBe(true);
    expect(shouldRetryRequest("GET", 502, 0)).toBe(true);
    expect(shouldRetryRequest("HEAD", null, 0)).toBe(true);
    expect(shouldRetryRequest("GET", 503, 1)).toBe(false);
    expect(shouldRetryRequest("GET", 400, 0)).toBe(false);
    expect(shouldRetryRequest("GET", 401, 0)).toBe(false);
    expect(shouldRetryRequest("POST", 503, 0)).toBe(false);
    expect(shouldRetryRequest("PUT", null, 0)).toBe(false);
    expect(shouldRetryRequest("DELETE", 504, 0)).toBe(false);
  });

  it("infers application module from route", () => {
    expect(inferModule("/admin/monitoring")).toBe("monitoring");
    expect(inferModule("/farmer/spray-booking/history")).toBe("drone_booking");
    expect(inferModule("/consumer/bulk")).toBe("bulk_orders");
    expect(inferModule("/farmer/weather")).toBe("weather");
  });

  it("RoleGuard blocks users when role is missing or does not match allowedRole", () => {
    // Store an invalid role session (null role) -> should redirect to /auth/login
    localStorage.setItem("agri_token", "fake.eyJleHAiOjQxMDI0NDQ4MDB9.sig");
    localStorage.setItem("agri_user", JSON.stringify({ id: "u1", full_name: "No Role" }));

    render(
      <MemoryRouter initialEntries={["/admin/monitoring"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/auth/login" element={<div>Login Screen</div>} />
          <Route
            path="/admin/monitoring"
            element={
              <RoleGuard allowedRole="admin">
                <div>Secret Monitoring</div>
              </RoleGuard>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText("Secret Monitoring")).toBeNull();
    localStorage.clear();
  });
});
