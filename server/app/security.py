"""密码散列（scrypt）、会话令牌、CSRF 校验与登录失败限流。"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque


def hash_password(password: str) -> str:
    """使用带随机盐的 scrypt 生成不可逆密码散列。"""
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored: str) -> bool:
    """常量时间比对密码散列。"""
    parts = stored.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    salt = base64.b64decode(parts[1])
    expected = base64.b64decode(parts[2])
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return hmac.compare_digest(dk, expected)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_session_pair() -> tuple[str, str]:
    """生成 (session_token, csrf_token)。"""
    return secrets.token_urlsafe(32), secrets.token_urlsafe(24)


class LoginRateLimiter:
    """按客户端/用户名滑动窗口限制登录失败次数，防暴力破解。"""

    def __init__(self, max_failures: int = 5, window_sec: int = 60) -> None:
        self.max_failures = max_failures
        self.window_sec = window_sec
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        q = self._failures[key]
        while q and now - q[0] > self.window_sec:
            q.popleft()
        return len(q) >= self.max_failures

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        q = self._failures[key]
        while q and now - q[0] > self.window_sec:
            q.popleft()
        q.append(now)

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)
