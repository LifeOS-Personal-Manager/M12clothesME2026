"""V21 可替换辅助能力提供方（单品识图与城市天气：默认本地替身/未接入付费外部 API）。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


def utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def recognize_item_local_stub(media_id: str, dominant_hex: str | None = None) -> dict[str, Any]:
    """
    可替换单品识别接口的本机替身实现：
    - 绝不向第三方外发照片
    - 未知材质返回 None（不猜测编造）
    - 返回结果仅作候选，绝不直接写入衣橱
    """
    return {
        "provider": "local-stub (未接入外部视觉模型)",
        "simulated": True,
        "media_id": media_id,
        "generated_at": utc_iso(),
        "candidates": {
            "slot": {"value": "top", "confidence": 0.62},
            "color_hex": {"value": dominant_hex or "#22334A", "confidence": 0.85},
            "texture": {"value": "平纹/待确认", "confidence": 0.45},
            "material": {"value": None, "confidence": 0.0},
        },
        "notice": "当前为本机替身识别，所有字段须由本人核对确认后再入库。",
    }


def query_city_weather_stub(city: str, target_date: str) -> dict[str, Any]:
    """
    城市日期天气查询替身（手填城市与日期，绝不申请精确定位）。
    正式接入外部天气 API 前明确标记 source 为本地替身，支持前端手动覆盖。
    """
    clean_city = city.strip()
    if not clean_city:
        raise ValueError("请填写城市名称")
    is_rainy = any(k in clean_city for k in ("雨", "杭州", "梅雨"))
    temp_c = 15 if is_rainy else 20
    return {
        "city": clean_city,
        "target_date": target_date,
        "source": "local-weather-stub (待实联外部天气源)",
        "simulated": True,
        "updated_at": utc_iso(),
        "temperature_c": temp_c,
        "rainy": is_rainy,
        "summary": "小雨偏凉，建议优先防泼水外层与耐雨鞋履" if is_rainy else "多云温和，适合常规春秋叠穿",
    }
