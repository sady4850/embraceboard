import { randomBytes } from 'crypto';

export function isValidRoomId(roomId: string): boolean {
  // Room ID should be 10-20 characters, base64-like
  return /^[A-Za-z0-9_-]{10,20}$/.test(roomId);
}

export function generateRoomKey(): string {
  // Generate a secure random room key (32 characters, hex uppercase)
  return randomBytes(16).toString('hex').toUpperCase();
}

export function isWithinMessageLimit(payload: ArrayBuffer): boolean {
  const limit = Number(process.env.MESSAGE_SIZE_LIMIT || 5_242_880);
  return payload.byteLength <= limit;
}
