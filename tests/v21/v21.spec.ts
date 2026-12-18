import { describe, it, expect, vi } from 'vitest';
import {
  extractDominantColorFromRgbPixels,
  localColorRecognitionProvider,
  runRecognitionWithConsent,
  type RecognitionProvider,
} from '@/assist/itemRecognition';
import { commitBreakdownReview, proposeReferenceBreakdown } from '@/assist/referenceBreakdown';
import { WEATHER_CACHE_TTL_MS, WeatherService, type WeatherRecord } from '@/weather/service';
import { createDemoWardrobeItems } from '@/catalog/seedData';

describe('V21-1 单品识别（本地取色、零自动入库与拒绝外发零请求）', () => {
  it('V21-1: 用本地色块图核对主色；未知材质留空；拒绝外发时网络请求为 0；超时保留手工表单', async () => {
    // 1. 本地色块像素取色（藏青 RGB 34, 51, 74）
    const color = extractDominantColorFromRgbPixels([
      [34, 51, 74],
      [36, 52, 76],
    ]);
    expect(color.colorName).toBe('藏青');

    const proposal = await runRecognitionWithConsent(localColorRecognitionProvider, false, {
      rgbPixels: [[34, 51, 74]],
      filenameHint: 'unknown_garment.png',
    });
    expect(proposal.colorName.value).toBe('藏青');
    expect(proposal.material.value).toBeNull();
    expect(proposal.lowConfidenceWarning).toBeTruthy();

    // 2. 拒绝外发给外部提供方 -> analyze 绝不被调用（零网络图片请求）
    const spyAnalyze = vi.fn();
    const externalProvider: RecognitionProvider = {
      name: 'mock-external-vision',
      destination: '外部识别接口',
      requiresUpload: true,
      analyze: spyAnalyze,
    };
    await expect(runRecognitionWithConsent(externalProvider, false, {})).rejects.toThrow(/拒绝外发/);
    expect(spyAnalyze).not.toHaveBeenCalled();

    // 3. 超时降级
    const slowProvider: RecognitionProvider = {
      name: 'slow-provider',
      destination: '慢速接口',
      requiresUpload: false,
      analyze: () => new Promise(() => {}),
    };
    await expect(runRecognitionWithConsent(slowProvider, true, {}, { timeoutMs: 20 })).rejects.toThrow(/超时/);
  });
});

describe('V21-2 参考照片拆解与受限链接处理', () => {
  it('V21-2: 3 个候选仅接受 2 个则元素库增加 2 个；无匹配展示缺口；无权限链接仅留来源不绕过', () => {
    const proposed = proposeReferenceBreakdown({
      title: '藏青短外套参考',
      primaryColorName: '藏青',
      primaryColorHex: '#22334A',
    });
    expect(proposed.candidates.length).toBe(3);

    proposed.candidates[0].decision = 'accepted';
    proposed.candidates[1].decision = 'accepted';
    proposed.candidates[2].decision = 'rejected';

    const result = commitBreakdownReview(proposed.candidates, createDemoWardrobeItems('demo'), 'demo');
    expect(result.acceptedElements.length).toBe(2);
    expect(result.matchedWardrobeItems.length).toBeGreaterThan(0);

    // 空衣橱时展示缺口
    const emptyRes = commitBreakdownReview(proposed.candidates, [], 'personal');
    expect(emptyRes.gaps.length).toBe(2);

    // 无权限链接只保留来源说明，不绕过
    const restricted = proposeReferenceBreakdown({
      title: '受限页面',
      sourceUrl: 'https://private.example.com/post/1',
      restrictedAccess: true,
    });
    expect(restricted.candidates.length).toBe(0);
    expect(restricted.accessNotice).toContain('未尝试绕过');
  });
});

describe('V21-3 城市天气缓存隔离、3 小时过期与降级', () => {
  it('V21-3: 雨天与晴天换鞋提示；切换城市不沿用旧城结果；超过 3 小时标记过期并支持手动覆盖', async () => {
    const svc = new WeatherService();
    const baseNow = Date.parse('2026-12-18T10:00:00.000Z');

    const fetcher = async (city: string, targetDate: string): Promise<WeatherRecord> => ({
      city,
      targetDate,
      source: 'test-weather-stub',
      simulated: true,
      updatedAt: new Date(baseNow).toISOString(),
      temperatureC: city === '杭州' ? 14 : 21,
      rainy: city === '杭州',
      summary: city === '杭州' ? '小雨' : '晴',
    });

    const hz = await svc.query('杭州', '2026-12-21', fetcher, { nowMs: baseNow });
    expect(hz.record?.rainy).toBe(true);
    expect(hz.shoeSwapHint).toContain('耐雨');

    // 切换城市北京不沿用杭州结果
    const bj = await svc.query('北京', '2026-12-21', fetcher, { nowMs: baseNow });
    expect(bj.record?.city).toBe('北京');
    expect(bj.record?.rainy).toBe(false);
    expect(bj.shoeSwapHint).toContain('晴好');

    // 超过 3 小时后标记 stale=true
    const after3h = svc.getCached('杭州', '2026-12-21', baseNow + WEATHER_CACHE_TTL_MS + 1000);
    expect(after3h.stale).toBe(true);

    // 手动覆盖立刻生效且不依赖定位
    const manual = svc.applyManualOverride('杭州', '2026-12-21', 18, false);
    expect(manual.stale).toBe(false);
    expect(manual.record?.manualOverride).toBe(true);
  });
});
