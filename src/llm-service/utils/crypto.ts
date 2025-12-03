import crypto from 'crypto';

/**
 * Encryption utilities for decrypting canvas collaboration messages
 *
 * Matches Excalidraw's encryption format:
 * - Algorithm: AES-128-GCM
 * - Key: 22-character base64url JWK string (128 bits = 16 bytes)
 * - IV: 12-byte initialization vector sent with each message
 * - Auth tag: Last 16 bytes of encrypted data (built into GCM mode)
 *
 * Frontend reference:
 * - packages/excalidraw/data/encryption.ts (AES-128-GCM)
 * - packages/common/src/constants.ts:340 (ENCRYPTION_KEY_BITS = 128)
 */

/**
 * Convert base64url roomKey (JWK format) to Buffer for crypto operations
 *
 * Frontend generates keys as JWK with "k" property:
 * - 22 characters in base64url format
 * - Represents 128 bits (16 bytes) for AES-128-GCM
 *
 * @param roomKey - 22-character base64url string from URL fragment
 * @returns 16-byte Buffer for AES-128 key
 */
export function roomKeyToBuffer(roomKey: string): Buffer {
  try {
    // Convert base64url to base64
    // base64url uses '-' and '_' instead of '+' and '/' and no padding
    const base64 = roomKey.replace(/-/g, '+').replace(/_/g, '/');

    // Decode to buffer
    const keyBuffer = Buffer.from(base64, 'base64');

    // Validate key length (must be 16 bytes for AES-128)
    if (keyBuffer.length !== 16) {
      throw new Error(
        `Invalid key length: expected 16 bytes for AES-128, got ${keyBuffer.length} bytes. ` +
        `Room key should be 22 characters in base64url format.`
      );
    }

    return keyBuffer;
  } catch (error: any) {
    throw new Error(`Invalid roomKey format: ${error.message}`);
  }
}

/**
 * Decrypt message using AES-128-GCM
 *
 * @param encryptedData - Encrypted payload (includes auth tag as last 16 bytes)
 * @param roomKey - Room encryption key (22-char base64url JWK string from URL fragment)
 * @param iv - 12-byte initialization vector for this message
 * @returns Decrypted message as Buffer
 */
export function decryptMessage(
  encryptedData: Buffer,
  roomKey: string,
  iv: Uint8Array
): Buffer {
  try {
    // Convert roomKey from base64url JWK format to 16-byte buffer
    const key = roomKeyToBuffer(roomKey);

    // Create decipher for AES-128-GCM
    const decipher = crypto.createDecipheriv('aes-128-gcm', key, Buffer.from(iv));

    // Extract auth tag (last 16 bytes of encrypted data)
    // GCM mode includes authentication tag at the end
    const authTag = encryptedData.slice(-16);
    const ciphertext = encryptedData.slice(0, -16);

    // Set auth tag for verification
    decipher.setAuthTag(authTag);

    // Decrypt and verify
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]);

    return decrypted;
  } catch (error: any) {
    throw new Error(`Decryption failed: ${error.message}`);
  }
}

/**
 * Parse decrypted message payload
 *
 * Expected format: { type: string, payload: any }
 * Message types: SCENE_INIT, SCENE_UPDATE, USER_VISIBLE_SCENE_BOUNDS, etc.
 */
export function parseDecryptedPayload(decryptedBuffer: Buffer): {
  type: string;
  payload: any;
} {
  try {
    const jsonString = decryptedBuffer.toString('utf8');
    const parsed = JSON.parse(jsonString);

    if (!parsed.type) {
      throw new Error('Message missing type field');
    }

    return parsed;
  } catch (error: any) {
    throw new Error(`Failed to parse decrypted payload: ${error.message}`);
  }
}

/**
 * Decrypt and parse in one step (convenience method)
 */
export function decryptAndParse(
  encryptedData: Buffer,
  roomKey: string,
  iv: Uint8Array
): { type: string; payload: any } {
  const decrypted = decryptMessage(encryptedData, roomKey, iv);
  return parseDecryptedPayload(decrypted);
}

/**
 * Encrypt message using AES-128-GCM
 * 
 * @param data - Data to encrypt (Buffer or string)
 * @param roomKey - Room encryption key (22-char base64url JWK string)
 * @param iv - 12-byte initialization vector (generate new one for each message)
 * @returns Encrypted buffer with auth tag appended (last 16 bytes)
 */
export function encryptMessage(
  data: Buffer | string,
  roomKey: string,
  iv: Uint8Array
): Buffer {
  try {
    // Convert roomKey from base64url JWK format to 16-byte buffer
    const key = roomKeyToBuffer(roomKey);

    // Convert data to Buffer if string
    const dataBuffer = typeof data === 'string' 
      ? Buffer.from(data, 'utf8') 
      : data;

    // Create cipher for AES-128-GCM
    const cipher = crypto.createCipheriv('aes-128-gcm', key, Buffer.from(iv));

    // Encrypt
    const encrypted = Buffer.concat([
      cipher.update(dataBuffer),
      cipher.final()
    ]);

    // Get auth tag (GCM mode includes authentication tag)
    const authTag = cipher.getAuthTag();

    // Append auth tag to encrypted data (last 16 bytes)
    return Buffer.concat([encrypted, authTag]);
  } catch (error: any) {
    throw new Error(`Encryption failed: ${error.message}`);
  }
}

/**
 * Generate random IV for encryption
 */
export function generateIV(): Uint8Array {
  return crypto.randomBytes(12);
}
