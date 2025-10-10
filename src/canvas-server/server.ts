import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import { setupSocketHandlers } from './socket-handler';
import { roomManager } from './room-manager';
import { logger } from './utils/logger';

dotenv.config();

const app = express();
const httpServer = createServer(app);

// CORS configuration
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true,
}));

app.use(express.json());

// Socket.io server
const io = new Server(httpServer, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  },
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'EmbraceBoard Canvas Server',
    version: '1.0.0',
    status: 'running',
    endpoints: {
      health: '/health',
      metrics: '/metrics',
      websocket: 'ws://[connect via Socket.io client]'
    }
  });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Metrics endpoint (simple)
app.get('/metrics', (req, res) => {
  const rooms = io.sockets.adapter.rooms;
  const sids = io.sockets.adapter.sids;
  const connectedSockets = io.sockets.sockets.size;

  // Filter out private socket rooms (rooms whose name equals a socket ID)
  const collaborationRooms = Array.from(rooms.keys()).filter(
    (roomId) => !sids.has(roomId)
  );

  res.json({
    connectedSockets,
    activeRooms: collaborationRooms.length,
    timestamp: new Date().toISOString(),
  });
});

// Setup Socket.io handlers
setupSocketHandlers(io);

// Cleanup old rooms every hour (in-memory only)
setInterval(() => {
  roomManager.cleanupOldRooms();
}, 60 * 60 * 1000);

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully...');
  httpServer.close(() => {
    logger.info('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully...');
  httpServer.close(() => {
    logger.info('Server closed');
    process.exit(0);
  });
});

// Start server
const PORT = parseInt(process.env.PORT || '3002');

function startServer() {
  // Start HTTP server (no database initialization needed for Phase 1)
  httpServer.listen(PORT, () => {
    logger.info(`✅ Canvas Server listening on port ${PORT}`);
    logger.info(`   WebSocket URL: ws://localhost:${PORT}`);
    logger.info(`   HTTP URL: http://localhost:${PORT}`);
    logger.info(`   Environment: ${process.env.NODE_ENV}`);
    logger.info(`   Storage: In-Memory (Phase 1)`);
  });
}

startServer();
