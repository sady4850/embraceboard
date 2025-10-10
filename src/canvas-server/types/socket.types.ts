export type SocketId = string & { __brand: 'SocketId' };

export interface Participant {
  socketId: SocketId;
  username: string;
  isAIBot: boolean;
  joinedAt: Date;
  lastActive: Date;
  userState: 'ACTIVE' | 'IDLE' | 'AWAY';
}

export interface Room {
  id: string;
  roomKey: string;
  participants: Map<SocketId, Participant>;
  createdAt: Date;
  lastActivity: Date;
}

export enum WS_SUBTYPES {
  INVALID_RESPONSE = 'INVALID_RESPONSE',
  INIT = 'SCENE_INIT',
  UPDATE = 'SCENE_UPDATE',
  MOUSE_LOCATION = 'MOUSE_LOCATION',
  IDLE_STATUS = 'IDLE_STATUS',
  USER_VISIBLE_SCENE_BOUNDS = 'USER_VISIBLE_SCENE_BOUNDS',
}

export const WS_EVENTS = {
  SERVER_VOLATILE: 'server-volatile-broadcast',
  SERVER: 'server-broadcast',
  USER_FOLLOW_CHANGE: 'user-follow',
  USER_FOLLOW_ROOM_CHANGE: 'user-follow-room-change',
} as const;

// Broadcast payload types (encrypted)
export interface BroadcastPayload {
  type: WS_SUBTYPES;
  payload: any;
}

// Note: JoinRoomData and UserFollowData interfaces removed
// Server handles room creation and participant management internally
// Frontend only sends roomId, server generates usernames and manages room state
