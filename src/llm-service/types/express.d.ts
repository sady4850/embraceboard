export {}; // ensure this is a module

declare global {
  namespace Express {
    interface Request {
      id: string;
      userId?: string;
      streamId?: string;
      auth?: {
        userId?: string;
        sessionId?: string;
      };
    }
  }
}

