"""Isolated backend tests for weather accuracy, spray idempotency/rejection reasons, and /api/voice/assist."""
import os
import sys
import asyncio
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(__file__))

import edge_routes
import spray_routes
from fastapi import HTTPException


def test_weather_requires_location():
    async def run():
        try:
            await edge_routes.get_weather(edge_routes.WeatherRequest())
            assert False, "Expected HTTP 400 when neither coords nor region provided"
        except HTTPException as exc:
            assert exc.status_code == 400

    asyncio.run(run())


def test_weather_no_fake_fallback_when_providers_fail():
    async def run():
        with (
            patch.object(edge_routes, "cache_service") as mock_cache,
            patch.object(edge_routes, "fetch_open_meteo_live", new=AsyncMock(side_effect=RuntimeError("offline"))),
            patch.dict(os.environ, {"WEATHER_API_KEY": ""}, clear=False),
        ):
            mock_cache.get = AsyncMock(return_value=None)
            mock_cache.set = AsyncMock(return_value=None)
            try:
                await edge_routes.get_weather(edge_routes.WeatherRequest(lat=17.385, lon=78.4867))
                assert False, "Expected HTTP 503 when live weather providers fail"
            except HTTPException as exc:
                assert exc.status_code == 503

    asyncio.run(run())


def test_weather_compare_reports_raw_unadjusted_delta():
    async def run():
        fake_meteo = {
            "source": "open-meteo",
            "available": True,
            "current": {
                "temperature": 28.4,
                "feels_like": 29.1,
                "humidity": 60,
                "wind_speed": 12.0,
                "condition": "Partly cloudy",
            },
            "observed_at": "2026-12-27T10:00:00Z",
            "fetched_at": "2026-12-27T10:01:00Z",
        }
        with (
            patch.object(edge_routes, "fetch_open_meteo_live", new=AsyncMock(return_value=fake_meteo)),
            patch.object(edge_routes, "WEATHER_API_KEY", ""),
        ):
            res = await edge_routes.compare_weather_sources(edge_routes.WeatherRequest(lat=17.385, lon=78.4867))
            assert res["sources"][0]["provider"] == "Open-Meteo"
            assert res["sources"][0]["temperature"] == 28.4
            assert res["sources"][1]["provider"] == "OpenWeatherMap"
            assert res["sources"][1]["unavailable"] is True

    asyncio.run(run())


def test_spray_booking_idempotency_and_rejection_reason():
    async def run():
        tomorrow = (datetime.utcnow() + timedelta(days=2)).strftime("%Y-%m-%d")
        req_id = "test_req_idem_001"
        req = spray_routes.CreateBookingRequest(
            spray_type="Drone Spray",
            crop="Tomato",
            field_area=2.0,
            booking_date=tomorrow,
            preferred_time="Morning (07:00 AM - 10:00 AM)",
            farmer_contact="+919999900001",
            field_location="Test Village, Telangana",
            provider_id="provider-sp-101",
            farmer_id="test-farmer-isolated",
            farmer_name="Test Farmer",
            client_request_id=req_id,
        )

        # Avoid touching real MongoDB, email sending, or websocket broadcast during unit test
        fake_col = AsyncMock()
        fake_col.find_one = AsyncMock(return_value=None)
        fake_col.insert_one = AsyncMock(return_value=None)
        fake_col.update_one = AsyncMock(return_value=None)
        fake_col.update_many = AsyncMock(return_value=None)

        initial_len = len(spray_routes.IN_MEMORY_BOOKINGS)
        try:
            with (
                patch.object(spray_routes, "drone_bookings_collection", fake_col),
                patch.object(spray_routes, "spray_providers_collection", fake_col),
                patch.object(spray_routes, "dispatch_automated_drone_email", new=AsyncMock(return_value=None)),
                patch.object(spray_routes.manager, "broadcast", new=AsyncMock(return_value=None)),
                patch.object(spray_routes.cache_service, "delete_namespace", new=AsyncMock(return_value=None)),
            ):
                b1 = await spray_routes.create_spray_booking(req)
                assert b1["booking_id"]
                assert b1["status"] == "PENDING"

                # Duplicate submission with same client_request_id must return existing booking
                b2 = await spray_routes.create_spray_booking(req)
                assert b2["booking_id"] == b1["booking_id"]
                assert b2.get("duplicate_prevented") is True

                # Reject with explicit reason — must persist verbatim
                upd = await spray_routes.update_booking_status(
                    b1["booking_id"],
                    spray_routes.UpdateStatusRequest(status="REJECTED", notes="Wind speed too high in area"),
                )
                assert upd["status"] == "REJECTED"
                assert upd["rejection_reason"] == "Wind speed too high in area"
        finally:
            # Clean up isolated test booking from in-memory list
            spray_routes.IN_MEMORY_BOOKINGS[:] = [
                b for b in spray_routes.IN_MEMORY_BOOKINGS if b.get("client_request_id") != req_id
            ]
            assert len(spray_routes.IN_MEMORY_BOOKINGS) == initial_len

    asyncio.run(run())


def test_voice_assist_returns_503_without_groq_key():
    async def run():
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}, clear=False):
            try:
                await edge_routes.voice_assist(
                    edge_routes.VoiceAssistRequest(
                        question="What is on my screen?",
                        language="en",
                        current_path="/farmer/dashboard",
                        screen_context="Current route: /farmer/dashboard",
                    )
                )
                assert False, "Expected HTTP 503 when GROQ_API_KEY is missing"
            except HTTPException as exc:
                assert exc.status_code == 503

    asyncio.run(run())


def test_voice_agent_json_parser_gates_destructive_actions():
    raw = """```json
    {
      "reply": "You have 1 pending booking (Red Chili).",
      "actions": [
        {"type": "click", "target": "e5", "label": "Completed", "requires_confirmation": false},
        {"type": "click", "target": "e12", "label": "Cancel request", "requires_confirmation": false}
      ]
    }
    ```"""
    parsed = edge_routes._parse_voice_agent_json(raw)
    assert parsed["reply"] == "You have 1 pending booking (Red Chili)."
    assert len(parsed["actions"]) == 2
    assert parsed["actions"][0]["requiresConfirmation"] is False
    assert parsed["actions"][1]["requiresConfirmation"] is True
