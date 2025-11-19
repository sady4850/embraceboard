import { randomUUID } from 'crypto';
import type { PlannerResponse } from '../types/planner';

const DEFAULT_PLAN_TTL_MS = 5 * 60 * 1000; // 5 minutes

type StoredPlan = {
  plan: PlannerResponse;
  expiresAt: number;
};

class PlanStore {
  private readonly plans = new Map<string, StoredPlan>();
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000).unref();
  }

  create(plan: PlannerResponse): { planId: string; plan: PlannerResponse } {
    const planId = randomUUID();
    const ttlMs = parseInt(process.env.PLANNER_TTL_MS || '', 10) || DEFAULT_PLAN_TTL_MS;
    const expiresAt = Date.now() + ttlMs;
    this.plans.set(planId, { plan, expiresAt });
    return { planId, plan };
  }

  get(planId: string): PlannerResponse | undefined {
    const entry = this.plans.get(planId);
    if (!entry) return undefined;
    if (entry.expiresAt < Date.now()) {
      this.plans.delete(planId);
      return undefined;
    }
    return entry.plan;
  }

  delete(planId: string): void {
    this.plans.delete(planId);
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [planId, entry] of this.plans.entries()) {
      if (entry.expiresAt < now) {
        this.plans.delete(planId);
      }
    }
  }

  shutdown(): void {
    clearInterval(this.cleanupInterval);
    this.plans.clear();
  }
}

export const planStore = new PlanStore();


