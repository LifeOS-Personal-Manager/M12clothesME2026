"""V20 服务端全套回归测试（独立临时库 + 生成测试图，不碰生产或外部服务）。"""

from __future__ import annotations

import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.backup_ops import create_server_backup, restore_server_backup
from app.config import is_port_free, pick_free_port
from app.db import connect_db
from app.main import create_app


def make_test_png() -> bytes:
    return b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"


def auth_headers(auth: dict) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {auth['token']}",
        "X-CSRF-Token": auth["csrf_token"],
    }


def register_user(client: TestClient, app, username: str, password: str = "StrongPass123!") -> dict:
    code = app.state.create_invite(expires_hours=24)
    resp = client.post(
        "/api/v1/auth/register",
        json={"invite_code": code, "username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_v20_1_invite_auth_csrf_ratelimit_and_strict_isolation(tmp_path: Path):
    """V20-1: 过期/重用邀请失败；A/B 双账户完全隔离（含图片）；登出失效；CSRF 与限流生效。"""
    app = create_app(tmp_path / "data")
    client = TestClient(app)

    # 1. 过期邀请码失败
    expired_code = app.state.create_invite(expires_hours=-1)
    r_exp = client.post(
        "/api/v1/auth/register",
        json={"invite_code": expired_code, "username": "late_user", "password": "StrongPass123!"},
    )
    assert r_exp.status_code == 400

    # 2. 单次邀请码注册 A 成功，重用同一邀请码失败
    inv_a = app.state.create_invite(expires_hours=24)
    r_a = client.post(
        "/api/v1/auth/register",
        json={"invite_code": inv_a, "username": "alice", "password": "StrongPass123!"},
    )
    assert r_a.status_code == 200
    alice = r_a.json()

    r_reuse = client.post(
        "/api/v1/auth/register",
        json={"invite_code": inv_a, "username": "alice2", "password": "StrongPass123!"},
    )
    assert r_reuse.status_code == 400

    # 3. 注册 B
    bob = register_user(client, app, "bob")

    # 4. A 建记录与上传私有图（原图与缩略图）
    r_push = client.post(
        "/api/v1/sync/push",
        headers=auth_headers(alice),
        json={
            "ops": [
                {
                    "op_id": "op-a-1",
                    "entity_type": "wardrobe",
                    "entity_id": "item-a-1",
                    "base_version": 0,
                    "deleted": False,
                    "payload": {"name": "Alice 藏青西装", "colorName": "藏青"},
                }
            ]
        },
    )
    assert r_push.status_code == 200

    r_media = client.post(
        "/api/v1/media",
        headers=auth_headers(alice),
        files={"file": ("jacket.png", make_test_png(), "image/png")},
        data={"kind": "original"},
    )
    assert r_media.status_code == 200
    media_id = r_media.json()["id"]

    # 5. B 通过列表、按 ID 读图、删图、同步推改均无法访问 A 的内容
    r_bob_pull = client.get("/api/v1/sync/pull?cursor=0", headers=auth_headers(bob))
    assert r_bob_pull.status_code == 200
    assert r_bob_pull.json()["items"] == []

    r_bob_img = client.get(f"/api/v1/media/{media_id}", headers=auth_headers(bob))
    assert r_bob_img.status_code == 404

    r_bob_del = client.delete(f"/api/v1/media/{media_id}", headers=auth_headers(bob))
    assert r_bob_del.status_code == 404

    # 6. 缺 CSRF 头的写请求被 403 拒绝
    r_no_csrf = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {alice['token']}"})
    assert r_no_csrf.status_code == 403

    # 7. A 正常登出后旧会话立即失效（401），且私有响应带 Cache-Control: no-store
    r_out = client.post("/api/v1/auth/logout", headers=auth_headers(alice))
    assert r_out.status_code == 200
    assert "no-store" in r_out.headers.get("cache-control", "")

    r_after = client.get("/api/v1/me", headers=auth_headers(alice))
    assert r_after.status_code == 401

    # 8. 连续登录失败触发 429 限流
    for _ in range(5):
        r_fail = client.post("/api/v1/auth/login", json={"username": "alice", "password": "WrongPassword!"})
        assert r_fail.status_code == 401
    r_429 = client.post("/api/v1/auth/login", json={"username": "alice", "password": "WrongPassword!"})
    assert r_429.status_code == 429


def test_v20_2_sync_dedupe_conflict_and_tombstone(tmp_path: Path):
    """V20-2: op_id 幂等重试总数不变；多端同步；并发改色返回 409 双版本；删除墓碑禁止旧编辑复活。"""
    app = create_app(tmp_path / "data")
    client = TestClient(app)
    alice = register_user(client, app, "alice")

    # 1. 同一 op_id 重试两次，总数不变
    op_body = {
        "ops": [
            {
                "op_id": "op-dup-1",
                "entity_type": "wardrobe",
                "entity_id": "item-1",
                "base_version": 0,
                "deleted": False,
                "payload": {"name": "衬衫", "colorName": "浅蓝"},
            }
        ]
    }
    assert client.post("/api/v1/sync/push", headers=auth_headers(alice), json=op_body).status_code == 200
    r_retry = client.post("/api/v1/sync/push", headers=auth_headers(alice), json=op_body)
    assert r_retry.status_code == 200
    assert r_retry.json()["applied"][0]["deduplicated"] is True

    # 2. 另一端 pull 看到 1 条 v1 记录
    pulled = client.get("/api/v1/sync/pull?cursor=0", headers=auth_headers(alice)).json()
    assert len(pulled["items"]) == 1
    assert pulled["items"][0]["version"] == 1

    # 3. 设备 A 把颜色改成米白（v1 -> v2）
    r_v2 = client.post(
        "/api/v1/sync/push",
        headers=auth_headers(alice),
        json={
            "ops": [
                {
                    "op_id": "op-color-a",
                    "entity_type": "wardrobe",
                    "entity_id": "item-1",
                    "base_version": 1,
                    "deleted": False,
                    "payload": {"name": "衬衫", "colorName": "米白"},
                }
            ]
        },
    )
    assert r_v2.status_code == 200

    # 4. 设备 B 离线基于 v1 改成藏青 -> 409 返回服务端和客户端双版本
    r_conflict = client.post(
        "/api/v1/sync/push",
        headers=auth_headers(alice),
        json={
            "ops": [
                {
                    "op_id": "op-color-b",
                    "entity_type": "wardrobe",
                    "entity_id": "item-1",
                    "base_version": 1,
                    "deleted": False,
                    "payload": {"name": "衬衫", "colorName": "藏青"},
                }
            ]
        },
    )
    assert r_conflict.status_code == 409
    detail = r_conflict.json()["detail"]
    assert detail["conflicts"][0]["server_payload"]["colorName"] == "米白"
    assert detail["conflicts"][0]["client_payload"]["colorName"] == "藏青"

    # 5. 设备 A 删除（v2 -> v3 deleted=True），随后设备 B 的旧编辑不能复活原件
    r_del = client.post(
        "/api/v1/sync/push",
        headers=auth_headers(alice),
        json={
            "ops": [
                {
                    "op_id": "op-del-a",
                    "entity_type": "wardrobe",
                    "entity_id": "item-1",
                    "base_version": 2,
                    "deleted": True,
                    "payload": {"name": "衬衫"},
                }
            ]
        },
    )
    assert r_del.status_code == 200

    r_resurrect = client.post(
        "/api/v1/sync/push",
        headers=auth_headers(alice),
        json={
            "ops": [
                {
                    "op_id": "op-stale-edit",
                    "entity_type": "wardrobe",
                    "entity_id": "item-1",
                    "base_version": 2,
                    "deleted": False,
                    "payload": {"name": "衬衫复活尝试"},
                }
            ]
        },
    )
    assert r_resurrect.status_code == 409
    assert r_resurrect.json()["detail"]["conflicts"][0]["reason"] == "deleted_tombstone_conflict"


def test_v20_3_and_v20_4_backup_restore_port_guard_and_account_deletion(tmp_path: Path):
    """V20-3 & V20-4: 隔离备份恢复核对校验值；缺图报错且原实例不动；端口占用切空闲端口；注销后旧备份不可复活访问。"""
    src_dir = tmp_path / "src_data"
    app = create_app(src_dir)
    client = TestClient(app)
    alice = register_user(client, app, "alice")
    bob = register_user(client, app, "bob")

    # Alice 上传图片并推送记录
    r_img = client.post(
        "/api/v1/media",
        headers=auth_headers(alice),
        files={"file": ("coat.png", make_test_png(), "image/png")},
    )
    assert r_img.status_code == 200
    media_id = r_img.json()["id"]

    # 1. 创建完整备份
    backup_dir = tmp_path / "backup_v1"
    manifest = create_server_backup(src_dir / "yiyousishi.sqlite3", src_dir / "media", backup_dir)
    assert manifest["media_count"] == 1

    # 2. 在全新隔离目录恢复成功
    restored_dir = tmp_path / "restored_data"
    res = restore_server_backup(backup_dir, restored_dir)
    assert res["restored_media_count"] == 1

    # 3. 删除备份包内一张图片后尝试恢复 -> 必须报错且不影响目标目录
    bad_backup = tmp_path / "backup_missing_img"
    create_server_backup(src_dir / "yiyousishi.sqlite3", src_dir / "media", bad_backup)
    for f in (bad_backup / "media").rglob("*.bin"):
        f.unlink()
    with pytest.raises(FileNotFoundError, match="缺少私有图片"):
        restore_server_backup(bad_backup, restored_dir)

    # 4. 端口占用时不终止进程，自动识别占用并挑选空闲端口
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as occupied:
        occupied.bind(("127.0.0.1", 0))
        occupied.listen(1)
        busy_port = occupied.getsockname()[1]
        assert is_port_free("127.0.0.1", busy_port) is False
        free_port = pick_free_port("127.0.0.1", busy_port)
        assert free_port != busy_port

    # 5. V20-4: Alice 导出并注销账号；Alice 会话和私有图立即失效，Bob 完好不受影响
    r_exp = client.get("/api/v1/me/export", headers=auth_headers(alice))
    assert r_exp.status_code == 200
    assert len(r_exp.json()["media"]) == 1

    r_del_me = client.delete("/api/v1/me", headers=auth_headers(alice))
    assert r_del_me.status_code == 200

    assert client.get("/api/v1/me", headers=auth_headers(alice)).status_code == 401
    assert client.get(f"/api/v1/media/{media_id}", headers=auth_headers(alice)).status_code == 401
    assert client.get("/api/v1/me", headers=auth_headers(bob)).status_code == 200

    # 6. 将注销前的旧备份恢复到 src_dir 时，自动应用已注销账户墓碑，Alice 仍不可登录或用旧会话访问
    restore_server_backup(backup_dir, src_dir)
    app_after = create_app(src_dir)
    client_after = TestClient(app_after)
    assert client_after.get("/api/v1/me", headers=auth_headers(alice)).status_code == 401
    assert client_after.post("/api/v1/auth/login", json={"username": "alice", "password": "StrongPass123!"}).status_code == 401
    assert client_after.get("/api/v1/me", headers=auth_headers(bob)).status_code == 200
