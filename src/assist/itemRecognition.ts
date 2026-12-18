import type { SlotType } from '@/types/domain';
import { COLOR_PRESETS } from '@/catalog/taxonomy';

export interface RecognitionCandidateField<T> {
  value: T | null;
  confidence: number;
  confirmed: boolean;
}

export interface ItemRecognitionProposal {
  providerName: string;
  destinationDescription: string;
  simulated: boolean;
  slot: RecognitionCandidateField<SlotType>;
  colorName: RecognitionCandidateField<string>;
  colorHex: RecognitionCandidateField<string>;
  texture: RecognitionCandidateField<string>;
  material: RecognitionCandidateField<string>; // 未知材质保持 null，绝不编造
  lowConfidenceWarning?: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/** 从本地 RGB 像素数组提取主色并匹配最近标准中文色名（零网络请求） */
export function extractDominantColorFromRgbPixels(
  rgbPixels: ReadonlyArray<[number, number, number]>,
): { colorName: string; colorHex: string; avgHex: string } {
  if (rgbPixels.length === 0) {
    return { colorName: '藏青', colorHex: '#22334A', avgHex: '#22334A' };
  }
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const [r, g, b] of rgbPixels) {
    rSum += r;
    gSum += g;
    bSum += b;
  }
  const rAvg = Math.round(rSum / rgbPixels.length);
  const gAvg = Math.round(gSum / rgbPixels.length);
  const bAvg = Math.round(bSum / rgbPixels.length);
  const avgHex = `#${[rAvg, gAvg, bAvg].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

  let best = COLOR_PRESETS[0];
  let bestDist = Infinity;
  for (const preset of COLOR_PRESETS) {
    const [pr, pg, pb] = hexToRgb(preset.hex);
    const dist = (rAvg - pr) ** 2 + (gAvg - pg) ** 2 + (bAvg - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = preset;
    }
  }
  return { colorName: best.name, colorHex: best.hex, avgHex };
}

export interface RecognitionProvider {
  name: string;
  destination: string;
  requiresUpload: boolean;
  analyze(input: {
    rgbPixels?: ReadonlyArray<[number, number, number]>;
    filenameHint?: string;
  }): Promise<ItemRecognitionProposal>;
}

/** 默认本机取色提供方：完全在本机运行，绝不外发图片 */
export const localColorRecognitionProvider: RecognitionProvider = {
  name: '本机主色取样（离线）',
  destination: '仅在当前浏览器本机处理，不外发任何图片',
  requiresUpload: false,
  async analyze(input) {
    const color = extractDominantColorFromRgbPixels(input.rgbPixels ?? []);
    const hint = (input.filenameHint ?? '').toLowerCase();
    let slot: SlotType | null = null;
    let slotConf = 0.35;
    if (hint.includes('shirt') || hint.includes('衬衫') || hint.includes('knit')) {
      slot = 'top';
      slotConf = 0.72;
    } else if (hint.includes('coat') || hint.includes('blazer') || hint.includes('外套')) {
      slot = 'outer';
      slotConf = 0.72;
    } else if (hint.includes('pant') || hint.includes('jean') || hint.includes('裤')) {
      slot = 'bottom';
      slotConf = 0.72;
    } else if (hint.includes('shoe') || hint.includes('鞋')) {
      slot = 'shoes';
      slotConf = 0.72;
    }

    return {
      providerName: this.name,
      destinationDescription: this.destination,
      simulated: false,
      slot: { value: slot, confidence: slotConf, confirmed: false },
      colorName: { value: color.colorName, confidence: 0.88, confirmed: false },
      colorHex: { value: color.colorHex, confidence: 0.88, confirmed: false },
      texture: { value: null, confidence: 0.0, confirmed: false },
      material: { value: null, confidence: 0.0, confirmed: false },
      lowConfidenceWarning:
        slotConf < 0.6 ? '品类置信度偏低，请手工选择或确认；未知材质已留空。' : undefined,
    };
  },
};

/**
 * 执行识别前严格校验：若提供方需要外发图片而用户拒绝，绝不调用提供方（保证零图片网络请求）。
 */
export async function runRecognitionWithConsent(
  provider: RecognitionProvider,
  consentToUpload: boolean,
  input: { rgbPixels?: ReadonlyArray<[number, number, number]>; filenameHint?: string },
  options?: { timeoutMs?: number },
): Promise<ItemRecognitionProposal> {
  if (provider.requiresUpload && !consentToUpload) {
    throw new Error('已拒绝外发图片，未产生任何图片上传请求，请继续手工填写');
  }
  const timeoutMs = options?.timeoutMs ?? 6000;
  return Promise.race([
    provider.analyze(input),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('识别超时，已保留手工表单供继续填写')), timeoutMs),
    ),
  ]);
}
