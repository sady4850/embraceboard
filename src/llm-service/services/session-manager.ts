export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  timestamp: string;
  name?: string; // tool name if role === 'tool'
  metadata?: Record<string, any>;
}

import type { PlannerResponse } from '../types/planner';

export interface StreamContext {
  streamId: string;
  userId: string;
  planId?: string;
  plan?: PlannerResponse;
  message: string;
  executorModel?: string;
  canvasContext: any;
  snapshots: any;
  sessionId?: string;
  viewerUserId?: string;
  roomId?: string;
  createdAt: string;
  expiresAt: string;
}

class SessionManager {
  private sessions = new Map<string, Map<string, Message[]>>();
  private streamContexts = new Map<string, StreamContext>();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => this.cleanupExpiredStreams(), 60_000).unref();
  }

  getMessages(userId: string, sessionId: string): Message[] {
    return this.sessions.get(userId)?.get(sessionId) || [];
  }

  addMessage(userId: string, sessionId: string, message: Message): void {
    if (!this.sessions.has(userId)) this.sessions.set(userId, new Map());
    const userSessions = this.sessions.get(userId)!;
    if (!userSessions.has(sessionId)) userSessions.set(sessionId, []);

    const messages = userSessions.get(sessionId)!;
    messages.push(message);

    const MAX_MESSAGES_PER_SESSION = parseInt(process.env.MAX_MESSAGES_PER_SESSION || '100', 10);
    while (messages.length > MAX_MESSAGES_PER_SESSION) messages.shift();
  }

  clearSession(userId: string, sessionId: string): void {
    this.sessions.get(userId)?.delete(sessionId);
  }

  createStreamContext(context: Omit<StreamContext, 'expiresAt'>): void {
    const ttlMin = parseInt(process.env.STREAM_TTL_MINUTES || '5', 10);
    const expiresAt = new Date(Date.now() + ttlMin * 60_000).toISOString();
    this.streamContexts.set(context.streamId, { ...context, expiresAt });
  }

  getStreamContext(streamId: string): StreamContext | undefined {
    const context = this.streamContexts.get(streamId);
    if (context && new Date(context.expiresAt) < new Date()) {
      this.streamContexts.delete(streamId);
      return undefined;
    }
    return context;
  }

  deleteStreamContext(streamId: string): void {
    this.streamContexts.delete(streamId);
  }

  private cleanupExpiredStreams(): void {
    const now = new Date();
    for (const [streamId, context] of this.streamContexts.entries()) {
      if (new Date(context.expiresAt) < now) this.streamContexts.delete(streamId);
    }
  }

  shutdown(): void { clearInterval(this.cleanupInterval); }
}

export const sessionManager = new SessionManager();
