export type BotRecord = {
  botId: string;
  roomId: string;
  roomKey: string; // stored server-side only
  username: string;
  userId: string; // inviter/requester
  status: 'registered' | 'connecting' | 'connected' | 'error';
  createdAt: string;
  expiresAt?: string;
};

class BotRegistry {
  private byRoom = new Map<string, BotRecord>();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    const intervalMs = 60_000; // 1 min
    this.cleanupInterval = setInterval(() => this.cleanupExpired(), intervalMs).unref();
  }

  get(roomId: string): BotRecord | undefined {
    const rec = this.byRoom.get(roomId);
    if (!rec) return undefined;
    if (rec.expiresAt && new Date(rec.expiresAt) < new Date()) {
      this.byRoom.delete(roomId);
      return undefined;
    }
    return rec;
  }

  register(params: { roomId: string; roomKey: string; username: string; userId: string }): BotRecord {
    if (this.byRoom.has(params.roomId)) {
      this.byRoom.delete(params.roomId);
    }
    const botId = `bot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ttlMin = parseInt(process.env.BOT_REGISTRY_TTL_MINUTES || '60', 10);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + ttlMin * 60_000).toISOString();

    const record: BotRecord = {
      botId,
      roomId: params.roomId,
      roomKey: params.roomKey,
      username: params.username,
      userId: params.userId,
      status: 'registered',
      createdAt,
      expiresAt
    };
    this.byRoom.set(params.roomId, record);
    return record;
  }

  remove(roomId: string): boolean {
    return this.byRoom.delete(roomId);
  }

  private cleanupExpired(): void {
    const now = new Date();
    for (const [roomId, rec] of this.byRoom.entries()) {
      if (rec.expiresAt && new Date(rec.expiresAt) < now) {
        this.byRoom.delete(roomId);
      }
    }
  }

  shutdown(): void { clearInterval(this.cleanupInterval); }
}

export const botRegistry = new BotRegistry();
