"""《衣有四时》FastAPI 私有同步、鉴权、媒体与运维接口（/api/v1）。"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .config import ServerConfig, load_config
from .db import connect_db, init_db, next_cursor
from .providers import query_city_weather_stub, recognize_item_local_stub
from .security import LoginRateLimiter, generate_session_pair, hash_password, hash_token, verify_password


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_iso(dt: datetime | None = None) -> str:
    return (dt or utc_now()).isoformat()


class RegisterRequest(BaseModel):
    invite_code: str = Field(min_length=4)
    username: str = Field(min_length=2, max_length=48)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    username: str
    password: str


class SyncOpItem(BaseModel):
    op_id: str = Field(min_length=1)
    entity_type: str
    entity_id: str
    base_version: int = 0
    deleted: bool = False
    payload: dict[str, Any] = Field(default_factory=dict)


class SyncPushRequest(BaseModel):
    ops: list[SyncOpItem]


class AssistRecognizeRequest(BaseModel):
    media_id: str
    dominant_hex: str | None = None
    consent_confirmed: bool = False


def create_app(data_dir: Path | None = None) -> FastAPI:
    cfg: ServerConfig = load_config(data_dir)
    init_db(cfg.db_path)
    limiter = LoginRateLimiter(
        max_failures=cfg.login_rate_limit,
        window_sec=cfg.login_rate_window_sec,
    )

    app = FastAPI(title="衣有四时私有同步服务", version="2.0.0")
    app.state.config = cfg
    app.state.limiter = limiter

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://127.0.0.1:4179"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def no_shared_cache_middleware(request: Request, call_next):
        resp: Response = await call_next(request)
        if request.url.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store, private"
            resp.headers["Pragma"] = "no-cache"
        return resp

    def get_conn() -> sqlite3.Connection:
        return connect_db(cfg.db_path)

    def create_invite(expires_hours: int = 24, code: str | None = None) -> str:
        inv_code = code or f"INV-{uuid.uuid4().hex[:10].upper()}"
        expires = utc_iso(utc_now() + timedelta(hours=expires_hours))
        conn = get_conn()
        try:
            conn.execute(
                "INSERT INTO invites(code, expires_at, created_at) VALUES (?, ?, ?)",
                (inv_code, expires, utc_iso()),
            )
            conn.commit()
        finally:
            conn.close()
        return inv_code

    app.state.create_invite = create_invite

    def require_session(
        authorization: str | None = Header(default=None),
        x_csrf_token: str | None = Header(default=None),
        request: Request = None,  # type: ignore[assignment]
    ) -> dict[str, Any]:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="未登录或会话缺失")
        raw_token = authorization.removeprefix("Bearer ").strip()
        th = hash_token(raw_token)
        conn = get_conn()
        try:
            row = conn.execute(
                """
                SELECT s.token_hash, s.csrf_token, s.user_id, s.expires_at, s.revoked_at,
                       u.username, u.deleted_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?
                """,
                (th,),
            ).fetchone()
        finally:
            conn.close()

        if not row or row["revoked_at"] is not None or row["deleted_at"] is not None:
            raise HTTPException(status_code=401, detail="会话已失效或已退出")
        if datetime.fromisoformat(row["expires_at"]) < utc_now():
            raise HTTPException(status_code=401, detail="会话已过期，请重新登录")

        # 状态修改请求校验 CSRF Token
        if request and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if not x_csrf_token or x_csrf_token != row["csrf_token"]:
                raise HTTPException(status_code=403, detail="CSRF 校验失败")

        return {
            "user_id": row["user_id"],
            "username": row["username"],
            "token_hash": row["token_hash"],
            "csrf_token": row["csrf_token"],
        }

    @app.get("/health")
    def health() -> dict[str, Any]:
        conn = get_conn()
        try:
            conn.execute("SELECT 1").fetchone()
        finally:
            conn.close()
        return {"status": "ok", "version": app.version, "db": "ready"}

    @app.post("/api/v1/auth/register")
    def register(req: RegisterRequest) -> dict[str, Any]:
        conn = get_conn()
        try:
            inv = conn.execute("SELECT * FROM invites WHERE code = ?", (req.invite_code,)).fetchone()
            if not inv:
                raise HTTPException(status_code=400, detail="邀请码无效")
            if inv["used_by"] is not None:
                raise HTTPException(status_code=400, detail="邀请码已被使用")
            if datetime.fromisoformat(inv["expires_at"]) < utc_now():
                raise HTTPException(status_code=400, detail="邀请码已过期")

            existing = conn.execute("SELECT id FROM users WHERE username = ?", (req.username,)).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail="用户名已存在")

            user_id = f"usr-{uuid.uuid4().hex}"
            now_s = utc_iso()
            pw_hash = hash_password(req.password)
            conn.execute(
                "INSERT INTO users(id, username, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (user_id, req.username, pw_hash, now_s),
            )
            conn.execute(
                "UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?",
                (user_id, now_s, req.invite_code),
            )

            raw_token, csrf_token = generate_session_pair()
            expires = utc_iso(utc_now() + timedelta(hours=cfg.session_ttl_hours))
            conn.execute(
                "INSERT INTO sessions(token_hash, csrf_token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
                (hash_token(raw_token), csrf_token, user_id, expires, now_s),
            )
            conn.commit()
            return {
                "user_id": user_id,
                "username": req.username,
                "token": raw_token,
                "csrf_token": csrf_token,
            }
        finally:
            conn.close()

    @app.post("/api/v1/auth/login")
    def login(req: LoginRequest, request: Request) -> dict[str, Any]:
        client_key = f"{request.client.host if request.client else 'local'}:{req.username}"
        if limiter.is_limited(client_key):
            raise HTTPException(status_code=429, detail="登录失败次数过多，请稍后再试")

        conn = get_conn()
        try:
            user = conn.execute(
                "SELECT id, username, password_hash, deleted_at FROM users WHERE username = ?",
                (req.username,),
            ).fetchone()
            if not user or user["deleted_at"] is not None or not verify_password(req.password, user["password_hash"]):
                limiter.record_failure(client_key)
                raise HTTPException(status_code=401, detail="用户名或密码错误")

            limiter.reset(client_key)
            raw_token, csrf_token = generate_session_pair()
            now_s = utc_iso()
            expires = utc_iso(utc_now() + timedelta(hours=cfg.session_ttl_hours))
            conn.execute(
                "INSERT INTO sessions(token_hash, csrf_token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
                (hash_token(raw_token), csrf_token, user["id"], expires, now_s),
            )
            conn.commit()
            return {
                "user_id": user["id"],
                "username": user["username"],
                "token": raw_token,
                "csrf_token": csrf_token,
            }
        finally:
            conn.close()

    @app.post("/api/v1/auth/logout")
    def logout(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
        conn = get_conn()
        try:
            conn.execute(
                "UPDATE sessions SET revoked_at = ? WHERE token_hash = ?",
                (utc_iso(), session["token_hash"]),
            )
            conn.commit()
        finally:
            conn.close()
        return {"ok": True}

    @app.get("/api/v1/me")
    def get_me(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
        return {"user_id": session["user_id"], "username": session["username"]}

    @app.get("/api/v1/me/export")
    def export_me(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT entity_type, entity_id, version, deleted, payload_json, updated_at, cursor_seq FROM records WHERE user_id = ? ORDER BY cursor_seq ASC",
                (session["user_id"],),
            ).fetchall()
            media = conn.execute(
                "SELECT id, kind, mime_type, sha256, size_bytes, created_at FROM media_files WHERE user_id = ? AND deleted_at IS NULL",
                (session["user_id"],),
            ).fetchall()
            return {
                "exported_at": utc_iso(),
                "user_id": session["user_id"],
                "username": session["username"],
                "records": [
                    {
                        "entity_type": r["entity_type"],
                        "entity_id": r["entity_id"],
                        "version": r["version"],
                        "deleted": bool(r["deleted"]),
                        "payload": json.loads(r["payload_json"]),
                        "updated_at": r["updated_at"],
                    }
                    for r in rows
                ],
                "media": [dict(m) for m in media],
            }
        finally:
            conn.close()

    @app.delete("/api/v1/me")
    def delete_me(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
        """确认注销账户：失效全部会话、分享与私有图片，写入注销墓碑，绝不影响其他账户。"""
        uid = session["user_id"]
        now_s = utc_iso()
        conn = get_conn()
        try:
            media_rows = conn.execute(
                "SELECT id, rel_path FROM media_files WHERE user_id = ? AND deleted_at IS NULL",
                (uid,),
            ).fetchall()
            for mr in media_rows:
                p = cfg.media_dir / mr["rel_path"]
                if p.exists():
                    p.unlink(missing_ok=True)
            conn.execute("UPDATE media_files SET deleted_at = ? WHERE user_id = ?", (now_s, uid))
            conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ?", (now_s, uid))
            conn.execute("UPDATE shares SET revoked_at = ? WHERE owner_user_id = ?", (now_s, uid))
            conn.execute("UPDATE users SET deleted_at = ? WHERE id = ?", (now_s, uid))
            conn.execute(
                "INSERT OR IGNORE INTO deleted_accounts(user_id, username, deleted_at) VALUES (?, ?, ?)",
                (uid, session["username"], now_s),
            )
            conn.commit()
        finally:
            conn.close()
        return {"deleted": True, "user_id": uid}

    @app.get("/api/v1/sync/pull")
    def sync_pull(
        cursor: int = Query(default=0, ge=0),
        session: dict[str, Any] = Depends(require_session),
    ) -> dict[str, Any]:
        conn = get_conn()
        try:
            rows = conn.execute(
                """
                SELECT entity_type, entity_id, version, deleted, payload_json, updated_at, cursor_seq
                FROM records
                WHERE user_id = ? AND cursor_seq > ?
                ORDER BY cursor_seq ASC
                """,
                (session["user_id"], cursor),
            ).fetchall()
            next_c = cursor
            items = []
            for r in rows:
                next_c = max(next_c, int(r["cursor_seq"]))
                items.append(
                    {
                        "entity_type": r["entity_type"],
                        "entity_id": r["entity_id"],
                        "version": r["version"],
                        "deleted": bool(r["deleted"]),
                        "payload": json.loads(r["payload_json"]),
                        "updated_at": r["updated_at"],
                        "cursor_seq": r["cursor_seq"],
                    }
                )
            return {"cursor": next_c, "items": items}
        finally:
            conn.close()

    @app.post("/api/v1/sync/push")
    def sync_push(
        req: SyncPushRequest,
        session: dict[str, Any] = Depends(require_session),
    ) -> dict[str, Any]:
        """
        按 op_id 幂等去重；版本号不匹配返回 409 与双端内容；
        若服务端已标记 deleted=1（墓碑），旧编辑不能复活原件，返回 409 冲突。
        """
        uid = session["user_id"]
        conn = get_conn()
        applied: list[dict[str, Any]] = []
        conflicts: list[dict[str, Any]] = []
        try:
            for op in req.ops:
                dup = conn.execute(
                    "SELECT 1 FROM sync_ops WHERE user_id = ? AND op_id = ?",
                    (uid, op.op_id),
                ).fetchone()
                if dup:
                    applied.append({"op_id": op.op_id, "deduplicated": True})
                    continue

                cur = conn.execute(
                    "SELECT version, deleted, payload_json, updated_at FROM records WHERE user_id = ? AND entity_type = ? AND entity_id = ?",
                    (uid, op.entity_type, op.entity_id),
                ).fetchone()

                if cur is not None:
                    cur_ver = int(cur["version"])
                    cur_del = bool(cur["deleted"])
                    # 已删除记录不可被旧版本编辑复活
                    if cur_del and not op.deleted:
                        conflicts.append(
                            {
                                "op_id": op.op_id,
                                "entity_type": op.entity_type,
                                "entity_id": op.entity_id,
                                "reason": "deleted_tombstone_conflict",
                                "server_version": cur_ver,
                                "server_deleted": True,
                                "server_payload": json.loads(cur["payload_json"]),
                                "client_payload": op.payload,
                            }
                        )
                        continue
                    if op.base_version != cur_ver:
                        conflicts.append(
                            {
                                "op_id": op.op_id,
                                "entity_type": op.entity_type,
                                "entity_id": op.entity_id,
                                "reason": "version_mismatch",
                                "server_version": cur_ver,
                                "server_deleted": cur_del,
                                "server_payload": json.loads(cur["payload_json"]),
                                "client_payload": op.payload,
                            }
                        )
                        continue
                    new_ver = cur_ver + 1
                else:
                    new_ver = 1

                seq = next_cursor(conn, uid)
                now_s = utc_iso()
                conn.execute(
                    """
                    INSERT INTO records(user_id, entity_type, entity_id, version, deleted, payload_json, updated_at, cursor_seq)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET
                        version = excluded.version,
                        deleted = excluded.deleted,
                        payload_json = excluded.payload_json,
                        updated_at = excluded.updated_at,
                        cursor_seq = excluded.cursor_seq
                    """,
                    (
                        uid,
                        op.entity_type,
                        op.entity_id,
                        new_ver,
                        1 if op.deleted else 0,
                        json.dumps(op.payload, ensure_ascii=False),
                        now_s,
                        seq,
                    ),
                )
                conn.execute(
                    "INSERT INTO sync_ops(user_id, op_id, applied_at) VALUES (?, ?, ?)",
                    (uid, op.op_id, now_s),
                )
                applied.append(
                    {
                        "op_id": op.op_id,
                        "entity_id": op.entity_id,
                        "version": new_ver,
                        "cursor_seq": seq,
                    }
                )

            conn.commit()
        finally:
            conn.close()

        if conflicts:
            raise HTTPException(
                status_code=409,
                detail={"applied": applied, "conflicts": conflicts},
            )
        return {"applied": applied, "conflicts": []}

    @app.post("/api/v1/media")
    async def upload_media(
        file: UploadFile = File(...),
        kind: str = Form(default="original"),
        session: dict[str, Any] = Depends(require_session),
    ) -> dict[str, Any]:
        raw = await file.read()
        if len(raw) == 0:
            raise HTTPException(status_code=400, detail="空文件")
        if len(raw) > cfg.max_media_bytes:
            raise HTTPException(status_code=413, detail="图片超过 10 MB 上限")

        uid = session["user_id"]
        media_id = f"med-{uuid.uuid4().hex}"
        sha = hashlib.sha256(raw).hexdigest()
        rel_path = f"{uid}/{media_id}.bin"
        dst = cfg.media_dir / rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(raw)

        conn = get_conn()
        try:
            conn.execute(
                """
                INSERT INTO media_files(id, user_id, kind, mime_type, sha256, size_bytes, rel_path, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (media_id, uid, kind, file.content_type or "application/octet-stream", sha, len(raw), rel_path, utc_iso()),
            )
            conn.commit()
        finally:
            conn.close()
        return {"id": media_id, "sha256": sha, "size_bytes": len(raw), "kind": kind}

    @app.get("/api/v1/media/{media_id}")
    def get_media(
        media_id: str,
        session: dict[str, Any] = Depends(require_session),
    ):
        """私有图片每次鉴权读取；越权对象统一返回 404，不可枚举他人文件。"""
        conn = get_conn()
        try:
            row = conn.execute(
                "SELECT rel_path, mime_type FROM media_files WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
                (media_id, session["user_id"]),
            ).fetchone()
        finally:
            conn.close()

        if not row:
            raise HTTPException(status_code=404, detail="图片不存在")
        p = cfg.media_dir / row["rel_path"]
        if not p.exists():
            raise HTTPException(status_code=404, detail="图片不存在")
        return FileResponse(
            path=str(p),
            media_type=row["mime_type"],
            headers={"Cache-Control": "no-store, private"},
        )

    @app.delete("/api/v1/media/{media_id}")
    def delete_media(
        media_id: str,
        session: dict[str, Any] = Depends(require_session),
    ) -> dict[str, Any]:
        conn = get_conn()
        try:
            row = conn.execute(
                "SELECT rel_path FROM media_files WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
                (media_id, session["user_id"]),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="图片不存在")
            p = cfg.media_dir / row["rel_path"]
            p.unlink(missing_ok=True)
            conn.execute("UPDATE media_files SET deleted_at = ? WHERE id = ?", (utc_iso(), media_id))
            conn.commit()
        finally:
            conn.close()
        return {"deleted": True, "id": media_id}

    @app.post("/api/v1/assist/recognize")
    def assist_recognize(
        req: AssistRecognizeRequest,
        session: dict[str, Any] = Depends(require_session),
    ) -> dict[str, Any]:
        """V21-1: 传入已确认的本人图片引用返回候选，不直接写入衣橱。"""
        if not req.consent_confirmed:
            raise HTTPException(status_code=400, detail="未经用户确认处理范围，已拒绝识别")
        conn = get_conn()
        try:
            row = conn.execute(
                "SELECT id FROM media_files WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
                (req.media_id, session["user_id"]),
            ).fetchone()
        finally:
            conn.close()
        if not row:
            raise HTTPException(status_code=404, detail="图片引用不存在或无权访问")
        return recognize_item_local_stub(req.media_id, req.dominant_hex)

    @app.get("/api/v1/weather")
    def get_weather(
        city: str = Query(min_length=1, max_length=48),
        target_date: str = Query(min_length=8, max_length=16),
    ) -> dict[str, Any]:
        """V21-3: 按手填城市与日期查询天气（本地替身，无需精确定位）。"""
        return query_city_weather_stub(city, target_date)

    return app


app = create_app()
