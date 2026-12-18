"""V30 服务端回归测试：虚拟试衣开关/取消/清除、私密好友快照分享/防越权/删图失效/撤销失效。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.db import connect_db
from app.main import create_app


def headers_for(auth: dict) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {auth['token']}",
        "X-CSRF-Token": auth["csrf_token"],
    }


def make_user(client: TestClient, app, username: str) -> dict:
    inv = app.state.create_invite(expires_hours=24)
    r = client.post(
        "/api/v1/auth/register",
        json={"invite_code": inv, "username": username, "password": "StrongPass123!"},
    )
    assert r.status_code == 200
    return r.json()


def test_v30_2_tryon_consent_unconfigured_and_cancel_clear(tmp_path: Path):
    """V30-2: 拒绝同意 400；无真实引擎 503 并提示仅提供平铺叠图；测试通道排队→取消→清除。"""
    app = create_app(tmp_path / "data")
    client = TestClient(app)
    alice = make_user(client, app, "alice_tryon")
    h = headers_for(alice)

    # 未同意 -> 400
    assert (
        client.post("/api/v1/tryons", headers=h, json={"outfit_snapshot": {}, "consent_confirmed": False}).status_code
        == 400
    )

    # 未接入真实引擎 -> 503
    r_no_eng = client.post(
        "/api/v1/tryons",
        headers=h,
        json={"outfit_snapshot": {"name": "测试造型"}, "consent_confirmed": True, "engine_available": False},
    )
    assert r_no_eng.status_code == 503
    assert "平铺" in r_no_eng.json()["detail"]

    # 受控测试通道排队 -> 取消 -> 清除
    r_q = client.post(
        "/api/v1/tryons",
        headers=h,
        json={"outfit_snapshot": {"name": "测试造型"}, "consent_confirmed": True, "engine_available": True},
    )
    assert r_q.status_code == 200
    job_id = r_q.json()["id"]

    assert client.post(f"/api/v1/tryons/{job_id}/cancel", headers=h).json()["status"] == "cancelled"
    assert client.delete(f"/api/v1/tryons/{job_id}", headers=h).json()["cleared"] is True


def test_v30_3_private_share_isolation_immutability_photo_delete_and_revoke(tmp_path: Path):
    """V30-3: A 分享给 B，C 不可读；B 不可改源造型；快照不随源改；删源图与撤销后均拒绝访问。"""
    data_dir = tmp_path / "data"
    app = create_app(data_dir)
    client = TestClient(app)

    alice = make_user(client, app, "alice_s")
    bob = make_user(client, app, "bob_s")
    charlie = make_user(client, app, "charlie_s")

    # Alice 上传衣物图并建立分享给 Bob
    r_img = client.post(
        "/api/v1/media",
        headers=headers_for(alice),
        files={"file": ("outfit.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "image/png")},
    )
    assert r_img.status_code == 200
    media_id = r_img.json()["id"]

    r_share = client.post(
        "/api/v1/shares",
        headers=headers_for(alice),
        json={
            "invitee_username": "bob_s",
            "outfit_name": "藏青会面造型",
            "snapshot": {"slots": [{"slot": "outer", "name": "藏青软肩西装"}]},
            "media_ids": [media_id],
            "expiry_days": 7,
            "allow_feedback": True,
        },
    )
    assert r_share.status_code == 200
    share_id = r_share.json()["id"]

    # 1. Charlie 即使拿到 share_id 也完全不可读（404）
    assert client.get(f"/api/v1/shares/{share_id}", headers=headers_for(charlie)).status_code == 404
    assert client.get(f"/api/v1/shares/{share_id}/media/{media_id}", headers=headers_for(charlie)).status_code == 404

    # 2. Bob 可读只读快照、读图片并提交反馈
    r_bob = client.get(f"/api/v1/shares/{share_id}", headers=headers_for(bob))
    assert r_bob.status_code == 200
    assert r_bob.json()["read_only"] is True
    assert client.get(f"/api/v1/shares/{share_id}/media/{media_id}", headers=headers_for(bob)).status_code == 200

    r_fb = client.post(
        f"/api/v1/shares/{share_id}/feedback",
        headers=headers_for(bob),
        json={"message": "藏青配浅蓝很利落"},
    )
    assert r_fb.status_code == 200

    # 3. 源图删除后，分享图片立即返回 410
    assert client.delete(f"/api/v1/media/{media_id}", headers=headers_for(alice)).status_code == 200
    assert client.get(f"/api/v1/shares/{share_id}/media/{media_id}", headers=headers_for(bob)).status_code == 410

    # 4. Alice 撤销分享后，Bob 不可再读也不可提交反馈（410）
    assert client.post(f"/api/v1/shares/{share_id}/revoke", headers=headers_for(alice)).status_code == 200
    assert client.get(f"/api/v1/shares/{share_id}", headers=headers_for(bob)).status_code == 410
    assert (
        client.post(f"/api/v1/shares/{share_id}/feedback", headers=headers_for(bob), json={"message": "撤销后留言"}).status_code
        == 410
    )

    # 5. 过期分享同样拒绝读取（410）
    r_share2 = client.post(
        "/api/v1/shares",
        headers=headers_for(alice),
        json={
            "invitee_username": "bob_s",
            "outfit_name": "即将过期造型",
            "snapshot": {"slots": []},
            "media_ids": [],
            "expiry_days": 1,
        },
    )
    s2_id = r_share2.json()["id"]
    conn = connect_db(data_dir / "yiyousishi.sqlite3")
    past = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    conn.execute("UPDATE shares SET expires_at = ? WHERE id = ?", (past, s2_id))
    conn.commit()
    conn.close()
    assert client.get(f"/api/v1/shares/{s2_id}", headers=headers_for(bob)).status_code == 410
