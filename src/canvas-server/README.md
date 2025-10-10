# Canvas Server

Collaboration server for EmbraceBoard - Phase 1 (In-Memory Storage).

## Overview

This is the real-time collaboration server that enables multiple users to work together on the same canvas using Socket.io WebSockets.

**Storage**: In-memory (Map-based) - No database required
**Deployment**: Railway.app
**Protocol**: Excalidraw collaboration protocol

## Features

- ✅ Real-time WebSocket collaboration
- ✅ Room management (in-memory)
- ✅ Participant tracking
- ✅ End-to-end encryption passthrough
- ✅ User follow mode
- ✅ Automatic room cleanup (24h inactivity)
- ✅ Health and metrics endpoints

## Environment Variables

### Required
- `PORT` - Server port (default: 3002)
- `FRONTEND_URL` - Frontend URL for CORS (e.g., http://localhost:5173)

### Optional
- `NODE_ENV` - Environment (development/production)
- `LOG_LEVEL` - Logging level (debug/info/warn/error)
- `MAX_ROOM_SIZE` - Maximum users per room (default: 50)
- `MESSAGE_SIZE_LIMIT` - Max message size in bytes (default: 5242880)

## Local Development

### Setup
```bash
# Install dependencies
yarn install

# Copy environment file
cp .env.example .env

# Edit .env with your values
nano .env
```

### Running

#### Development Mode (with auto-reload)
```bash
yarn dev
# OR from project root
./scripts/canvas-server-dev.sh
```

#### Production Mode (background process)
```bash
# From project root
./scripts/canvas-server-start.sh      # Start
./scripts/canvas-server-status.sh     # Check status
./scripts/canvas-server-logs.sh       # View logs
./scripts/canvas-server-logs.sh -f    # Follow logs
./scripts/canvas-server-restart.sh    # Restart
./scripts/canvas-server-stop.sh       # Stop
```

### Testing
```bash
# Health check
curl http://localhost:3002/health

# Metrics
curl http://localhost:3002/metrics
```

## Logs

All logs are written to `../../logs/canvas-server.log` (repository root).

```bash
# View logs (last 50 lines)
./scripts/canvas-server-logs.sh

# Follow logs in real-time
./scripts/canvas-server-logs.sh -f
```

## API Endpoints

### HTTP Endpoints
- `GET /health` - Health check (returns status, timestamp, uptime)
- `GET /metrics` - Server metrics (connected sockets, active rooms)

### WebSocket Events

#### Client → Server
- `join-room` - Join a collaboration room (server handles everything)
- `server-broadcast` - Broadcast scene update (non-volatile)
- `server-volatile-broadcast` - Broadcast cursor/selection (volatile)
- `user-follow` - Follow another user

#### Server → Client
- `init-room` - Prompt client to join room
- `join-error` - Room join failed (invalid room ID, room full, etc.)
- `first-in-room` - User is first in room
- `new-user` - New user joined room
- `room-user-change` - Participant list updated
- `client-broadcast` - Receive broadcast from other users

## Deployment

### Railway.app

1. Create Railway account at https://railway.app
2. Create new project from GitHub repo
3. Configure:
   - Root Directory: `src/canvas-server`
   - Build Command: `yarn install && yarn build`
   - Start Command: `yarn start`
4. Set environment variables:
   ```
   PORT=3002
   NODE_ENV=production
   FRONTEND_URL=https://your-frontend-domain.com
   LOG_LEVEL=info
   MAX_ROOM_SIZE=50
   ```
5. Deploy automatically on push to main

### Verifying Deployment
```bash
# Health check
curl https://your-server.railway.app/health

# Expected: {"status":"healthy","timestamp":"...","uptime":...}
```

## Architecture

```
┌────────────────┐
│  Frontend      │
│  (canvas-chat) │
└────────┬───────┘
         │ WebSocket (Socket.io)
┌────────▼───────┐
│ Canvas Server  │
│                │
│ - Room Manager │
│ - Socket.io    │
│ - In-Memory    │
│   Storage      │
└────────────────┘
```

## Storage (Phase 1)

**In-Memory Storage**:
- Rooms: `Map<string, Room>`
- Participants: `Map<SocketId, Participant>`
- Followers: `Map<SocketId, Set<SocketId>>`

**Limitations**:
- ⚠️ Rooms lost on server restart
- ⚠️ No persistence between sessions
- ⚠️ Not suitable for production with high uptime requirements

**Upgrade Path**: For production with persistence, see `docs/implementation-phase1-canvas-server-persistent.md` for PostgreSQL + Redis version.

## Troubleshooting

### Port already in use
```bash
# Find and kill process
lsof -ti:3002 | xargs kill -9
```

### Server won't start
```bash
# Check logs
./scripts/canvas-server-logs.sh

# Verify Node.js version (18+)
node --version

# Reinstall dependencies
cd src/canvas-server
rm -rf node_modules
yarn install
```

### WebSocket connection fails
- Check CORS settings in server.ts
- Verify FRONTEND_URL in .env matches your frontend
- Check browser console for errors
- Verify firewall allows WebSocket connections

## Next Steps

After Canvas Server is working:
1. Deploy to Railway.app
2. Configure frontend to use deployed server
3. Test with multiple users
4. (Optional) Upgrade to persistent storage version
5. Implement Phase 2: LLM Service

## License

MIT
