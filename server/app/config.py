"""服务端配置与空闲端口检查（默认仅绑定 127.0.0.1，数据与图片位于静态目录外）。"""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ServerConfig:
    data_dir: Path
    db_path: Path
    media_dir: Path
    host: str = "127.0.0.1"
    port: int = 8787
    max_media_bytes: int = 10 * 1024 * 1024
    login_rate_limit: int = 5
    login_rate_window_sec: int = 60
    session_ttl_hours: int = 24 * 7


def load_config(data_dir: Path | None = None) -> ServerConfig:
    base = data_dir or Path(os.environ.get("YYS_DATA_DIR", Path(__file__).resolve().parent.parent / "private"))
    base.mkdir(parents=True, exist_ok=True)
    media_dir = base / "media"
    media_dir.mkdir(parents=True, exist_ok=True)
    db_path = base / "yiyousishi.sqlite3"
    return ServerConfig(
        data_dir=base,
        db_path=db_path,
        media_dir=media_dir,
        host=os.environ.get("YYS_HOST", "127.0.0.1"),
        port=int(os.environ.get("YYS_PORT", "8787")),
    )


def is_port_free(host: str, port: int) -> bool:
    """检测目标回环端口是否空闲；占用时不终止任何已有进程。"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((host, port))
            return True
        except OSError:
            return False


def pick_free_port(host: str, preferred_port: int) -> int:
    """若首选端口空闲返回首选端口，否则向系统申请空闲回环端口。"""
    if is_port_free(host, preferred_port):
        return preferred_port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])
