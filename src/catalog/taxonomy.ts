import type { AudienceTag, ElementKind, ItemStatus, OccasionId, RegionTag, SeasonTag, SlotType, StyleTag } from '@/types/domain';

/** 地域风格标签（东南亚为主，兼顾东亚与欧美全球） */
export const REGION_TAGS: readonly RegionTag[] = ['东南亚', '东亚', '欧美全球'] as const;

export const REGION_ALIASES: Record<RegionTag, string[]> = {
  东南亚: ['东南亚', '新加坡', '泰国', '曼谷', '越南', '奥黛', '马来', '印尼', '巴迪克', '娘惹', '卡巴雅', '菲律宾', '巴隆', '热带'],
  东亚: ['东亚', '中国', '新中式', '汉服', '旗袍', '日本', '日系', '韩国', '韩风'],
  欧美全球: ['欧美', '全球', '英伦', '意式', '法式', '美式', '纽约', '巴黎', '米兰', '伦敦', '北欧'],
};

/** 全人群 / 家人标签 */
export const AUDIENCE_TAGS: readonly AudienceTag[] = [
  '男士',
  '女士',
  '儿童',
  '长辈',
  '亲子家庭',
] as const;

export const AUDIENCE_ALIASES: Record<AudienceTag, string[]> = {
  男士: ['男士', '男性', '男装', '先生', '爸爸'],
  女士: ['女士', '女性', '女装', '女生', '妈妈'],
  儿童: ['儿童', '孩子', '小孩', '童装', '男孩', '女孩', '宝宝'],
  长辈: ['长辈', '银发', '熟龄', '父母', '老人'],
  亲子家庭: ['亲子', '家庭', '家人', '一家', '全家'],
};

/** 首批十二种核心风格（说明书 §2.7） */
export const STYLE_TAGS: readonly StyleTag[] = [
  '经典商务',
  '商务休闲',
  '意式优雅',
  '英伦绅士',
  '日系简约',
  '美式复古',
  '法式松弛',
  '极简主义',
  '新中式',
  '东方美学',
  '城市户外',
  '运动休闲',
] as const;

export interface OccasionMeta {
  id: OccasionId;
  label: string;
  defaultFormality: 1 | 2 | 3 | 4 | 5;
  typicalActivity: string;
  aliases: string[];
}

/** 十类标准场合与别名映射（说明书 §2.7） */
export const OCCASIONS: readonly OccasionMeta[] = [
  {
    id: 'daily_commute',
    label: '日常通勤',
    defaultFormality: 3,
    typicalActivity: '地铁步行与办公室久坐',
    aliases: ['通勤', '上班', '日常'],
  },
  {
    id: 'business_meeting',
    label: '商务会面',
    defaultFormality: 4,
    typicalActivity: '拜访客户、方案交流',
    aliases: ['见客户', '客户交流', '洽谈', '会面'],
  },
  {
    id: 'formal_conference',
    label: '正式会议',
    defaultFormality: 5,
    typicalActivity: '汇报演讲、高层评审',
    aliases: ['大会', '论坛', '正式', '汇报'],
  },
  {
    id: 'business_banquet',
    label: '商务宴请',
    defaultFormality: 4,
    typicalActivity: '正式晚宴、重要接待',
    aliases: ['宴请', '聚餐', '晚宴'],
  },
  {
    id: 'friends_gathering',
    label: '朋友聚会',
    defaultFormality: 2,
    typicalActivity: '下班小聚、咖啡餐馆',
    aliases: ['聚餐', '下班聚餐', '聚会', '约饭'],
  },
  {
    id: 'family_casual',
    label: '家庭休闲',
    defaultFormality: 1,
    typicalActivity: '居家采买、陪伴散步',
    aliases: ['居家', '在家', '家庭'],
  },
  {
    id: 'weekend_outing',
    label: '周末出游',
    defaultFormality: 2,
    typicalActivity: '看展、逛书店、城市漫步',
    aliases: ['看展', '周末看展', '逛街', '出游'],
  },
  {
    id: 'business_travel',
    label: '旅行出差',
    defaultFormality: 3,
    typicalActivity: '高铁航空与多日日程',
    aliases: ['差旅', '出差', '旅行', '杭州差旅'],
  },
  {
    id: 'outdoor_sport',
    label: '运动户外',
    defaultFormality: 1,
    typicalActivity: '徒步、轻越野、健身',
    aliases: ['户外', '运动', '露营', '徒步'],
  },
  {
    id: 'wedding_ceremony',
    label: '婚礼庆典',
    defaultFormality: 5,
    typicalActivity: '婚礼观礼、重要纪念仪式',
    aliases: ['婚礼', '庆典', '礼宴'],
  },
] as const;

export const OCCASION_MAP: Record<OccasionId, OccasionMeta> = Object.fromEntries(
  OCCASIONS.map((o) => [o.id, o]),
) as Record<OccasionId, OccasionMeta>;

export const SEASONS: readonly SeasonTag[] = ['春', '夏', '秋', '冬', '四季'] as const;

export const SLOT_LABELS: Record<SlotType, string> = {
  outer: '外套',
  top: '内搭 / 上装',
  bottom: '下装',
  onepiece: '连体衣',
  shoes: '鞋履',
  accessory: '配件',
};

export const SLOT_SHORT_LABELS: Record<SlotType, string> = {
  outer: '外套',
  top: '上装',
  bottom: '下装',
  onepiece: '连体',
  shoes: '鞋履',
  accessory: '配件',
};

export const STATUS_LABELS: Record<ItemStatus, string> = {
  available: '可穿',
  laundry: '待洗',
  repair: '送修',
  archived: '已归档',
};

export const ELEMENT_KIND_LABELS: Record<ElementKind, string> = {
  color: '配色',
  silhouette: '轮廓与比例',
  material: '材质反差',
  detail: '细节呼应',
};

export const COLOR_PRESETS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: '藏青', hex: '#22334A' },
  { name: '浅蓝', hex: '#B8CFE3' },
  { name: '米白', hex: '#EFECE3' },
  { name: '纯白', hex: '#FAF9F5' },
  { name: '炭灰', hex: '#43464B' },
  { name: '浅灰', hex: '#A9ADB2' },
  { name: '卡其', hex: '#B9A382' },
  { name: '深棕', hex: '#4E3728' },
  { name: '焦糖棕', hex: '#8A5A3B' },
  { name: '墨黑', hex: '#232426' },
  { name: '深蓝牛仔', hex: '#2D4363' },
  { name: '橄榄绿', hex: '#55614B' },
  { name: '酒红', hex: '#6F2D36' },
  { name: '燕麦', hex: '#D8CEBC' },
];

/** 将自然语言别名解析为标准场合 ID 列表 */
export function resolveOccasionAliases(query: string): OccasionId[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matched = new Set<OccasionId>();
  for (const occ of OCCASIONS) {
    if (occ.label.toLowerCase().includes(q)) {
      matched.add(occ.id);
    }
    for (const alias of occ.aliases) {
      if (alias.toLowerCase().includes(q) || q.includes(alias.toLowerCase())) {
        matched.add(occ.id);
      }
    }
  }
  return Array.from(matched);
}

/** 严格校验外部链接安全性，仅允许 http/https，禁止 javascript:/data: 等危险协议 */
export function isSafeExternalUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 返回安全的 href；若不安全则返回 undefined */
export function sanitizeExternalUrl(raw?: string | null): string | undefined {
  if (!isSafeExternalUrl(raw)) return undefined;
  return raw!.trim();
}
