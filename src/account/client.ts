/** V20 账号与私有同步客户端（默认关闭，未配置或离线时完全不阻断本机使用） */

export interface AccountSession {
  userId: string;
  username: string;
  token: string;
  csrfToken: string;
  serverUrl: string;
  syncEnabled: boolean;
  lastSyncedAt?: string;
}

export class PrivateSyncClient {
  private session: AccountSession | null = null;

  getSession(): AccountSession | null {
    return this.session;
  }

  setSession(session: AccountSession | null): void {
    this.session = session;
  }

  private headers(): Record<string, string> {
    if (!this.session) return { 'Content-Type': 'application/json' };
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.session.token}`,
      'X-CSRF-Token': this.session.csrfToken,
    };
  }

  async registerWithInvite(
    serverUrl: string,
    inviteCode: string,
    username: string,
    password: string,
  ): Promise<AccountSession> {
    const resp = await fetch(`${serverUrl.replace(/\/$/, '')}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite_code: inviteCode, username, password }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ detail: '注册失败' }));
      throw new Error(err.detail || `注册失败 (${resp.status})`);
    }
    const data = await resp.json();
    const s: AccountSession = {
      userId: data.user_id,
      username: data.username,
      token: data.token,
      csrfToken: data.csrf_token,
      serverUrl: serverUrl.replace(/\/$/, ''),
      syncEnabled: false, // 默认关闭同步，确认迁移后再开启
    };
    this.session = s;
    return s;
  }

  async login(serverUrl: string, username: string, password: string): Promise<AccountSession> {
    const resp = await fetch(`${serverUrl.replace(/\/$/, '')}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ detail: '登录失败' }));
      throw new Error(err.detail || `登录失败 (${resp.status})`);
    }
    const data = await resp.json();
    const s: AccountSession = {
      userId: data.user_id,
      username: data.username,
      token: data.token,
      csrfToken: data.csrf_token,
      serverUrl: serverUrl.replace(/\/$/, ''),
      syncEnabled: false,
    };
    this.session = s;
    return s;
  }

  async logout(): Promise<void> {
    if (!this.session) return;
    try {
      await fetch(`${this.session.serverUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: this.headers(),
      });
    } finally {
      this.session = null;
    }
  }

  async deleteAccount(): Promise<void> {
    if (!this.session) return;
    const resp = await fetch(`${this.session.serverUrl}/api/v1/me`, {
      method: 'DELETE',
      headers: this.headers(),
    });
    if (!resp.ok) {
      throw new Error(`注销失败 (${resp.status})`);
    }
    this.session = null;
  }
}

export const privateSyncClient = new PrivateSyncClient();
