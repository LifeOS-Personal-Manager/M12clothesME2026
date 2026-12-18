import type { SlotType } from '@/types/domain';

export interface LookIllustrationSpec {
  bg: string;
  outer?: string;
  outerStyle?: 'blazer' | 'trench' | 'short-jacket' | 'cardigan' | 'parka' | 'mandarin' | 'none';
  top: string;
  bottom: string;
  bottomStyle?: 'straight' | 'trouser' | 'wide' | 'jogger';
  shoes: string;
  accent: string;
  swatches: Array<{ hex: string; name: string }>;
}

/**
 * 为 12 套首发图鉴生成 3:4 全身比例原创搭配插画（保留头肩到鞋履完整构图）
 * 返回 data:image/svg+xml UTF-8 URL，断网仍完全可读。
 */
export function buildLookIllustrationSvg(spec: LookIllustrationSpec): string {
  const outer = spec.outer ?? 'none';
  const outerStyle = spec.outerStyle ?? 'blazer';
  const bottomStyle = spec.bottomStyle ?? 'straight';

  let outerPath = '';
  if (outer !== 'none' && outerStyle === 'blazer') {
    outerPath = `
      <path d="M98 112 L124 98 L138 148 L112 222 L86 218 L90 142 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M202 112 L176 98 L162 148 L188 222 L214 218 L210 142 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M124 98 L138 148 L128 152 L117 112 Z" fill="${outer}" filter="brightness(1.12)"/>
      <path d="M176 98 L162 148 L172 152 L183 112 Z" fill="${outer}" filter="brightness(1.12)"/>
    `;
  } else if (outer !== 'none' && outerStyle === 'trench') {
    outerPath = `
      <path d="M95 110 L126 96 L138 156 L112 292 L82 288 L88 150 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M205 110 L174 96 L162 156 L188 292 L218 288 L212 150 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <rect x="108" y="182" width="84" height="8" rx="3" fill="${spec.accent}" opacity="0.88"/>
    `;
  } else if (outer !== 'none' && outerStyle === 'short-jacket') {
    outerPath = `
      <path d="M96 112 L126 99 L136 142 L118 198 L90 196 L90 140 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M204 112 L174 99 L164 142 L182 198 L210 196 L210 140 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
    `;
  } else if (outer !== 'none' && outerStyle === 'mandarin') {
    outerPath = `
      <path d="M100 110 L132 96 L168 96 L200 110 L208 214 L178 218 L176 190 L124 190 L122 218 L92 214 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.24" stroke-width="1.2"/>
      <path d="M136 96 L164 96 L164 106 L136 106 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.3" stroke-width="1"/>
      <line x1="150" y1="108" x2="150" y2="188" stroke="#F8F6F0" stroke-opacity="0.45" stroke-width="1.4"/>
      <circle cx="150" cy="126" r="2.2" fill="${spec.accent}"/>
      <circle cx="150" cy="144" r="2.2" fill="${spec.accent}"/>
      <circle cx="150" cy="162" r="2.2" fill="${spec.accent}"/>
    `;
  } else if (outer !== 'none' && (outerStyle === 'parka' || outerStyle === 'cardigan')) {
    outerPath = `
      <path d="M94 110 L128 96 L138 152 L116 234 L86 230 L88 144 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="M206 110 L172 96 L162 152 L184 234 L214 230 L212 144 Z" fill="${outer}" stroke="#242522" stroke-opacity="0.22" stroke-width="1.2"/>
    `;
  }

  let legsPath = '';
  if (bottomStyle === 'wide') {
    legsPath = `
      <path d="M114 204 L186 204 L196 346 L158 346 L150 248 L142 346 L104 346 Z" fill="${spec.bottom}" stroke="#242522" stroke-opacity="0.2" stroke-width="1.2"/>
    `;
  } else if (bottomStyle === 'jogger') {
    legsPath = `
      <path d="M116 204 L184 204 L180 340 L158 340 L150 250 L142 340 L120 340 Z" fill="${spec.bottom}" stroke="#242522" stroke-opacity="0.2" stroke-width="1.2"/>
    `;
  } else {
    legsPath = `
      <path d="M115 204 L185 204 L186 346 L157 346 L150 246 L143 346 L114 346 Z" fill="${spec.bottom}" stroke="#242522" stroke-opacity="0.2" stroke-width="1.2"/>
    `;
  }

  const swatchesMarkup = spec.swatches
    .slice(0, 4)
    .map(
      (s, i) => `
      <g transform="translate(${18 + i * 22}, 368)">
        <rect width="16" height="16" rx="3" fill="${s.hex}" stroke="#242522" stroke-opacity="0.18"/>
      </g>`,
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="300" height="400">
    <defs>
      <pattern id="linen" width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M0 4 H8 M4 0 V8" stroke="#242522" stroke-opacity="0.035" stroke-width="0.7"/>
      </pattern>
    </defs>
    <rect width="300" height="400" fill="${spec.bg}"/>
    <rect width="300" height="400" fill="url(#linen)"/>
    <ellipse cx="150" cy="364" rx="54" ry="8" fill="#242522" fill-opacity="0.09"/>
    <!-- 比例基准与头颈轮廓 -->
    <circle cx="150" cy="58" r="19" fill="#E6D8C8" stroke="#242522" stroke-opacity="0.18" stroke-width="1.2"/>
    <rect x="143" y="77" width="14" height="16" rx="5" fill="#E6D8C8"/>
    <!-- 内搭上装 -->
    <path d="M114 102 Q150 92 186 102 L182 208 L118 208 Z" fill="${spec.top}" stroke="#242522" stroke-opacity="0.18" stroke-width="1.2"/>
    <!-- 领口提亮线 -->
    <path d="M138 99 L150 116 L162 99" fill="none" stroke="#242522" stroke-opacity="0.22" stroke-width="1.4"/>
    <!-- 下装 -->
    ${legsPath}
    <!-- 腰带/配件细节 -->
    <rect x="116" y="201" width="68" height="6" rx="2" fill="${spec.accent}"/>
    <!-- 外套 -->
    ${outerPath}
    <!-- 鞋履（保留完整脚部构图） -->
    <path d="M114 346 L142 346 L144 360 Q126 364 106 360 Q105 352 114 346 Z" fill="${spec.shoes}" stroke="#242522" stroke-opacity="0.24" stroke-width="1.1"/>
    <path d="M158 346 L186 346 Q195 352 194 360 Q174 364 156 360 Z" fill="${spec.shoes}" stroke="#242522" stroke-opacity="0.24" stroke-width="1.1"/>
    <!-- 色块卡 -->
    ${swatchesMarkup}
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** 为衣橱单品生成 1:1 方形插画（完整呈现轮廓） */
export function buildGarmentIllustrationSvg(slot: SlotType, colorHex: string, label: string): string {
  let shape = '';
  if (slot === 'outer') {
    shape = `
      <path d="M52 56 L82 40 L100 58 L118 40 L148 56 L164 148 L138 152 L132 96 L132 162 L68 162 L68 96 L62 152 L36 148 Z"
        fill="${colorHex}" stroke="#242522" stroke-opacity="0.25" stroke-width="1.5"/>
      <path d="M82 40 L100 84 L118 40" fill="none" stroke="#F8F6F0" stroke-opacity="0.55" stroke-width="2"/>
    `;
  } else if (slot === 'top') {
    shape = `
      <path d="M56 54 L84 42 Q100 52 116 42 L144 54 L158 104 L136 110 L132 88 L132 160 L68 160 L68 88 L64 110 L42 104 Z"
        fill="${colorHex}" stroke="#242522" stroke-opacity="0.25" stroke-width="1.5"/>
    `;
  } else if (slot === 'bottom') {
    shape = `
      <path d="M64 42 L136 42 L144 166 L108 166 L100 94 L92 166 L56 166 Z"
        fill="${colorHex}" stroke="#242522" stroke-opacity="0.25" stroke-width="1.5"/>
      <line x1="64" y1="54" x2="136" y2="54" stroke="#F8F6F0" stroke-opacity="0.45" stroke-width="1.5"/>
    `;
  } else if (slot === 'shoes') {
    shape = `
      <path d="M38 122 Q54 92 78 96 L104 114 Q142 116 162 128 Q166 142 154 146 L42 146 Q34 138 38 122 Z"
        fill="${colorHex}" stroke="#242522" stroke-opacity="0.26" stroke-width="1.6"/>
      <line x1="40" y1="140" x2="158" y2="140" stroke="#F8F6F0" stroke-opacity="0.5" stroke-width="2"/>
    `;
  } else if (slot === 'onepiece') {
    shape = `
      <path d="M70 40 L130 40 L142 166 L58 166 Z" fill="${colorHex}" stroke="#242522" stroke-opacity="0.24" stroke-width="1.5"/>
    `;
  } else {
    shape = `
      <rect x="52" y="64" width="96" height="72" rx="14" fill="${colorHex}" stroke="#242522" stroke-opacity="0.26" stroke-width="1.6"/>
      <path d="M78 64 Q100 38 122 64" fill="none" stroke="${colorHex}" stroke-width="5" stroke-linecap="round"/>
    `;
  }

  const safeLabel = label.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
    <rect width="200" height="200" fill="#F4F1EA"/>
    ${shape}
    <text x="100" y="188" text-anchor="middle" font-size="11" fill="#5A5D58" font-family="sans-serif">${safeLabel.slice(0, 12)}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
