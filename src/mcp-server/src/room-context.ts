import { AsyncLocalStorage } from 'node:async_hooks';

type RoomContext = {
  roomId?: string;
};

export const roomContext = new AsyncLocalStorage<RoomContext>();

export function getCurrentRoomId(): string | undefined {
  return roomContext.getStore()?.roomId;
}
