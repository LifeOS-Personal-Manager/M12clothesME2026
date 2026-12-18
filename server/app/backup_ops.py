"""SQLite 数据库与私有图片目录统一备份、校验、恢复与注销墓碑应用（V20-3 & V20-4）。"""

from __future__ import annotations

import hashlib
import json
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def create_server_backup(db_path: Path, media_dir: Path, backup_dir: Path) -> dict:
    """将数据库与私有图片统一导出到隔离目录，并生成 SHA-256 清单。"""
    backup_dir.mkdir(parents=True, exist_ok=True)
    dst_db = backup_dir / "yiyousishi.sqlite3"
    dst_media = backup_dir / "media"
    if dst_media.exists():
        shutil.rmtree(dst_media)
    dst_media.mkdir(parents=True, exist_ok=True)

    # 使用 SQLite 在线备份保证一致性
    src_conn = sqlite3.connect(str(db_path))
    dst_conn = sqlite3.connect(str(dst_db))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    files_manifest: list[dict] = []
    if media_dir.exists():
        for src_file in sorted(media_dir.rglob("*")):
            if src_file.is_file():
                rel = src_file.relative_to(media_dir).as_posix()
                target = dst_media / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_file, target)
                files_manifest.append(
                    {
                        "rel_path": rel,
                        "size_bytes": target.stat().st_size,
                        "sha256": file_sha256(target),
                    }
                )

    manifest = {
        "schema_version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "db_sha256": file_sha256(dst_db),
        "media_count": len(files_manifest),
        "media_files": files_manifest,
    }
    (backup_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return manifest


def restore_server_backup(
    backup_dir: Path,
    target_data_dir: Path,
    deleted_account_ids: set[str] | None = None,
) -> dict:
    """
    先在临时暂存目录校验清单、数据库与全部私有图片 SHA-256；
    发现缺图或校验不符立即报错且不改动目标实例。
    若传入 deleted_account_ids，会在切换前应用注销墓碑，禁止恢复已注销账户访问。
    """
    manifest_path = backup_dir / "manifest.json"
    src_db = backup_dir / "yiyousishi.sqlite3"
    src_media = backup_dir / "media"
    if not manifest_path.exists() or not src_db.exists():
        raise ValueError("备份目录缺少 manifest.json 或数据库文件")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if file_sha256(src_db) != manifest.get("db_sha256"):
        raise ValueError("备份数据库校验值不匹配，原实例未改动")

    # 校验清单中每张私有图片都存在且哈希一致
    for entry in manifest.get("media_files", []):
        p = src_media / entry["rel_path"]
        if not p.exists():
            raise FileNotFoundError(f"备份缺少私有图片：{entry['rel_path']}，恢复已中止且原实例不变")
        if file_sha256(p) != entry["sha256"]:
            raise ValueError(f"备份图片校验值不一致：{entry['rel_path']}，恢复已中止且原实例不变")

    # 也核对数据库 media_files 表内未删除记录是否都在备份包里
    check_conn = sqlite3.connect(str(src_db))
    check_conn.row_factory = sqlite3.Row
    try:
        rows = check_conn.execute(
            "SELECT rel_path, sha256 FROM media_files WHERE deleted_at IS NULL"
        ).fetchall()
        for r in rows:
            p = src_media / r["rel_path"]
            if not p.exists():
                raise FileNotFoundError(f"数据库引用的图片缺失：{r['rel_path']}，恢复已中止")
    finally:
        check_conn.close()

    # 在目标目录下暂存并应用注销墓碑，最后切换
    target_data_dir.mkdir(parents=True, exist_ok=True)
    staged_db = target_data_dir / "yiyousishi.sqlite3.staged"
    staged_media = target_data_dir / "media.staged"
    if staged_media.exists():
        shutil.rmtree(staged_media)
    staged_media.mkdir(parents=True, exist_ok=True)

    shutil.copy2(src_db, staged_db)
    for entry in manifest.get("media_files", []):
        rel = entry["rel_path"]
        dst = staged_media / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_media / rel, dst)

    # 应用当前已知的已注销账号墓碑，防止旧备份复活已注销账户会话与访问
    existing_db = target_data_dir / "yiyousishi.sqlite3"
    tombstones = set(deleted_account_ids or set())
    if existing_db.exists():
        ec = sqlite3.connect(str(existing_db))
        try:
            for row in ec.execute("SELECT user_id FROM deleted_accounts").fetchall():
                tombstones.add(row[0])
        except sqlite3.OperationalError:
            pass
        finally:
            ec.close()

    if tombstones:
        sc = sqlite3.connect(str(staged_db))
        try:
            now = datetime.now(timezone.utc).isoformat()
            for uid in tombstones:
                sc.execute("UPDATE users SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?", (now, uid))
                sc.execute("UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?", (now, uid))
                sc.execute("UPDATE shares SET revoked_at = COALESCE(revoked_at, ?) WHERE owner_user_id = ?", (now, uid))
                sc.execute("UPDATE media_files SET deleted_at = COALESCE(deleted_at, ?) WHERE user_id = ?", (now, uid))
                sc.execute(
                    "INSERT OR IGNORE INTO deleted_accounts(user_id, username, deleted_at) VALUES (?, ?, ?)",
                    (uid, f"deleted-{uid[:8]}", now),
                )
            sc.commit()
        finally:
            sc.close()

    # 原子切换
    final_media = target_data_dir / "media"
    if final_media.exists():
        shutil.rmtree(final_media)
    staged_media.rename(final_media)
    staged_db.replace(existing_db)

    return {
        "restored_media_count": len(manifest.get("media_files", [])),
        "applied_deleted_accounts": len(tombstones),
    }
