import { Server, Socket } from 'socket.io';
import { roomManager } from './room-manager';
import { SocketId, WS_EVENTS } from './types/socket.types';
import { isValidRoomId, generateRoomKey, isWithinMessageLimit } from './utils/validation';
import { logger } from './utils/logger';

const MAX_ROOM_SIZE = Number(process.env.MAX_ROOM_SIZE || 50);

export function setupSocketHandlers(io: Server) {
  io.on('connection', (socket: Socket) => {
    logger.info(`Client connected: ${socket.id}`);

    // Tell client to join room
    socket.emit('init-room');

    const abortJoin = (reason: string) => {
      logger.warn(`Client ${socket.id} failed to join room: ${reason}`);
      socket.disconnect(true);
    };

    // Handle room join (frontend sends only roomId)
    socket.on('join-room', (roomId: string) => {
      try {
        // Validate room ID
        if (!isValidRoomId(roomId)) {
          abortJoin('Invalid room ID');
          return;
        }

        // Enforce room size limit before adding the participant
        const existingRoom = roomManager.getRoom(roomId);
        if (existingRoom && roomManager.getParticipantIds(roomId).length >= MAX_ROOM_SIZE) {
          abortJoin('Room is full');
          return;
        }

        // Get or create room (server generates roomKey internally)
        let room = existingRoom;
        if (!room) {
          const roomKey = generateRoomKey(); // Server generates secure room key
          room = roomManager.createRoom(roomId, roomKey);
          logger.info(`Room ${roomId} created by ${socket.id} with server-generated key`);
        }

        // Join Socket.io room
        socket.join(roomId);

        // Add participant (server generates username)
        const username = `User-${socket.id.substring(0, 4)}`;
        roomManager.addParticipant(
          roomId,
          socket.id as SocketId,
          username,
          false // Not an AI bot
        );

        // Get all participants
        const participantIds = roomManager.getParticipantIds(roomId);

        // If first user in room
        if (participantIds.length === 1) {
          socket.emit('first-in-room');
          logger.info(`${socket.id} (${username}) is first in room ${roomId}`);
        } else {
          // Notify others about new user
          socket.to(roomId).emit('new-user', socket.id);
          logger.info(`${socket.id} (${username}) joined room ${roomId}`);
        }

        // Broadcast updated participant list
        io.to(roomId).emit('room-user-change', participantIds);
      } catch (error) {
        logger.error('Error joining room:', error);
        abortJoin('Failed to join room');
      }
    });

    // Handle scene broadcasts (non-volatile)
    socket.on(
      'server-broadcast',
      (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
        try {
          // Verify membership
          if (!socket.rooms.has(roomId)) {
            logger.warn(`${socket.id} tried to broadcast to ${roomId} without membership`);
            return;
          }

          if (!isWithinMessageLimit(encryptedData)) {
            logger.warn(`${socket.id} attempted to send payload over MESSAGE_SIZE_LIMIT`);
            return;
          }

          // Broadcast to all other participants
          socket.to(roomId).emit('client-broadcast', encryptedData, iv);

          // Update room activity (in-memory)
          roomManager.updateRoomActivity(roomId);

          logger.debug(`Broadcast from ${socket.id} to room ${roomId}`);
        } catch (error) {
          logger.error('Error in server-broadcast:', error);
        }
      }
    );

    // Handle volatile broadcasts (cursors, selections)
    socket.on(
      'server-volatile-broadcast',
      (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
        if (!socket.rooms.has(roomId)) {
          return;
        }

        if (!isWithinMessageLimit(encryptedData)) {
          return;
        }

        socket.volatile.to(roomId).emit('client-broadcast', encryptedData, iv);
      }
    );

    // Handle user follow
    socket.on(WS_EVENTS.USER_FOLLOW_CHANGE, ({ action, followedSocketId }) => {
      if (action === 'FOLLOW') {
        roomManager.addFollower(followedSocketId, socket.id as SocketId);
      } else {
        roomManager.removeFollower(followedSocketId, socket.id as SocketId);
      }

      // Notify followed user
      const followers = roomManager.getFollowers(followedSocketId);
      io.to(followedSocketId).emit(WS_EVENTS.USER_FOLLOW_ROOM_CHANGE, followers);

      logger.debug(`${socket.id} ${action} ${followedSocketId}`);
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);

      try {
        const roomId = roomManager.removeParticipant(socket.id as SocketId);

        if (roomId) {
          // Get updated participant list
          const participantIds = roomManager.getParticipantIds(roomId);

          // Broadcast to remaining participants
          io.to(roomId).emit('room-user-change', participantIds);

          logger.info(`${socket.id} left room ${roomId}`);
        }
      } catch (error) {
        logger.error('Error handling disconnect:', error);
      }
    });
  });
}
