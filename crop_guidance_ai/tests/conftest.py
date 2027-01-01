import os
import sys
import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import api_routes
from auth import get_password_hash


@pytest.fixture(scope="session", autouse=True)
def seed_isolated_test_users():
    """
    Production runtime ships with zero hardcoded default farmers or consumers.
    Seed synthetic test identities strictly for pytest execution and remove them on teardown.
    """
    test_users = [
        {
            "id": "farmer-demo-1",
            "email": "farmer@agri.com",
            "password": get_password_hash("farmer123"),
            "full_name": "Ramesh Kumar",
            "role": "farmer",
            "region": "Andhra Pradesh",
            "phone": "+91 9000000001",
            "primary_crop": "Rice",
            "secondary_crop": "Cotton",
            "land_area": 5.5,
            "total_yield": 4500,
            "monthly_production": 400,
            "expected_price": 65,
            "water_availability": "High",
            "farming_type": "Organic",
            "harvest_cycle": "Seasonal",
            "created_at": "2027-01-01T00:00:00",
        },
        {
            "id": "consumer-demo-1",
            "email": "consumer@agri.com",
            "password": get_password_hash("consumer123"),
            "full_name": "Anita Sharma",
            "role": "consumer",
            "region": "Telangana",
            "phone": "+91 9000000002",
            "created_at": "2027-01-01T00:00:00",
        },
    ]
    existing_ids = {u.get("id") for u in api_routes.IN_MEMORY_USERS}
    added_ids = []
    for u in test_users:
        if u["id"] not in existing_ids:
            api_routes.IN_MEMORY_USERS.append(u)
            added_ids.append(u["id"])
    yield
    if added_ids:
        api_routes.IN_MEMORY_USERS[:] = [
            u for u in api_routes.IN_MEMORY_USERS if u.get("id") not in added_ids
        ]
