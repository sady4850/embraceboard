import { Room, Participant, SocketId } from './types/socket.types';
import { logger } from './utils/logger';

export class RoomManager {
  private rooms: Map<string, Room> = new Map();
  private followers: Map<SocketId, Set<SocketId>> = new Map();

  createRoom(roomId: string, roomKey: string): Room {
    // Check if room exists
    let room = this.rooms.get(roomId);
    if (room) {
      return room;
    }

    // Create in memory only (server manages room keys internally)
    room = {
      id: roomId,
      roomKey,
      participants: new Map(),
      createdAt: new Date(),
      lastActivity: new Date(),
    };

    this.rooms.set(roomId, room);
    return room;
  }

  getRoom(roomId: string): Room | null {
    return this.rooms.get(roomId) || null;
  }

  addParticipant(
    roomId: string,
    socketId: SocketId,
    username: string,
    isAIBot: boolean = false
  ): void {
    const room = this.getRoom(roomId);
    if (!room) {
      throw new Error('Room not found');
    }

    const participant: Participant = {
      socketId,
      username,
      isAIBot,
      joinedAt: new Date(),
      lastActive: new Date(),
      userState: 'ACTIVE',
    };

    room.participants.set(socketId, participant);
    room.lastActivity = new Date();
  }

  removeParticipant(socketId: SocketId): string | null {
    // Find room by socket ID
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.participants.has(socketId)) {
        room.participants.delete(socketId);

        // Cleanup followers
        this.followers.delete(socketId);
        for (const [, followerSet] of this.followers.entries()) {
          followerSet.delete(socketId);
        }

        // If room is empty, clean up
        if (room.participants.size === 0) {
          this.rooms.delete(roomId);
        }

        return roomId;
      }
    }

    return null;
  }

  getParticipantIds(roomId: string): SocketId[] {
    const room = this.rooms.get(roomId);
    if (room) {
      return Array.from(room.participants.keys());
    }

    return [];
  }

  updateRoomActivity(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room) {
      room.lastActivity = new Date();
    }
  }

  // Follower management
  addFollower(followedSocketId: SocketId, followerSocketId: SocketId): void {
    if (!this.followers.has(followedSocketId)) {
      this.followers.set(followedSocketId, new Set());
    }
    this.followers.get(followedSocketId)!.add(followerSocketId);
  }

  removeFollower(followedSocketId: SocketId, followerSocketId: SocketId): void {
    this.followers.get(followedSocketId)?.delete(followerSocketId);
  }

  getFollowers(socketId: SocketId): SocketId[] {
    return Array.from(this.followers.get(socketId) || []);
  }

  // Simple cleanup for old rooms (in-memory only)
  cleanupOldRooms(): void {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago

    for (const [roomId, room] of this.rooms.entries()) {
      if (room.lastActivity < cutoff) {
        this.rooms.delete(roomId);
      }
    }

    logger.debug('Cleaned up old rooms');
  }
}

export const roomManager = new RoomManager();
