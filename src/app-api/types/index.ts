import { Request } from 'express';

// Extend Express Request to include auth info
export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    sessionId: string;
  };
}

// Session response types
export interface SessionResponse {
  userId: string;
  email: string;
  displayName: string | null;
  subscription: SubscriptionInfo;
}

export interface SubscriptionInfo {
  tier: 'pro' | null;
  status: 'active' | 'canceled' | 'past_due' | 'trialing' | 'expired' | null;
  billingInterval: 'month' | 'year' | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  features: SubscriptionFeatures;
  quota: QuotaInfo;
}

export interface SubscriptionFeatures {
  hasExport: boolean;
  hasHistory: boolean;
  canUseGPT4: boolean;
}

export interface QuotaInfo {
  tokens: {
    used: number;
    limit: number;
    remaining: number;
    percentUsed: number;
    conversationsRemaining: number;
  };
  aiMessages: {
    used: number;
    limit: number;
    remaining: number;
    percentUsed: number;
  };
}

// Checkout request/response types
export interface CheckoutRequest {
  billingInterval: 'month';
  customerEmail?: string;
}

export interface CheckoutResponse {
  priceId: string;
  billingInterval: 'month';
  environment: 'sandbox' | 'production';
  customerEmail: string;
  customData: {
    userId: string;
    clerkUserId: string;
  };
  successUrl: string;
  cancelUrl: string;
  pricePerPeriodCents: number;
  pricePerPeriod: string;
  currency: string;
}

// Usage tracking types
export interface UsageCheckRequest {
  userId: string;
  eventType: 'ai_message' | 'ai_token';
}

export interface UsageCheckResponse {
  allowed: boolean;
  quota: {
    tokensUsed: number;
    tokensLimit: number;
    tokensRemaining: number;
    conversationsRemaining: number;
    period: string;
  };
}

export interface UsageTrackRequest {
  userId: string;
  eventType: 'ai_message' | 'ai_token';
  quantity: number;
  metadata?: {
    sessionId?: string;
    model?: string;
    roomId?: string;
    promptTokens?: number;
    completionTokens?: number;
  };
  costCents?: number;
}

export interface UsageTrackResponse {
  success: boolean;
  quotaRemaining: number;
}

// Error response type
export interface ErrorResponse {
  error: string;
  message: string;
  code?: string;
}
