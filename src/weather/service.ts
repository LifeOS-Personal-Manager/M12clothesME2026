/**
 * V21-3: 城市与日期天气服务（手填城市日期、绝不请求精确定位、按城市+日期独立缓存、超过 3 小时标记过期、支持手动覆盖与鞋履提示）。
 */

export const WEATHER_CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3 小时

export interface WeatherRecord {
  city: string;
  targetDate: string; // YYYY-MM-DD
  source: string;
  simulated: boolean;
  updatedAt: string; // ISO UTC
  temperatureC: number;
  rainy: boolean;
  summary: string;
  manualOverride?: boolean;
}

export interface WeatherViewResult {
  record: WeatherRecord | null;
  stale: boolean;
  shoeSwapHint?: string;
  errorMessage?: string;
}

export type WeatherFetcher = (city: string, targetDate: string) => Promise<WeatherRecord>;

/** 按 city::targetDate 独立缓存天气，切换城市绝不沿用旧城市结果 */
export class WeatherService {
  private cache = new Map<string, WeatherRecord>();

  private key(city: string, targetDate: string): string {
    return `${city.trim().toLowerCase()}::${targetDate.trim()}`;
  }

  isStale(record: WeatherRecord, nowMs = Date.now()): boolean {
    const updatedMs = new Date(record.updatedAt).getTime();
    if (Number.isNaN(updatedMs)) return true;
    return nowMs - updatedMs > WEATHER_CACHE_TTL_MS;
  }

  getShoeHint(record: WeatherRecord): string {
    if (record.rainy) {
      return '降雨天气建议优先耐雨橡胶底德比鞋或防滑运动鞋，避开浅色布面或麂皮乐福鞋';
    }
    return '晴好无雨，皮鞋、乐福鞋与白色步行鞋均可按场合自由选择';
  }

  setCached(record: WeatherRecord): void {
    this.cache.set(this.key(record.city, record.targetDate), record);
  }

  getCached(city: string, targetDate: string, nowMs = Date.now()): WeatherViewResult {
    const rec = this.cache.get(this.key(city, targetDate)) ?? null;
    if (!rec) return { record: null, stale: false };
    return {
      record: rec,
      stale: this.isStale(rec, nowMs),
      shoeSwapHint: this.getShoeHint(rec),
    };
  }

  async query(
    city: string,
    targetDate: string,
    fetcher: WeatherFetcher,
    options?: { nowMs?: number; timeoutMs?: number },
  ): Promise<WeatherViewResult> {
    const nowMs = options?.nowMs ?? Date.now();
    const cached = this.cache.get(this.key(city, targetDate));
    if (cached && !this.isStale(cached, nowMs)) {
      return {
        record: cached,
        stale: false,
        shoeSwapHint: this.getShoeHint(cached),
      };
    }

    const timeoutMs = options?.timeoutMs ?? 5000;
    try {
      const fresh = await Promise.race([
        fetcher(city, targetDate),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('天气服务响应超时，请手动选择冷暖与是否降雨')), timeoutMs),
        ),
      ]);
      this.setCached(fresh);
      return {
        record: fresh,
        stale: this.isStale(fresh, nowMs),
        shoeSwapHint: this.getShoeHint(fresh),
      };
    } catch (err) {
      return {
        record: cached ?? null,
        stale: cached ? this.isStale(cached, nowMs) : true,
        shoeSwapHint: cached ? this.getShoeHint(cached) : undefined,
        errorMessage: err instanceof Error ? err.message : '天气获取失败，已降级为手动选择',
      };
    }
  }

  applyManualOverride(city: string, targetDate: string, temperatureC: number, rainy: boolean): WeatherViewResult {
    const rec: WeatherRecord = {
      city: city.trim(),
      targetDate: targetDate.trim(),
      source: '手动覆盖',
      simulated: false,
      updatedAt: new Date().toISOString(),
      temperatureC,
      rainy,
      summary: rainy ? '手动标记：降雨' : '手动标记：无雨',
      manualOverride: true,
    };
    this.setCached(rec);
    return {
      record: rec,
      stale: false,
      shoeSwapHint: this.getShoeHint(rec),
    };
  }
}

export const weatherService = new WeatherService();
