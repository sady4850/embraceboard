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
}

// Error response type
export interface ErrorResponse {
  error: string;
  message: string;
  code?: string;
}
