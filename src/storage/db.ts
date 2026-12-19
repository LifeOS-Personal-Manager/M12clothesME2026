import type {
  MediaRecord,
  Outfit,
  PlanEntry,
  ReferenceLook,
  SpaceId,
  StyleElement,
  StyleProject,
  WardrobeItem,
  WearLog,
  WishlistCandidate,
} from '@/types/domain';
import { createDemoWardrobeItems, createSeedElements, createSeedReferences } from '@/catalog/seedData';
import { clonePlain } from './id';

export const DB_NAME = 'yiyousishi_local_db';
export const DB_VERSION = 3;

export type StoreName =
  | 'references'
  | 'elements'
  | 'wardrobe'
  | 'outfits'
  | 'wearLogs'
  | 'plans'
  | 'projects'
  | 'wishlist'
  | 'media'
  | 'meta';

export interface SpaceSnapshot {
  references: ReferenceLook[];
  elements: StyleElement[];
  wardrobe: WardrobeItem[];
  outfits: Outfit[];
  wearLogs: WearLog[];
  plans: PlanEntry[];
  projects: StyleProject[];
  wishlist: WishlistCandidate[];
  media: MediaRecord[];
}

function openDatabase(dbName = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const stores: StoreName[] = ['references', 'elements', 'wardrobe', 'outfits', 'wearLogs', 'plans', 'projects', 'wishlist', 'media', 'meta'];
      for (const name of stores) {
        if (!db.objectStoreNames.contains(name)) {
          const os = db.createObjectStore(name, { keyPath: name === 'meta' ? 'key' : 'id' });
          if (name !== 'meta') {
            os.createIndex('by_space', 'spaceId', { unique: false });
          }
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地 IndexedDB 数据库'));
  });
}

function txPromise<T>(tx: IDBTransaction, valueGetter?: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(valueGetter ? valueGetter() : (undefined as T));
    tx.onerror = () => reject(tx.error ?? new Error('本地存储事务失败'));
    tx.onabort = () => reject(tx.error ?? new Error('本地存储事务已中止'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('本地存储读写失败'));
  });
}

/** 本地 IndexedDB 仓储：严格隔离 personal（私人库）与 demo（示例库） */
export class LocalRepository {
  private dbName: string;

  constructor(dbName = DB_NAME) {
    this.dbName = dbName;
  }

  private async db(): Promise<IDBDatabase> {
    return openDatabase(this.dbName);
  }

  async getAllBySpace<T extends { spaceId: SpaceId }>(store: Exclude<StoreName, 'meta'>, spaceId: SpaceId): Promise<T[]> {
    const db = await this.db();
    const tx = db.transaction(store, 'readonly');
    const idx = tx.objectStore(store).index('by_space');
    const rows = await reqPromise<T[]>(idx.getAll(spaceId));
    db.close();
    return rows;
  }

  async getById<T>(store: Exclude<StoreName, 'meta'>, id: string): Promise<T | undefined> {
    const db = await this.db();
    const tx = db.transaction(store, 'readonly');
    const row = await reqPromise<T | undefined>(tx.objectStore(store).get(id));
    db.close();
    return row;
  }

  async put<T>(store: Exclude<StoreName, 'meta'>, item: T): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(clonePlain(item));
    await txPromise(tx);
    db.close();
  }

  async putMany<T>(store: Exclude<StoreName, 'meta'>, items: T[]): Promise<void> {
    if (items.length === 0) return;
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const item of items) {
      os.put(clonePlain(item));
    }
    await txPromise(tx);
    db.close();
  }

  async delete(store: Exclude<StoreName, 'meta'>, id: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    await txPromise(tx);
    db.close();
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const db = await this.db();
    const tx = db.transaction('meta', 'readonly');
    const row = await reqPromise<{ key: string; value: T } | undefined>(tx.objectStore('meta').get(key));
    db.close();
    return row?.value;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await this.db();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value: clonePlain(value) });
    await txPromise(tx);
    db.close();
  }

  /** 初始化空间基础数据：图鉴与元素始终可用；私人衣橱默认为空，示例库预置 20 件 */
  async ensureInitialized(spaceId: SpaceId): Promise<void> {
    const refs = await this.getAllBySpace<ReferenceLook>('references', spaceId);
    const seedRefs = createSeedReferences(spaceId);
    if (refs.length === 0) {
      await this.putMany('references', seedRefs);
    } else if (refs.some((r) => r.isBuiltin && !r.audience)) {
      // 平滑补齐已有内置图鉴的全人群标签与实拍元数据，不动用户自建收藏
      const seedMap = new Map(seedRefs.map((s) => [s.id, s]));
      const upgraded = refs
        .filter((r) => r.isBuiltin && seedMap.has(r.id))
        .map((r) => {
          const s = seedMap.get(r.id)!;
          return { ...r, audience: s.audience, subtitle: s.subtitle, sourceName: s.sourceName, licenseBasis: s.licenseBasis };
        });
      await this.putMany('references', upgraded);
    }
    const els = await this.getAllBySpace<StyleElement>('elements', spaceId);
    if (els.length === 0) {
      await this.putMany('elements', createSeedElements(spaceId));
    }
    if (spaceId === 'demo') {
      const items = await this.getAllBySpace<WardrobeItem>('wardrobe', 'demo');
      if (items.length === 0) {
        await this.putMany('wardrobe', createDemoWardrobeItems('demo'));
      }
    }
  }

  /** 读取整个空间的完整快照 */
  async loadSpace(spaceId: SpaceId): Promise<SpaceSnapshot> {
    await this.ensureInitialized(spaceId);
    const [references, elements, wardrobe, outfits, wearLogs, plans, projects, wishlist, media] = await Promise.all([
      this.getAllBySpace<ReferenceLook>('references', spaceId),
      this.getAllBySpace<StyleElement>('elements', spaceId),
      this.getAllBySpace<WardrobeItem>('wardrobe', spaceId),
      this.getAllBySpace<Outfit>('outfits', spaceId),
      this.getAllBySpace<WearLog>('wearLogs', spaceId),
      this.getAllBySpace<PlanEntry>('plans', spaceId),
      this.getAllBySpace<StyleProject>('projects', spaceId),
      this.getAllBySpace<WishlistCandidate>('wishlist', spaceId),
      this.getAllBySpace<MediaRecord>('media', spaceId),
    ]);
    return { references, elements, wardrobe, outfits, wearLogs, plans, projects, wishlist, media };
  }

  /** 重置示例空间（仅清除并重建 demo 空间，绝不改动 personal 私人库） */
  async resetDemoSpace(): Promise<SpaceSnapshot> {
    await this.clearSpace('demo');
    await this.putMany('references', createSeedReferences('demo'));
    await this.putMany('elements', createSeedElements('demo'));
    await this.putMany('wardrobe', createDemoWardrobeItems('demo'));
    return this.loadSpace('demo');
  }

  /** 清空指定空间内的全部记录与图片 */
  async clearSpace(spaceId: SpaceId): Promise<void> {
    const db = await this.db();
    const stores: Array<Exclude<StoreName, 'meta'>> = ['references', 'elements', 'wardrobe', 'outfits', 'wearLogs', 'plans', 'projects', 'wishlist', 'media'];
    const tx = db.transaction(stores, 'readwrite');
    for (const storeName of stores) {
      const os = tx.objectStore(storeName);
      const idx = os.index('by_space');
      const keys = await reqPromise<IDBValidKey[]>(idx.getAllKeys(spaceId));
      for (const k of keys) {
        os.delete(k);
      }
    }
    await txPromise(tx);
    db.close();
  }

  /** 原子替换指定空间数据（用于备份恢复确认后切换） */
  async replaceSpaceAtomic(spaceId: SpaceId, snapshot: SpaceSnapshot): Promise<void> {
    const db = await this.db();
    const stores: Array<Exclude<StoreName, 'meta'>> = ['references', 'elements', 'wardrobe', 'outfits', 'wearLogs', 'plans', 'projects', 'wishlist', 'media'];
    const tx = db.transaction(stores, 'readwrite');
    for (const storeName of stores) {
      const os = tx.objectStore(storeName);
      const idx = os.index('by_space');
      const existingKeys = await reqPromise<IDBValidKey[]>(idx.getAllKeys(spaceId));
      for (const k of existingKeys) {
        os.delete(k);
      }
      const nextRows = (snapshot[storeName] ?? []) as Array<{ spaceId: SpaceId }>;
      for (const row of nextRows) {
        os.put(clonePlain({ ...row, spaceId }));
      }
    }
    await txPromise(tx);
    db.close();
  }
}

export const localRepo = new LocalRepository();
