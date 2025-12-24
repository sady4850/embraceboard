# EmbraceBoard Canvas Server

Real-time collaboration server for EmbraceBoard using Socket.io.

## Features

- **WebSocket Collaboration**: Real-time canvas synchronization
- **Room Management**: In-memory room and participant tracking
- **End-to-End Encryption**: Passthrough for encrypted canvas data
- **User Following**: Follow mode for presentations
- **Automatic Cleanup**: 24h inactivity room cleanup

## Quick Start

```bash
# Install dependencies
yarn install

# Configure environment
cp .env.example .env

# Development (auto-reload)
yarn dev

# Production
yarn build && yarn start
```

Server runs on http://localhost:3002

## API Endpoints

### HTTP
- `GET /health` - Health check (status, timestamp, uptime)
- `GET /metrics` - Server metrics (connected sockets, active rooms)

### WebSocket Events

**Client → Server:**
- `join-room` - Join collaboration room
- `server-broadcast` - Broadcast scene update
- `server-volatile-broadcast` - Broadcast cursor/selection (volatile)
- `user-follow` - Follow another user

**Server → Client:**
- `init-room` - Initialize room connection
- `join-error` - Room join failed
- `first-in-room` - User is first in room
- `new-user` - New user joined
- `room-user-change` - Participant list updated
- `client-broadcast` - Receive broadcast from others

## Environment Variables

```bash
PORT=3002                          # Server port
NODE_ENV=development               # Environment
FRONTEND_URL=http://localhost:5173 # CORS origin
MAX_ROOM_SIZE=50                   # Max users per room
MESSAGE_SIZE_LIMIT=5242880         # Max message size (5MB)
LOG_LEVEL=info                     # Logging level
```

## Scripts

### From Service Directory
```bash
yarn dev      # Development with auto-reload
yarn build    # Build TypeScript
yarn start    # Start production server
```

### From Project Root
```bash
./scripts/canvas-server-start.sh   # Start (production mode)
./scripts/canvas-server-dev.sh     # Start (development mode)
./scripts/canvas-server-stop.sh    # Stop
./scripts/canvas-server-restart.sh # Restart
./scripts/canvas-server-status.sh  # Check status
./scripts/canvas-server-logs.sh    # View logs
./scripts/canvas-server-logs.sh -f # Follow logs
```

## Architecture

```
┌────────────────┐
│    Frontend    │
│  (canvas-chat) │
└────────┬───────┘
         │ WebSocket (Socket.io)
┌────────▼───────┐
│  Canvas Server │
│                │
│ - Room Manager │
│ - Socket.io    │
│ - In-Memory    │
│   Storage      │
└────────────────┘
```

### Storage

In-memory Maps for:
- `rooms: Map<roomId, Room>`
- `participants: Map<socketId, Participant>`
- `followers: Map<socketId, Set<socketId>>`

**Limitations:**
- Data lost on server restart
- Single-server only (no horizontal scaling)
- Suitable for development; see persistent upgrade plan for production

## Testing

```bash
# Health check
curl http://localhost:3002/health

# Metrics
curl http://localhost:3002/metrics

# End-to-end test
# 1. Open http://localhost:5173 in two browser tabs
# 2. Create/join same room
# 3. Draw on canvas - should sync in real-time
```

## Logs

Logs are written to `../../logs/canvas-server.log` (project root).

```bash
./scripts/canvas-server-logs.sh      # View last 50 lines
./scripts/canvas-server-logs.sh -f   # Follow in real-time
tail -f logs/canvas-server.log       # Direct access
```

## Deployment

### Railway
- Root directory: `src/canvas-server`
- Build: `yarn install && yarn build`
- Start: `yarn start`

Environment variables:
```bash
PORT=3002
NODE_ENV=production
FRONTEND_URL=https://your-frontend.com
MAX_ROOM_SIZE=50
```

### Verification
```bash
curl https://your-server.railway.app/health
# Expected: {"status":"healthy","timestamp":"...","uptime":...}
```

## Troubleshooting

### Port already in use
```bash
lsof -ti:3002 | xargs kill -9
```

### WebSocket connection fails
- Check CORS: `FRONTEND_URL` must match frontend origin
- Verify firewall allows WebSocket connections
- Check browser console for errors
