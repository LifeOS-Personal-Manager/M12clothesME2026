import { generateId } from '@/storage/id';

export type TryOnJobStatus = 'idle' | 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';

export interface TryOnEngineConfig {
  enabled: boolean;
  engineConfigured: boolean;
  providerName: string;
  retentionPolicy: string;
  deletionPolicy: string;
}

export interface TryOnJob {
  id: string;
  status: TryOnJobStatus;
  simulated: boolean;
  consentConfirmed: boolean;
  resultUrl?: string;
  disclaimer: string;
  errorMessage?: string;
}

export const DEFAULT_TRYON_CONFIG: TryOnEngineConfig = {
  enabled: false, // 默认关闭
  engineConfigured: false, // 未接入真实外部试衣引擎
  providerName: '未接入真实试衣引擎',
  retentionPolicy: '无外部引擎时不上传任何图片',
  deletionPolicy: '本机临时叠图退出即清除',
};

/**
 * V30-2 虚拟试衣任务控制器：
 * - 默认关闭；无引擎时明确提示仅提供平铺造型板和本机叠图
 * - 拒绝同意时零上传
 * - 取消任务后，即使迟到结果返回也必须丢弃，绝不展示
 */
export class TryOnController {
  private jobs = new Map<string, TryOnJob>();

  startJob(
    config: TryOnEngineConfig,
    consentConfirmed: boolean,
    uploadFn?: () => void,
  ): TryOnJob {
    if (!config.enabled) {
      throw new Error('虚拟试衣开关已关闭，请先阅读说明并手动开启');
    }
    if (!config.engineConfigured) {
      throw new Error('当前未接入真实虚拟试衣引擎，仅提供本机平铺造型板与叠图预览');
    }
    if (!consentConfirmed) {
      throw new Error('未经本人单次确认处理方与删除方式，已取消且未上传任何照片');
    }

    uploadFn?.();
    const job: TryOnJob = {
      id: generateId('tryon'),
      status: 'queued',
      simulated: true,
      consentConfirmed: true,
      disclaimer: '仅为模拟风格参考效果，不承诺真实尺码或合身度',
    };
    this.jobs.set(job.id, job);
    return job;
  }

  cancelJob(jobId: string): TryOnJob | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    job.status = 'cancelled';
    job.resultUrl = undefined;
    return { ...job };
  }

  /** 接收异步引擎结果；若任务已被用户取消，强制丢弃迟到结果 */
  receiveLateResult(jobId: string, resultUrl: string): TryOnJob | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    if (job.status === 'cancelled') {
      // 丢弃迟到结果
      job.resultUrl = undefined;
      return { ...job };
    }
    job.status = 'completed';
    job.resultUrl = resultUrl;
    return { ...job };
  }

  clearResult(jobId: string): void {
    this.jobs.delete(jobId);
  }

  getJob(jobId: string): TryOnJob | undefined {
    const j = this.jobs.get(jobId);
    return j ? { ...j } : undefined;
  }
}
