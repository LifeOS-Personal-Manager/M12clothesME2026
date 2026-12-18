"""V21 服务端辅助接口回归测试（本地替身，不外发私照、不调用收费外部模型）。"""

from __future__ import annotations

from pathlib import Path
from fastapi.testclient import TestClient

from app.main import create_app


def test_v21_assist_consent_gate_and_weather_stub(tmp_path: Path):
    app = create_app(tmp_path / "data")
    client = TestClient(app)

    inv = app.state.create_invite(expires_hours=24)
    alice = client.post(
        "/api/v1/auth/register",
        json={"invite_code": inv, "username": "alice_v21", "password": "StrongPass123!"},
    ).json()
    headers = {"Authorization": f"Bearer {alice['token']}", "X-CSRF-Token": alice["csrf_token"]}

    r_img = client.post(
        "/api/v1/media",
        headers=headers,
        files={"file": ("sample.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "image/png")},
    )
    media_id = r_img.json()["id"]

    # 未确认 consent_confirmed=False 必须拒绝（400）
    r_deny = client.post(
        "/api/v1/assist/recognize",
        headers=headers,
        json={"media_id": media_id, "consent_confirmed": False},
    )
    assert r_deny.status_code == 400

    # 确认后返回候选（含 simulated=True 与 material=None），不自动写入 records
    r_ok = client.post(
        "/api/v1/assist/recognize",
        headers=headers,
        json={"media_id": media_id, "dominant_hex": "#22334A", "consent_confirmed": True},
    )
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["simulated"] is True
    assert body["candidates"]["material"]["value"] is None

    # 确认零自动入库
    pulled = client.get("/api/v1/sync/pull?cursor=0", headers=headers).json()
    assert pulled["items"] == []

    # V21-3 天气接口按手填城市与日期返回（明确标明本地替身）
    r_rain = client.get("/api/v1/weather?city=杭州&target_date=2026-12-21")
    assert r_rain.status_code == 200
    assert r_rain.json()["rainy"] is True
    assert r_rain.json()["simulated"] is True

    r_sun = client.get("/api/v1/weather?city=北京&target_date=2026-12-21")
    assert r_sun.status_code == 200
    assert r_sun.json()["rainy"] is False
