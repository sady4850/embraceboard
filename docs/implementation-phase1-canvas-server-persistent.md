# Implementation Plan: Phase 1 - Canvas Server (Persistent Version)

## Overview

This document provides a detailed, production-ready plan to upgrade the Canvas Server from in-memory storage to persistent PostgreSQL+Redis storage with comprehensive error handling, monitoring, and scalability features.

**Prerequisites**: Complete the basic Canvas Server implementation first (see `implementation-phase1-canvas-server.md`)

**Goal**: Add robust PostgreSQL+Redis persistence to the existing Canvas Server with enterprise-grade reliability

**Deployment**: Railway.app with PostgreSQL and Redis plugins, plus monitoring stack

---

## Why Add Persistence?

### Benefits
- **Room Recovery**: Participants can reconnect without losing room state
- **Production Ready**: Survives server restarts and deployments
- **Scalability**: Multiple server instances can share state via Redis
- **Future Proofing**: Required for AI Bot state, conversation history, and RAG features
- **Reliability**: Comprehensive error handling and graceful degradation
- **Observability**: Full monitoring and alerting capabilities

### Trade-offs
- **Complexity**: Additional infrastructure and error handling code
- **Cost**: Database hosting costs (~$5-15/month on Railway)
- **Latency**: Minimal increase in response times with proper caching

---

## Architecture Upgrade

```
┌─────────────────────────────────────────────────────────────────┐
│                    Frontend (canvas-chat)                       │
│                Excalidraw + Chat UI                            │
└─────────────────────────┬───────────────────────────────────────┘
                          │
                          │ Socket.io (WebSocket)
                          │ Rate Limited & Validated
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│                 Canvas Server                                   │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              Application Layer                          │    │
│  │  • Socket.io WebSocket server                          │    │
│  │  • Rate limiting & input validation                    │    │
│  │  • Circuit breaker pattern                             │    │
│  │  • Health checks & metrics                             │    │
│  └─────────────────┬───────────────────────────────────────┘    │
│                    │                                            │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              Service Layer                              │    │
│  │  • Room management (persistent)                        │    │
│  │  • Participant tracking with recovery                   │    │
│  │  • Message broadcasting with deduplication              │    │
│  │  • End-to-end encryption passthrough                   │    │
│  └─────────────────┬───────────────────────────────────────┘    │
│                    │                                            │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │             Infrastructure Layer                        │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │    │
│  │  │PostgreSQL│  │  Redis   │  │ Circuit  │  │ Health   │  │    │
│  │  │(Primary  │  │ (Cache & │  │ Breaker  │  │ Monitor  │  │    │
│  │  │ Storage) │  │ Sessions)│  │          │  │          │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │    │
│  └─────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘

                          │
                          ▼
┌─────────────────────────────────────────────────────────────────┐
│                 External Services                               │
│  • Railway PostgreSQL (Production DB)                           │
│  • Railway Redis (Cache & Session Store)                        │
│  • Health Monitoring (Railway/External)                         │
└─────────────────────────────────────────────────────────────────┘
```

---

## Implementation Steps

### Step 1: Add Enhanced Dependencies

Update `package.json` in `src/canvas-server/`:

```bash
cd src/canvas-server
yarn add pg ioredis
yarn add -D @types/pg

# Additional production-ready packages
yarn add joi          # Input validation
yarn add p-limit      # Rate limiting
yarn add winston      # Structured logging
yarn add prom-client  # Metrics collection
yarn add circuit-breaker-js  # Circuit breaker pattern
yarn add @types/node  # Enhanced TypeScript support
```

### Step 2: Create Production-Ready Database Schema

Create `database/schema.sql`:

```sql
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements"; -- Query performance monitoring

-- Rooms table with enhanced constraints
CREATE TABLE IF NOT EXISTS rooms (
  id VARCHAR(36) PRIMARY KEY DEFAULT uuid_generate_v4(), -- Longer ID for scalability
  room_key VARCHAR(255) NOT NULL UNIQUE,
  display_name VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_activity TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  participant_count INTEGER DEFAULT 0 CHECK (participant_count >= 0),
  max_participants INTEGER DEFAULT 50 CHECK (max_participants > 0),
  is_active BOOLEAN DEFAULT true,
  settings JSONB DEFAULT '{}', -- Room configuration
  created_by VARCHAR(255) -- Track creator for moderation
);

-- Participants table with enhanced tracking
CREATE TABLE IF NOT EXISTS participants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  room_id VARCHAR(36) REFERENCES rooms(id) ON DELETE CASCADE,
  socket_id VARCHAR(255) NOT NULL,
  username VARCHAR(255) NOT NULL,
  display_name VARCHAR(255),
  email_hash VARCHAR(255), -- For user identification without storing email
  is_ai_bot BOOLEAN DEFAULT FALSE,
  user_role VARCHAR(20) DEFAULT 'participant' CHECK (user_role IN ('host', 'participant', 'observer')),
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_active TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  connection_count INTEGER DEFAULT 1, -- Track reconnections
  user_state VARCHAR(20) DEFAULT 'ACTIVE' CHECK (user_state IN ('ACTIVE', 'AWAY', 'DISCONNECTED')),
  metadata JSONB DEFAULT '{}', -- Additional user data
  UNIQUE(room_id, socket_id),
  UNIQUE(room_id, username) -- Prevent duplicate usernames in same room
);

-- Canvas elements table with versioning and conflict resolution
CREATE TABLE IF NOT EXISTS canvas_elements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  room_id VARCHAR(36) REFERENCES rooms(id) ON DELETE CASCADE,
  element_id VARCHAR(255) NOT NULL,
  element_data JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_by VARCHAR(255), -- Track who made changes
  checksum VARCHAR(64), -- For conflict detection
  UNIQUE(room_id, element_id)
);

-- Message history for chat functionality
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  room_id VARCHAR(36) REFERENCES rooms(id) ON DELETE CASCADE,
  participant_id UUID REFERENCES participants(id) ON DELETE SET NULL,
  message_type VARCHAR(20) DEFAULT 'text' CHECK (message_type IN ('text', 'system', 'canvas_action')),
  content TEXT NOT NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Room events for audit trail
CREATE TABLE IF NOT EXISTS room_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  room_id VARCHAR(36) REFERENCES rooms(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  participant_id UUID REFERENCES participants(id) ON DELETE SET NULL,
  details JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create comprehensive indexes for performance
CREATE INDEX IF NOT EXISTS idx_rooms_room_key ON rooms(room_key);
CREATE INDEX IF NOT EXISTS idx_rooms_last_activity ON rooms(last_activity DESC);
CREATE INDEX IF NOT EXISTS idx_rooms_active ON rooms(is_active, last_activity DESC);
CREATE INDEX IF NOT EXISTS idx_participants_room ON participants(room_id);
CREATE INDEX IF NOT EXISTS idx_participants_socket ON participants(socket_id);
CREATE INDEX IF NOT EXISTS idx_participants_active ON participants(room_id, user_state, last_active DESC);
CREATE INDEX IF NOT EXISTS idx_participants_username ON participants(room_id, username);
CREATE INDEX IF NOT EXISTS idx_canvas_elements_room ON canvas_elements(room_id);
CREATE INDEX IF NOT EXISTS idx_canvas_elements_version ON canvas_elements(room_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_canvas_elements_updated ON canvas_elements(room_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room ON chat_messages(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_recent ON chat_messages(room_id, created_at DESC) WHERE created_at > NOW() - INTERVAL '7 days';
CREATE INDEX IF NOT EXISTS idx_room_events_room ON room_events(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_room_events_type ON room_events(room_id, event_type, created_at DESC);

-- Create updated_at trigger function for canvas_elements
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Add updated_at triggers
CREATE TRIGGER update_canvas_elements_updated_at
  BEFORE UPDATE ON canvas_elements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Enhanced cleanup function with better logic
CREATE OR REPLACE FUNCTION cleanup_old_rooms() RETURNS TABLE (
  deleted_rooms INTEGER,
  deleted_participants INTEGER,
  deleted_elements INTEGER,
  deleted_messages INTEGER,
  deleted_events INTEGER
) AS $$
DECLARE
  room_count INTEGER;
  participant_count INTEGER;
  element_count INTEGER;
  message_count INTEGER;
  event_count INTEGER;
BEGIN
  -- Get counts before deletion
  SELECT COUNT(*) INTO room_count FROM rooms
  WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false;

  SELECT COUNT(*) INTO participant_count FROM participants p
  JOIN rooms r ON p.room_id = r.id
  WHERE r.last_activity < NOW() - INTERVAL '24 hours' AND r.is_active = false;

  SELECT COUNT(*) INTO element_count FROM canvas_elements ce
  JOIN rooms r ON ce.room_id = r.id
  WHERE r.last_activity < NOW() - INTERVAL '24 hours' AND r.is_active = false;

  SELECT COUNT(*) INTO message_count FROM chat_messages cm
  JOIN rooms r ON cm.room_id = r.id
  WHERE r.last_activity < NOW() - INTERVAL '24 hours' AND r.is_active = false;

  SELECT COUNT(*) INTO event_count FROM room_events re
  JOIN rooms r ON re.room_id = r.id
  WHERE r.last_activity < NOW() - INTERVAL '24 hours' AND r.is_active = false;

  -- Delete old data (order matters due to foreign keys)
  DELETE FROM room_events WHERE room_id IN (
    SELECT id FROM rooms WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false
  );

  DELETE FROM chat_messages WHERE room_id IN (
    SELECT id FROM rooms WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false
  );

  DELETE FROM canvas_elements WHERE room_id IN (
    SELECT id FROM rooms WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false
  );

  DELETE FROM participants WHERE room_id IN (
    SELECT id FROM rooms WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false
  );

  DELETE FROM rooms WHERE last_activity < NOW() - INTERVAL '24 hours' AND is_active = false;

  RETURN QUERY SELECT room_count, participant_count, element_count, message_count, event_count;
END;
$$ LANGUAGE plpgsql;

-- Function to get room statistics
CREATE OR REPLACE FUNCTION get_room_stats(target_room_id VARCHAR(36))
RETURNS TABLE (
  total_participants BIGINT,
  active_participants BIGINT,
  total_elements BIGINT,
  total_messages BIGINT,
  room_age INTERVAL
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM participants WHERE room_id = target_room_id) as total_participants,
    (SELECT COUNT(*) FROM participants WHERE room_id = target_room_id AND user_state = 'ACTIVE') as active_participants,
    (SELECT COUNT(*) FROM canvas_elements WHERE room_id = target_room_id) as total_elements,
    (SELECT COUNT(*) FROM chat_messages WHERE room_id = target_room_id) as total_messages,
    (NOW() - (SELECT created_at FROM rooms WHERE id = target_room_id)) as room_age;
END;
$$ LANGUAGE plpgsql;
```

### Step 3: Create Production-Ready Database Clients

Create `database/postgres.ts`:

```typescript
import { Pool, PoolClient } from 'pg';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';
import CircuitBreaker from 'circuit-breaker-js';

dotenv.config();

class DatabaseManager {
  private pool: Pool;
  private breaker: any;
  private connectionAttempts = 0;
  private maxConnectionAttempts = 5;

  constructor() {
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      host: process.env.POSTGRES_HOST,
      port: parseInt(process.env.POSTGRES_PORT || '5432'),
      database: process.env.POSTGRES_DB,
      user: process.env.POSTGRES_USER,
      password: process.env.POSTGRES_PASSWORD,

      // Production-ready pool configuration
      max: parseInt(process.env.DB_POOL_MAX || '20'), // Maximum number of clients in pool
      min: parseInt(process.env.DB_POOL_MIN || '2'),   // Minimum number of clients in pool
      idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000'), // Close idle clients after 30s
      connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT || '5000'), // Return error after 5s
      acquireTimeoutMillis: parseInt(process.env.DB_ACQUIRE_TIMEOUT || '10000'), // Wait up to 10s for connection

      // SSL configuration for production
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,

      // Statement timeout
      statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT || '30000'),

      // Query timeout
      query_timeout: parseInt(process.env.DB_QUERY_TIMEOUT || '30000'),
    });

    // Circuit breaker configuration
    this.breaker = new CircuitBreaker({
      windowDuration: 60000, // 1 minute window
      numBuckets: 10,
      timeoutDuration: 3000, // 3 second timeout
      errorThreshold: 50,    // Open circuit after 50% failures
      volumeThreshold: 10,   // Minimum 10 requests before circuit can open
    });

    this.setupEventHandlers();
    this.setupCircuitBreaker();
  }

  private setupEventHandlers() {
    this.pool.on('connect', (client: PoolClient) => {
      logger.info('New PostgreSQL client connected', {
        processId: client.processID,
        connectionCount: this.pool.totalCount,
        idleCount: this.pool.idleCount,
        waitingCount: this.pool.waitingCount,
      });
    });

    this.pool.on('error', (err: Error, client: PoolClient) => {
      logger.error('Unexpected PostgreSQL client error', {
        error: err.message,
        client: client?.processID,
        connectionCount: this.pool.totalCount,
      });

      // Don't exit process in production, just log and continue
      if (process.env.NODE_ENV !== 'production') {
        logger.error('Database connection error in development - exiting');
        process.exit(-1);
      }
    });

    this.pool.on('remove', (client: PoolClient) => {
      logger.info('PostgreSQL client removed', {
        processId: client.processID,
        remainingConnections: this.pool.totalCount,
      });
    });

    // Monitor pool status every 30 seconds
    setInterval(() => {
      logger.info('PostgreSQL pool status', {
        totalConnections: this.pool.totalCount,
        idleConnections: this.pool.idleCount,
        waitingClients: this.pool.waitingCount,
        connectionAttempts: this.connectionAttempts,
      });
    }, 30000);
  }

  private setupCircuitBreaker() {
    this.breaker.onCircuitOpen = () => {
      logger.warn('PostgreSQL circuit breaker opened - failing fast');
    };

    this.breaker.onCircuitClose = () => {
      logger.info('PostgreSQL circuit breaker closed - normal operation');
    };

    // Health check every 30 seconds when circuit is half-open
    setInterval(() => {
      if (this.breaker.isHalfOpen()) {
        this.healthCheck();
      }
    }, 30000);
  }

  private async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch (error) {
      logger.error('PostgreSQL health check failed', { error: error.message });
      return false;
    }
  }

  async query(text: string, params?: any[]): Promise<any> {
    return this.breaker.run(async () => {
      const start = Date.now();

      try {
        const res = await this.pool.query(text, params);
        const duration = Date.now() - start;

        // Log slow queries
        if (duration > 1000) {
          logger.warn('Slow PostgreSQL query detected', {
            query: text.substring(0, 100),
            duration,
            rows: res.rowCount,
            params,
          });
        }

        // Log query metrics
        logger.debug('PostgreSQL query executed', {
          query: text.substring(0, 50),
          duration,
          rows: res.rowCount,
        });

        return res;
      } catch (error) {
        logger.error('PostgreSQL query error', {
          query: text.substring(0, 100),
          error: error.message,
          params,
        });
        throw error;
      }
    }, async () => {
      // Fallback for when circuit is open
      logger.error('PostgreSQL circuit breaker open, using fallback');
      throw new Error('Database temporarily unavailable');
    });
  }

  async getClient(): Promise<PoolClient> {
    try {
      return await this.pool.connect();
    } catch (error) {
      logger.error('Failed to get PostgreSQL client', { error: error.message });
      throw error;
    }
  }

  async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.getClient();

    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('PostgreSQL transaction failed', { error: error.message });
      throw error;
    } finally {
      client.release();
    }
  }

  async closePool(): Promise<void> {
    logger.info('Closing PostgreSQL connection pool');
    await this.pool.end();
  }

  getPoolStats() {
    return {
      totalConnections: this.pool.totalCount,
      idleConnections: this.pool.idleCount,
      waitingClients: this.pool.waitingCount,
      circuitBreakerState: this.breaker.isOpen() ? 'open' : 'closed',
    };
  }
}

export const dbManager = new DatabaseManager();
export const query = dbManager.query.bind(dbManager);
export const getClient = dbManager.getClient.bind(dbManager);
export const transaction = dbManager.transaction.bind(dbManager);
export const closePool = dbManager.closePool.bind(dbManager);

export default { query, getClient, transaction, closePool };
```

Create `database/redis.ts`:

```typescript
import Redis from 'ioredis';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';
import CircuitBreaker from 'circuit-breaker-js';

dotenv.config();

class RedisManager {
  private client: Redis;
  private breaker: any;
  private subscriber: Redis;
  private isConnected = false;

  constructor() {
    this.client = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0'),

      // Production-ready configuration
      retryDelayOnFailover: 100,
      enableReadyCheck: true,
      maxRetriesPerRequest: 3,
      lazyConnect: true,

      // Connection settings
      connectTimeout: 10000,
      commandTimeout: 5000,
      keepAlive: 30000,

      // TLS for production
      tls: process.env.NODE_ENV === 'production' ? {} : undefined,
    });

    // Circuit breaker for Redis
    this.breaker = new CircuitBreaker({
      windowDuration: 60000,
      numBuckets: 10,
      timeoutDuration: 3000,
      errorThreshold: 50,
      volumeThreshold: 10,
    });

    this.subscriber = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0'),
    });

    this.setupEventHandlers();
    this.setupCircuitBreaker();
  }

  private setupEventHandlers() {
    this.client.on('connect', () => {
      logger.info('Redis connecting...');
      this.connectionAttempts++;
    });

    this.client.on('ready', () => {
      logger.info('✅ Redis connected and ready');
      this.isConnected = true;
      this.connectionAttempts = 0;
    });

    this.client.on('error', (err: Error) => {
      logger.error('Redis client error', {
        error: err.message,
        connectionAttempts: this.connectionAttempts,
      });
      this.isConnected = false;
    });

    this.client.on('close', () => {
      logger.warn('Redis connection closed');
      this.isConnected = false;
    });

    this.client.on('reconnecting', () => {
      logger.info('Redis reconnecting...');
    });

    // Monitor Redis performance
    setInterval(() => {
      if (this.isConnected) {
        this.client.info('memory').then((info) => {
          logger.debug('Redis memory usage', { info: info.substring(0, 200) });
        }).catch((err) => {
          logger.error('Failed to get Redis info', { error: err.message });
        });
      }
    }, 60000);
  }

  private setupCircuitBreaker() {
    this.breaker.onCircuitOpen = () => {
      logger.warn('Redis circuit breaker opened - failing fast');
    };

    this.breaker.onCircuitClose = () => {
      logger.info('Redis circuit breaker closed - normal operation');
    };
  }

  async get(key: string): Promise<string | null> {
    return this.breaker.run(async () => {
      try {
        const result = await this.client.get(key);
        logger.debug('Redis GET', { key, found: result !== null });
        return result;
      } catch (error) {
        logger.error('Redis GET error', { key, error: error.message });
        throw error;
      }
    }, async () => {
      logger.error('Redis circuit breaker open, GET fallback');
      return null;
    });
  }

  async set(key: string, value: string, ttl?: number): Promise<void> {
    return this.breaker.run(async () => {
      try {
        if (ttl) {
          await this.client.setex(key, ttl, value);
        } else {
          await this.client.set(key, value);
        }
        logger.debug('Redis SET', { key, ttl });
      } catch (error) {
        logger.error('Redis SET error', { key, error: error.message });
        throw error;
      }
    }, async () => {
      logger.error('Redis circuit breaker open, SET fallback');
    });
  }

  async del(key: string): Promise<number> {
    return this.breaker.run(async () => {
      try {
        const result = await this.client.del(key);
        logger.debug('Redis DEL', { key, deleted: result });
        return result;
      } catch (error) {
        logger.error('Redis DEL error', { key, error: error.message });
        throw error;
      }
    }, async () => {
      logger.error('Redis circuit breaker open, DEL fallback');
      return 0;
    });
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.breaker.run(async () => {
      try {
        const result = await this.client.publish(channel, message);
        logger.debug('Redis PUBLISH', { channel, subscribers: result });
        return result;
      } catch (error) {
        logger.error('Redis PUBLISH error', { channel, error: error.message });
        throw error;
      }
    }, async () => {
      logger.error('Redis circuit breaker open, PUBLISH fallback');
      return 0;
    });
  }

  async subscribe(channels: string[], callback: (channel: string, message: string) => void): Promise<void> {
    try {
      await this.subscriber.subscribe(...channels);
      this.subscriber.on('message', callback);
      logger.info('Redis subscribed to channels', { channels });
    } catch (error) {
      logger.error('Redis SUBSCRIBE error', { channels, error: error.message });
      throw error;
    }
  }

  async multi(): Promise<any> {
    return this.breaker.run(async () => {
      return this.client.multi();
    }, async () => {
      logger.error('Redis circuit breaker open, MULTI fallback');
      throw new Error('Redis temporarily unavailable');
    });
  }

  getStats() {
    return {
      isConnected: this.isConnected,
      circuitBreakerState: this.breaker.isOpen() ? 'open' : 'closed',
      connectionAttempts: this.connectionAttempts,
    };
  }

  async disconnect(): Promise<void> {
    logger.info('Disconnecting from Redis');
    await this.client.quit();
    await this.subscriber.quit();
  }
}

export const redisManager = new RedisManager();
export const redis = redisManager.client;

export default redisManager;
```

Create `database/init.ts`:

```typescript
import fs from 'fs';
import path from 'path';
import { query } from './postgres';

export async function initializeDatabase() {
  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf-8');

    await query(schema);
    console.log('✅ Database schema initialized');
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    throw error;
  }
}
```

### Step 4: Create Error Handling System

Create `utils/errors.ts`:

```typescript
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly errorCode: string;

  constructor(message: string, statusCode = 500, errorCode = 'INTERNAL_ERROR', isOperational = true) {
    super(message);

    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.errorCode = errorCode;

    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, field?: string) {
    super(message, 400, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
  }
}

export class DatabaseError extends AppError {
  constructor(message: string, originalError?: Error) {
    super(message, 500, 'DATABASE_ERROR');
    this.name = 'DatabaseError';
    if (originalError) {
      this.stack += `\nCaused by: ${originalError.stack}`;
    }
  }
}

export class RedisError extends AppError {
  constructor(message: string, originalError?: Error) {
    super(message, 500, 'REDIS_ERROR');
    this.name = 'RedisError';
    if (originalError) {
      this.stack += `\nCaused by: ${originalError.stack}`;
    }
  }
}

export class RateLimitError extends AppError {
  constructor(message: string = 'Rate limit exceeded') {
    super(message, 429, 'RATE_LIMIT_ERROR');
    this.name = 'RateLimitError';
  }
}

export class RoomNotFoundError extends AppError {
  constructor(roomId: string) {
    super(`Room ${roomId} not found`, 404, 'ROOM_NOT_FOUND');
    this.name = 'RoomNotFoundError';
  }
}

export class RoomFullError extends AppError {
  constructor(maxParticipants: number) {
    super(`Room is full (max ${maxParticipants} participants)`, 409, 'ROOM_FULL');
    this.name = 'RoomFullError';
  }
}

export class AuthenticationError extends AppError {
  constructor(message: string = 'Authentication failed') {
    super(message, 401, 'AUTHENTICATION_ERROR');
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends AppError {
  constructor(message: string = 'Insufficient permissions') {
    super(message, 403, 'AUTHORIZATION_ERROR');
    this.name = 'AuthorizationError';
  }
}

// Error handler middleware
export function errorHandler(err: Error, req: any, res: any, next: any) {
  let error = err;

  // Convert known errors to AppError
  if (!(err instanceof AppError)) {
    error = new AppError(err.message || 'Internal server error');
  }

  // Log error
  logger.error('Request error', {
    error: error.message,
    stack: error.stack,
    statusCode: error.statusCode,
    errorCode: error.errorCode,
    url: req?.url,
    method: req?.method,
    ip: req?.ip,
    userAgent: req?.get('User-Agent'),
  });

  // Don't expose internal errors in production
  const isDevelopment = process.env.NODE_ENV === 'development';
  const response: any = {
    success: false,
    error: error.message,
    errorCode: error.errorCode,
  };

  if (isDevelopment && error.stack) {
    response.stack = error.stack;
  }

  res.status(error.statusCode).json(response);
}

// Async error wrapper
export function asyncHandler(fn: Function) {
  return (req: any, res: any, next: any) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
```

Create `utils/logger.ts`:

```typescript
import winston from 'winston';
import path from 'path';

const logLevel = process.env.LOG_LEVEL || 'info';
const isProduction = process.env.NODE_ENV === 'production';

export const logger = winston.createLogger({
  level: logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const metaStr = Object.keys(meta).length ? `\n${JSON.stringify(meta, null, 2)}` : '';
      return `${timestamp} [${level.toUpperCase()}]: ${message}${metaStr}`;
    })
  ),
  defaultMeta: { service: 'canvas-server' },
  transports: [
    // Write all logs with importance level of `error` or less to `error.log`
    new winston.transports.File({
      filename: path.join(process.cwd(), 'logs', 'error.log'),
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
    // Write all logs with importance level of `info` or less to `combined.log`
    new winston.transports.File({
      filename: path.join(process.cwd(), 'logs', 'combined.log'),
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
  ],
});

// If we're not in production, also log to console
if (!isProduction) {
  logger.add(new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      winston.format.simple(),
      winston.format.printf(({ timestamp, level, message, ...meta }) => {
        const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
        return `${timestamp} [${level}]: ${message}${metaStr}`;
      })
    ),
  }));
}

// Create logs directory if it doesn't exist
import fs from 'fs';
const logsDir = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}
```

### Step 5: Update Enhanced Environment Configuration

Update `.env.example`:

```bash
# Server Configuration
PORT=3002
NODE_ENV=development
HOST=0.0.0.0

# CORS Configuration
FRONTEND_URL=http://localhost:5173

# Database Configuration
DATABASE_URL=postgresql://user:password@localhost:5432/embraceboard
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=embraceboard
POSTGRES_USER=embraceboard_user
POSTGRES_PASSWORD=your_password_here

# Database Pool Configuration
DB_POOL_MAX=20
DB_POOL_MIN=2
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=5000
DB_ACQUIRE_TIMEOUT=10000
DB_STATEMENT_TIMEOUT=30000
DB_QUERY_TIMEOUT=30000

# Redis Configuration
REDIS_URL=redis://localhost:6379
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0

# Security & Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
MAX_ROOM_SIZE=50
ROOM_TTL_HOURS=24
MESSAGE_SIZE_LIMIT=5242880
MAX_MESSAGE_LENGTH=10000

# Session Configuration
SESSION_TTL_SECONDS=7200
ROOM_SESSION_TTL_SECONDS=3600

# Logging
LOG_LEVEL=info
LOG_MAX_SIZE=5242880
LOG_MAX_FILES=5

# Monitoring
METRICS_ENABLED=true
HEALTH_CHECK_INTERVAL=30000

# Circuit Breaker Configuration
CIRCUIT_BREAKER_THRESHOLD=50
CIRCUIT_BREAKER_TIMEOUT=3000
CIRCUIT_BREAKER_WINDOW=60000

# Cleanup Configuration
CLEANUP_INTERVAL_HOURS=1
CLEANUP_ROOM_AGE_HOURS=24
CLEANUP_BATCH_SIZE=100
```

### Step 6: Create Production-Ready Room Manager

Replace the existing `room-manager.ts` with the persistent version:

```typescript
import { query, transaction } from './database/postgres';
import { redisManager } from './database/redis';
import { Room, Participant, SocketId } from './types/socket.types';
import { logger } from './utils/logger';
import {
  RoomNotFoundError,
  RoomFullError,
  DatabaseError,
  RedisError,
  ValidationError
} from './utils/errors';

interface RoomCache {
  room: Room;
  cachedAt: number;
  ttl: number;
}

export class RoomManager {
  private rooms: Map<string, Room> = new Map();
  private roomCache: Map<string, RoomCache> = new Map();
  private followers: Map<SocketId, Set<SocketId>> = new Map();
  private readonly CACHE_TTL = 30000; // 30 seconds
  private readonly MAX_ROOM_CACHE_SIZE = 1000;

  async createRoom(roomId: string, roomKey: string, options?: {
    displayName?: string;
    maxParticipants?: number;
    createdBy?: string;
  }): Promise<Room> {
    try {
      // Validate inputs
      if (!roomId || !roomKey) {
        throw new ValidationError('Room ID and key are required');
      }

      // Check if room exists in cache
      const cached = this.roomCache.get(roomId);
      if (cached && Date.now() - cached.cachedAt < this.CACHE_TTL) {
        return cached.room;
      }

      // Check if room exists in memory
      let room = this.rooms.get(roomId);
      if (room) {
        return room;
      }

      // Create room in database with transaction
      const result = await transaction(async (client) => {
        const insertResult = await client.query(
          `INSERT INTO rooms (id, room_key, display_name, max_participants, created_by, created_at, last_activity)
           VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
           last_activity = NOW(),
           is_active = true
           RETURNING *`,
          [
            roomId,
            roomKey,
            options?.displayName || null,
            options?.maxParticipants || 50,
            options?.createdBy || null
          ]
        );

        if (insertResult.rows.length === 0) {
          throw new DatabaseError('Failed to create room');
        }

        return insertResult.rows[0];
      });

      // Create room object
      room = {
        id: result.id,
        roomKey: result.room_key,
        displayName: result.display_name,
        participants: new Map(),
        createdAt: new Date(result.created_at),
        lastActivity: new Date(result.last_activity),
        maxParticipants: result.max_participants,
        isActive: result.is_active,
        settings: result.settings || {},
      };

      // Cache the room
      this.rooms.set(roomId, room);
      this.roomCache.set(roomId, {
        room,
        cachedAt: Date.now(),
        ttl: this.CACHE_TTL
      });

      // Clean cache if it gets too large
      if (this.roomCache.size > this.MAX_ROOM_CACHE_SIZE) {
        this.cleanExpiredCache();
      }

      logger.info('Room created', {
        roomId,
        maxParticipants: room.maxParticipants,
        createdBy: options?.createdBy
      });

      return room;
    } catch (error) {
      logger.error('Failed to create room', { roomId, error: error.message });
      if (error instanceof ValidationError) {
        throw error;
      }
      throw new DatabaseError('Failed to create room', error);
    }
  }

  async getRoom(roomId: string): Promise<Room | null> {
    try {
      if (!roomId) {
        throw new ValidationError('Room ID is required');
      }

      // Check cache first
      const cached = this.roomCache.get(roomId);
      if (cached && Date.now() - cached.cachedAt < this.CACHE_TTL) {
        return cached.room;
      }

      // Check memory
      let room = this.rooms.get(roomId);
      if (room) {
        return room;
      }

      // Load from database
      const result = await query(
        'SELECT * FROM rooms WHERE id = $1 AND is_active = true',
        [roomId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      room = {
        id: row.id,
        roomKey: row.room_key,
        displayName: row.display_name,
        participants: new Map(),
        createdAt: new Date(row.created_at),
        lastActivity: new Date(row.last_activity),
        maxParticipants: row.max_participants,
        isActive: row.is_active,
        settings: row.settings || {},
      };

      // Cache the room
      this.rooms.set(roomId, room);
      this.roomCache.set(roomId, {
        room,
        cachedAt: Date.now(),
        ttl: this.CACHE_TTL
      });

      return room;
    } catch (error) {
      logger.error('Failed to get room', { roomId, error: error.message });
      if (error instanceof ValidationError) {
        throw error;
      }
      throw new DatabaseError('Failed to get room', error);
    }
  }

  async addParticipant(
    roomId: string,
    socketId: SocketId,
    username: string,
    options?: {
      isAIBot?: boolean;
      displayName?: string;
      email?: string;
      role?: 'host' | 'participant' | 'observer';
    }
  ): Promise<void> {
    try {
      const room = await this.getRoom(roomId);
      if (!room) {
        throw new RoomNotFoundError(roomId);
      }

      // Check room capacity
      if (room.participants.size >= room.maxParticipants) {
        throw new RoomFullError(room.maxParticipants);
      }

      // Validate username uniqueness in room
      const existingParticipant = Array.from(room.participants.values())
        .find(p => p.username === username);

      if (existingParticipant && !existingParticipant.socketId.includes(socketId)) {
        throw new ValidationError('Username already taken in this room');
      }

      const participant: Participant = {
        socketId,
        username,
        displayName: options?.displayName || username,
        emailHash: options?.email ? this.hashEmail(options.email) : undefined,
        isAIBot: options?.isAIBot || false,
        userRole: options?.role || 'participant',
        joinedAt: new Date(),
        lastActive: new Date(),
        connectionCount: 1,
        userState: 'ACTIVE',
        metadata: {},
      };

      // Use transaction for atomicity
      await transaction(async (client) => {
        // Update or insert participant
        await client.query(
          `INSERT INTO participants (room_id, socket_id, username, display_name, email_hash,
                                   is_ai_bot, user_role, joined_at, last_active, connection_count)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), 1)
           ON CONFLICT (room_id, socket_id) DO UPDATE SET
           username = $3,
           display_name = $4,
           email_hash = $5,
           last_active = NOW(),
           connection_count = participants.connection_count + 1`,
          [
            roomId,
            socketId,
            username,
            participant.displayName,
            participant.emailHash,
            participant.isAIBot,
            participant.userRole
          ]
        );

        // Update room activity and participant count
        await client.query(
          'UPDATE rooms SET last_activity = NOW(), participant_count = participant_count + 1 WHERE id = $1',
          [roomId]
        );

        // Log room event
        await client.query(
          'INSERT INTO room_events (room_id, event_type, participant_id, details) VALUES ($1, $2, $3, $4)',
          [roomId, 'participant_joined', null, JSON.stringify({ username, socketId })]
        );
      });

      // Update in-memory state
      room.participants.set(socketId, participant);
      room.lastActivity = new Date();

      // Update Redis cache
      await this.updateRedisParticipantCache(roomId, socketId);

      logger.info('Participant added to room', {
        roomId,
        socketId,
        username,
        isAIBot: participant.isAIBot,
        role: participant.userRole
      });

    } catch (error) {
      logger.error('Failed to add participant', {
        roomId,
        socketId,
        username,
        error: error.message
      });
      if (error instanceof RoomNotFoundError || error instanceof RoomFullError || error instanceof ValidationError) {
        throw error;
      }
      throw new DatabaseError('Failed to add participant', error);
    }
  }

  async removeParticipant(socketId: SocketId): Promise<string | null> {
    try {
      // Get room from Redis cache first (fastest)
      const roomId = await redisManager.get(`socket:${socketId}:room`);

      if (!roomId) {
        logger.debug('No room found for socket', { socketId });
        return null;
      }

      const room = this.rooms.get(roomId);
      if (!room) {
        logger.debug('Room not in memory cache', { roomId });
        return roomId;
      }

      const participant = room.participants.get(socketId);
      if (!participant) {
        logger.debug('Participant not found in room', { roomId, socketId });
        return roomId;
      }

      // Use transaction for atomicity
      await transaction(async (client) => {
        // Remove participant
        await client.query('DELETE FROM participants WHERE socket_id = $1', [socketId]);

        // Update room participant count
        await client.query(
          'UPDATE rooms SET participant_count = GREATEST(participant_count - 1, 0), last_activity = NOW() WHERE id = $1',
          [roomId]
        );

        // Log room event
        await client.query(
          'INSERT INTO room_events (room_id, event_type, participant_id, details) VALUES ($1, $2, $3, $4)',
          [roomId, 'participant_left', null, JSON.stringify({ username: participant.username, socketId })]
        );
      });

      // Update in-memory state
      room.participants.delete(socketId);

      // Update Redis cache
      await this.updateRedisParticipantCache(roomId);

      // Clean up followers
      this.followers.delete(socketId);
      for (const [, followerSet] of this.followers.entries()) {
        followerSet.delete(socketId);
      }

      // If room is empty, mark for cleanup
      if (room.participants.size === 0) {
        await this.markRoomForCleanup(roomId);
      }

      logger.info('Participant removed from room', {
        roomId,
        socketId,
        username: participant.username,
        remainingParticipants: room.participants.size
      });

      return roomId;
    } catch (error) {
      logger.error('Failed to remove participant', { socketId, error: error.message });
      throw new DatabaseError('Failed to remove participant', error);
    }
  }

  async getParticipantIds(roomId: string): Promise<SocketId[]> {
    try {
      // Try Redis cache first
      const cached = await redisManager.get(`room:${roomId}:participants`);
      if (cached) {
        return JSON.parse(cached);
      }

      // Fallback to database
      const result = await query(
        'SELECT socket_id FROM participants WHERE room_id = $1 AND user_state = $2',
        [roomId, 'ACTIVE']
      );

      const participantIds = result.rows.map(row => row.socket_id);

      // Update Redis cache
      await redisManager.set(
        `room:${roomId}:participants`,
        JSON.stringify(participantIds),
        30 // 30 second TTL
      );

      return participantIds;
    } catch (error) {
      logger.error('Failed to get participant IDs', { roomId, error: error.message });
      throw new DatabaseError('Failed to get participant IDs', error);
    }
  }

  async updateRoomActivity(roomId: string): Promise<void> {
    try {
      const room = this.rooms.get(roomId);
      if (room) {
        room.lastActivity = new Date();
      }

      await query(
        'UPDATE rooms SET last_activity = NOW() WHERE id = $1',
        [roomId]
      );
    } catch (error) {
      logger.error('Failed to update room activity', { roomId, error: error.message });
      // Don't throw - this is not critical
    }
  }

  private async updateRedisParticipantCache(roomId: string, excludeSocketId?: SocketId): Promise<void> {
    try {
      const room = this.rooms.get(roomId);
      if (!room) return;

      const participantIds = Array.from(room.participants.keys())
        .filter(id => id !== excludeSocketId);

      await redisManager.set(
        `room:${roomId}:participants`,
        JSON.stringify(participantIds),
        30
      );
    } catch (error) {
      logger.error('Failed to update Redis participant cache', { roomId, error: error.message });
    }
  }

  private async markRoomForCleanup(roomId: string): Promise<void> {
    try {
      await query(
        'UPDATE rooms SET is_active = false WHERE id = $1',
        [roomId]
      );

      // Remove from memory cache
      this.rooms.delete(roomId);
      this.roomCache.delete(roomId);

      logger.info('Room marked for cleanup', { roomId });
    } catch (error) {
      logger.error('Failed to mark room for cleanup', { roomId, error: error.message });
    }
  }

  private hashEmail(email: string): string {
    // Simple hash for email identification without storing actual email
    let hash = 0;
    for (let i = 0; i < email.length; i++) {
      const char = email.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(16);
  }

  private cleanExpiredCache(): void {
    const now = Date.now();
    const toDelete: string[] = [];

    for (const [roomId, cache] of this.roomCache.entries()) {
      if (now - cache.cachedAt > this.CACHE_TTL) {
        toDelete.push(roomId);
      }
    }

    toDelete.forEach(roomId => this.roomCache.delete(roomId));

    if (toDelete.length > 0) {
      logger.debug('Cleaned expired room cache', { deletedCount: toDelete.length });
    }
  }

  // Follower management (unchanged)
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

  async cleanupOldRooms(): Promise<{
    deletedRooms: number;
    deletedParticipants: number;
    deletedElements: number;
    deletedMessages: number;
    deletedEvents: number;
  }> {
    try {
      const result = await query('SELECT * FROM cleanup_old_rooms()');

      const stats = {
        deletedRooms: parseInt(result.rows[0]?.deleted_rooms || '0'),
        deletedParticipants: parseInt(result.rows[0]?.deleted_participants || '0'),
        deletedElements: parseInt(result.rows[0]?.deleted_elements || '0'),
        deletedMessages: parseInt(result.rows[0]?.deleted_messages || '0'),
        deletedEvents: parseInt(result.rows[0]?.deleted_events || '0'),
      };

      logger.info('Cleaned up old rooms', stats);
      return stats;
    } catch (error) {
      logger.error('Failed to cleanup old rooms', { error: error.message });
      throw new DatabaseError('Failed to cleanup old rooms', error);
    }
  }

  getStats() {
    return {
      activeRooms: this.rooms.size,
      cachedRooms: this.roomCache.size,
      totalFollowers: this.followers.size,
      memoryUsage: process.memoryUsage(),
    };
  }
}

export const roomManager = new RoomManager();
```

### Step 7: Create Enhanced Main Server

Update `server.ts` to initialize the database and add production-ready features:

```typescript
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import dotenv from 'dotenv';

import { initializeDatabase } from './database/init';
import { setupSocketHandlers } from './socket-handler';
import { roomManager } from './room-manager';
import { logger } from './utils/logger';
import { errorHandler, asyncHandler } from './utils/errors';
import { dbManager } from './database/postgres';
import { redisManager } from './database/redis';

// Load environment variables
dotenv.config();

// Graceful shutdown handling
let server: any = null;
let isShuttingDown = false;

const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info(`Received ${signal}, shutting down gracefully...`);

  try {
    // Close server
    if (server) {
      server.close(() => {
        logger.info('HTTP server closed');
      });
    }

    // Close database connections
    await dbManager.closePool();
    await redisManager.disconnect();

    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('Error during shutdown', { error: error.message });
    process.exit(1);
  }
};

// Register shutdown handlers
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

async function startServer() {
  const app = express();
  const httpServer = createServer(app);

  // Security middleware
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
      },
    },
  }));

  // CORS configuration
  app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));

  // Rate limiting
  const limiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'), // 15 minutes
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100'), // limit each IP to 100 requests per windowMs
    message: 'Too many requests from this IP, please try again later.',
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logger.warn('Rate limit exceeded', {
        ip: req.ip,
        url: req.url,
        method: req.method,
      });
      res.status(429).json({
        success: false,
        error: 'Too many requests',
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
    },
  });

  app.use('/api/', limiter);

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Compression
  app.use(compression());

  // Socket.io server with enhanced configuration
  const io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:5173',
      credentials: true,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000,
    maxHttpBufferSize: 1e8, // 100MB
    connectTimeout: 45000,
  });

  // Health check endpoints
  app.get('/health', asyncHandler(async (req, res) => {
    const dbHealth = await dbManager.query('SELECT 1').then(() => true).catch(() => false);
    const redisHealth = redisManager.getStats().isConnected;

    const health = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.npm_package_version || '1.0.0',
      database: {
        connected: dbHealth,
        stats: dbManager.getPoolStats(),
      },
      redis: {
        connected: redisHealth,
        stats: redisManager.getStats(),
      },
      rooms: roomManager.getStats(),
    };

    const isHealthy = dbHealth && redisHealth;
    res.status(isHealthy ? 200 : 503).json(health);
  }));

  // Metrics endpoint (Prometheus format)
  app.get('/metrics', asyncHandler(async (req, res) => {
    const rooms = io.sockets.adapter.rooms;
    const connectedSockets = io.sockets.sockets.size;

    const metrics = `
# HELP canvas_server_connected_sockets Total number of connected sockets
# TYPE canvas_server_connected_sockets gauge
canvas_server_connected_sockets ${connectedSockets}

# HELP canvas_server_active_rooms Total number of active rooms
# TYPE canvas_server_active_rooms gauge
canvas_server_active_rooms ${rooms.size}

# HELP canvas_server_uptime_seconds Server uptime in seconds
# TYPE canvas_server_uptime_seconds counter
canvas_server_uptime_seconds ${process.uptime()}
`;

    res.set('Content-Type', 'text/plain');
    res.send(metrics);
  }));

  // API routes
  app.get('/api/rooms/:roomId/stats', asyncHandler(async (req, res) => {
    const { roomId } = req.params;

    if (!roomId) {
      return res.status(400).json({
        success: false,
        error: 'Room ID is required',
        errorCode: 'VALIDATION_ERROR',
      });
    }

    const room = await roomManager.getRoom(roomId);
    if (!room) {
      return res.status(404).json({
        success: false,
        error: 'Room not found',
        errorCode: 'ROOM_NOT_FOUND',
      });
    }

    const stats = await dbManager.query('SELECT * FROM get_room_stats($1)', [roomId]);

    res.json({
      success: true,
      data: {
        room: {
          id: room.id,
          displayName: room.displayName,
          participantCount: room.participants.size,
          maxParticipants: room.maxParticipants,
          isActive: room.isActive,
          createdAt: room.createdAt,
          lastActivity: room.lastActivity,
        },
        stats: stats.rows[0] || {},
      },
    });
  }));

  // Setup Socket.io handlers
  setupSocketHandlers(io);

  // Cleanup old rooms periodically
  const cleanupInterval = setInterval(async () => {
    try {
      const stats = await roomManager.cleanupOldRooms();
      if (stats.deletedRooms > 0) {
        logger.info('Periodic room cleanup completed', stats);
      }
    } catch (error) {
      logger.error('Periodic room cleanup failed', { error: error.message });
    }
  }, parseInt(process.env.CLEANUP_INTERVAL_HOURS || '1') * 60 * 60 * 1000);

  // Graceful shutdown cleanup
  process.on('SIGTERM', () => {
    clearInterval(cleanupInterval);
    shutdown('SIGTERM');
  });

  process.on('SIGINT', () => {
    clearInterval(cleanupInterval);
    shutdown('SIGINT');
  });

  const PORT = parseInt(process.env.PORT || '3002');

  try {
    // Initialize database
    await initializeDatabase();
    logger.info('✅ Database initialized');

    // Start HTTP server
    server = httpServer.listen(PORT, () => {
      logger.info(`✅ Canvas Server listening on port ${PORT}`);
      logger.info(`   WebSocket URL: ws://localhost:${PORT}`);
      logger.info(`   HTTP URL: http://localhost:${PORT}`);
      logger.info(`   Health Check: http://localhost:${PORT}/health`);
      logger.info(`   Metrics: http://localhost:${PORT}/metrics`);
      logger.info(`   Environment: ${process.env.NODE_ENV}`);
      logger.info(`   Log Level: ${process.env.LOG_LEVEL || 'info'}`);
    });

    // Handle server errors
    httpServer.on('error', (error: NodeJS.ErrnoException) => {
      if (error.syscall !== 'listen') {
        throw error;
      }

      switch (error.code) {
        case 'EACCES':
          logger.error(`Port ${PORT} requires elevated privileges`);
          process.exit(1);
        case 'EADDRINUSE':
          logger.error(`Port ${PORT} is already in use`);
          process.exit(1);
        default:
          throw error;
      }
    });

  } catch (error) {
    logger.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
if (require.main === module) {
  startServer().catch((error) => {
    logger.error('Unhandled server error:', error);
    process.exit(1);
  });
}

export { startServer };
```

### Step 8: Add Production-Ready Monitoring

Create `monitoring/prometheus.ts`:

```typescript
import client from 'prom-client';
import { logger } from '../utils/logger';

// Create a Registry which registers the metrics
const register = new client.Registry();

// Add a default label which is added to all metrics
register.setDefaultLabels({
  app: 'canvas-server'
});

// Create custom metrics
const connectedSocketsGauge = new client.Gauge({
  name: 'canvas_server_connected_sockets',
  help: 'Number of currently connected sockets',
  registers: [register],
});

const activeRoomsGauge = new client.Gauge({
  name: 'canvas_server_active_rooms',
  help: 'Number of currently active rooms',
  registers: [register],
});

const roomParticipantsGauge = new client.Gauge({
  name: 'canvas_server_room_participants',
  help: 'Number of participants in each room',
  labelNames: ['room_id'],
  registers: [register],
});

const databaseConnectionsGauge = new client.Gauge({
  name: 'canvas_server_db_connections',
  help: 'Database connection pool statistics',
  labelNames: ['type'],
  registers: [register],
});

const redisConnectionsGauge = new client.Gauge({
  name: 'canvas_server_redis_connections',
  help: 'Redis connection status',
  labelNames: ['status'],
  registers: [register],
});

const httpRequestsTotal = new client.Counter({
  name: 'canvas_server_http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register],
});

const httpRequestDuration = new client.Histogram({
  name: 'canvas_server_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.1, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

const socketEventsTotal = new client.Counter({
  name: 'canvas_server_socket_events_total',
  help: 'Total number of socket events',
  labelNames: ['event_type', 'room_id'],
  registers: [register],
});

const errorCounter = new client.Counter({
  name: 'canvas_server_errors_total',
  help: 'Total number of errors',
  labelNames: ['error_type', 'error_code'],
  registers: [register],
});

// Collect default metrics
client.collectDefaultMetrics({ register });

// Metrics update functions
export function updateSocketMetrics(connectedSockets: number, activeRooms: number) {
  connectedSocketsGauge.set(connectedSockets);
  activeRoomsGauge.set(activeRooms);
}

export function updateRoomMetrics(roomId: string, participantCount: number) {
  roomParticipantsGauge.set({ room_id: roomId }, participantCount);
}

export function updateDatabaseMetrics(stats: any) {
  databaseConnectionsGauge.set({ type: 'total' }, stats.totalConnections);
  databaseConnectionsGauge.set({ type: 'idle' }, stats.idleConnections);
  databaseConnectionsGauge.set({ type: 'waiting' }, stats.waitingClients);
}

export function updateRedisMetrics(stats: any) {
  redisConnectionsGauge.set({ status: 'connected' }, stats.isConnected ? 1 : 0);
}

export function recordHttpRequest(method: string, route: string, statusCode: number, duration: number) {
  httpRequestsTotal.inc({ method, route, status_code: statusCode });
  httpRequestDuration.observe({ method, route }, duration / 1000);
}

export function recordSocketEvent(eventType: string, roomId?: string) {
  socketEventsTotal.inc({ event_type: eventType, room_id: roomId || 'unknown' });
}

export function recordError(errorType: string, errorCode: string) {
  errorCounter.inc({ error_type: errorType, error_code: errorCode });
}

// Middleware for HTTP metrics
export function metricsMiddleware(req: any, res: any, next: any) {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const route = req.route?.path || req.path || 'unknown';

    recordHttpRequest(req.method, route, res.statusCode, duration);
  });

  next();
}

export { register };
```

### Step 9: Add Security Measures

Create `middleware/security.ts`:

```typescript
import Joi from 'joi';
import { Request, Response, NextFunction } from 'express';
import { ValidationError, RateLimitError } from '../utils/errors';
import { logger } from '../utils/logger';

// Input validation schemas
export const roomCreationSchema = Joi.object({
  roomId: Joi.string().min(3).max(36).required(),
  roomKey: Joi.string().min(8).max(255).required(),
  displayName: Joi.string().max(255).optional(),
  maxParticipants: Joi.number().integer().min(1).max(100).default(50),
  createdBy: Joi.string().max(255).optional(),
});

export const participantJoinSchema = Joi.object({
  roomId: Joi.string().min(3).max(36).required(),
  username: Joi.string().min(1).max(255).required(),
  displayName: Joi.string().max(255).optional(),
  email: Joi.string().email().optional(),
  role: Joi.string().valid('host', 'participant', 'observer').default('participant'),
  isAIBot: Joi.boolean().default(false),
});

export const messageSchema = Joi.object({
  roomId: Joi.string().min(3).max(36).required(),
  content: Joi.string().max(parseInt(process.env.MAX_MESSAGE_LENGTH || '10000')).required(),
  messageType: Joi.string().valid('text', 'system', 'canvas_action').default('text'),
});

// Validation middleware
export function validateBody(schema: Joi.ObjectSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      const errors = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message,
      }));

      logger.warn('Validation failed', {
        url: req.url,
        method: req.method,
        errors,
      });

      return next(new ValidationError(`Validation failed: ${errors.map(e => e.message).join(', ')}`));
    }

    req.body = value;
    next();
  };
}

// Rate limiting store (in-memory for now, can be moved to Redis)
const rateLimitStore = new Map<string, { count: number; resetTime: number }>();

export function createRateLimiter(windowMs: number, maxRequests: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const windowStart = now - windowMs;

    // Clean old entries
    for (const [ip, data] of rateLimitStore.entries()) {
      if (data.resetTime < now) {
        rateLimitStore.delete(ip);
      }
    }

    // Get or create rate limit data
    let rateLimitData = rateLimitStore.get(key);
    if (!rateLimitData || rateLimitData.resetTime < now) {
      rateLimitData = { count: 0, resetTime: now + windowMs };
      rateLimitStore.set(key, rateLimitData);
    }

    rateLimitData.count++;

    // Check if limit exceeded
    if (rateLimitData.count > maxRequests) {
      logger.warn('Rate limit exceeded', {
        ip: key,
        count: rateLimitData.count,
        limit: maxRequests,
        windowMs,
      });

      return next(new RateLimitError(`Rate limit exceeded. Try again in ${Math.ceil((rateLimitData.resetTime - now) / 1000)} seconds.`));
    }

    // Set rate limit headers
    res.set({
      'X-RateLimit-Limit': maxRequests,
      'X-RateLimit-Remaining': Math.max(0, maxRequests - rateLimitData.count),
      'X-RateLimit-Reset': new Date(rateLimitData.resetTime).toISOString(),
    });

    next();
  };
}

// Message size validation
export function validateMessageSize(req: Request, res: Response, next: NextFunction) {
  const maxSize = parseInt(process.env.MESSAGE_SIZE_LIMIT || '5242880'); // 5MB default

  if (req.body?.content && Buffer.byteLength(req.body.content, 'utf8') > maxSize) {
    return next(new ValidationError(`Message too large. Maximum size is ${maxSize} bytes.`));
  }

  next();
}

// Socket ID validation
export function validateSocketId(socketId: string): boolean {
  return typeof socketId === 'string' && socketId.length > 0 && socketId.length < 100;
}

// Room ID validation
export function validateRoomId(roomId: string): boolean {
  return typeof roomId === 'string' && roomId.length >= 3 && roomId.length <= 36;
}

// Username validation
export function validateUsername(username: string): boolean {
  return typeof username === 'string' &&
         username.length >= 1 &&
         username.length <= 255 &&
         /^[a-zA-Z0-9_-]+$/.test(username);
}

// Security headers middleware
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-XSS-Protection': '1; mode=block',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  });

  next();
}
```

### Step 10: Add Scalability Features

Create `scaling/load-balancer.ts`:

```typescript
import { logger } from '../utils/logger';
import { redisManager } from '../database/redis';

// Simple load balancer for multiple server instances
export class LoadBalancer {
  private serverId: string;
  private isLeader: boolean = false;
  private leaderCheckInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.serverId = `server-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  async initialize(): Promise<void> {
    logger.info('Initializing load balancer', { serverId: this.serverId });

    // Try to become leader
    await this.tryBecomeLeader();

    // Start leader election process
    this.leaderCheckInterval = setInterval(async () => {
      await this.checkLeaderStatus();
    }, 30000); // Check every 30 seconds

    logger.info('Load balancer initialized', {
      serverId: this.serverId,
      isLeader: this.isLeader
    });
  }

  private async tryBecomeLeader(): Promise<void> {
    try {
      const leaderKey = 'canvas:leader';
      const leaderValue = `${this.serverId}:${Date.now()}`;

      // Try to set as leader with TTL
      const result = await redisManager.client.set(
        leaderKey,
        leaderValue,
        'EX', 60, // 60 second TTL
        'NX' // Only set if not exists
      );

      if (result) {
        this.isLeader = true;
        logger.info('Became leader', { serverId: this.serverId });

        // Start leader-specific tasks
        this.startLeaderTasks();
      } else {
        // Check if current leader is still alive
        const currentLeader = await redisManager.get(leaderKey);
        if (currentLeader) {
          const [leaderId, timestamp] = currentLeader.split(':');
          const age = Date.now() - parseInt(timestamp);

          // If leader is older than 90 seconds, try to take over
          if (age > 90000) {
            await redisManager.set(leaderKey, leaderValue, 'EX', 60);
            this.isLeader = true;
            logger.info('Took over leadership', { serverId: this.serverId, oldLeader: leaderId });
          }
        }
      }
    } catch (error) {
      logger.error('Failed to participate in leader election', { error: error.message });
    }
  }

  private async checkLeaderStatus(): Promise<void> {
    try {
      const leaderKey = 'canvas:leader';
      const currentLeader = await redisManager.get(leaderKey);

      if (!currentLeader) {
        // No leader, try to become one
        await this.tryBecomeLeader();
        return;
      }

      const [leaderId, timestamp] = currentLeader.split(':');
      const age = Date.now() - parseInt(timestamp);

      if (age > 120000) { // 2 minutes
        // Leader is dead, try to become new leader
        await this.tryBecomeLeader();
      } else if (this.isLeader && leaderId !== this.serverId) {
        // We think we're leader but someone else is
        logger.warn('Leadership conflict detected', {
          ourId: this.serverId,
          leaderId,
          leaderAge: age
        });
        this.isLeader = false;
        this.stopLeaderTasks();
      }
    } catch (error) {
      logger.error('Failed to check leader status', { error: error.message });
    }
  }

  private startLeaderTasks(): void {
    // Leader-specific tasks like cleanup, metrics aggregation, etc.
    logger.info('Starting leader tasks', { serverId: this.serverId });

    // Example: Periodic cleanup (more frequent for leader)
    setInterval(async () => {
      if (this.isLeader) {
        try {
          // Leader does more frequent cleanup
          await this.performLeaderCleanup();
        } catch (error) {
          logger.error('Leader cleanup failed', { error: error.message });
        }
      }
    }, 60000); // Every minute for leader
  }

  private stopLeaderTasks(): void {
    logger.info('Stopping leader tasks', { serverId: this.serverId });
    // Clean up leader-specific intervals/timers here
  }

  private async performLeaderCleanup(): Promise<void> {
    // Leader performs more aggressive cleanup
    // This could include:
    // - Cleaning up stale Redis keys
    // - Aggregating metrics across instances
    // - Health checking other instances
    logger.debug('Performing leader cleanup', { serverId: this.serverId });
  }

  async shutdown(): Promise<void> {
    if (this.leaderCheckInterval) {
      clearInterval(this.leaderCheckInterval);
    }

    if (this.isLeader) {
      // Try to pass leadership to another server
      await this.resignLeadership();
    }

    logger.info('Load balancer shut down', { serverId: this.serverId });
  }

  private async resignLeadership(): Promise<void> {
    try {
      const leaderKey = 'canvas:leader';
      await redisManager.client.del(leaderKey);
      logger.info('Resigned leadership', { serverId: this.serverId });
    } catch (error) {
      logger.error('Failed to resign leadership', { error: error.message });
    }
  }

  getInfo() {
    return {
      serverId: this.serverId,
      isLeader: this.isLeader,
      uptime: process.uptime(),
    };
  }
}

export const loadBalancer = new LoadBalancer();
```

### Step 11: Deployment and Operations

**Production Deployment Checklist:**

1. **Environment Setup**
   - Set `NODE_ENV=production`
   - Configure production database URLs
   - Set up SSL certificates
   - Configure monitoring endpoints

2. **Railway Configuration**
   ```yaml
   # railway.toml
   [build]
   builder = "nixpacks"

   [deploy]
   healthcheckPath = "/health"
   restartPolicyType = "ON_FAILURE"

   [[services]]
   name = "canvas-server"
   ```

3. **Database Setup**
   - Use Railway PostgreSQL plugin
   - Use Railway Redis plugin
   - Run database migrations on deploy

4. **Monitoring Setup**
   - **Railway built-in monitoring** (basic CPU, memory, logs)
   - **Prometheus metrics** (for custom application metrics)
   - **Grafana** (optional - for visualization dashboards)
   - **External monitoring** (optional - Datadog, New Relic, etc.)
   - **Log aggregation** (optional - Railway logs or external service)

**Operations Commands:**

```bash
# Health check
curl http://localhost:3002/health

# Metrics (Prometheus format) - for Grafana/Prometheus
curl http://localhost:3002/metrics

# Room statistics
curl http://localhost:3002/api/rooms/{roomId}/stats

# Manual cleanup (for testing)
curl -X POST http://localhost:3002/api/admin/cleanup
```

**Monitoring Architecture for Multiple Services:**

```
┌─────────────────────────────────────────────────────────────────┐
│                    Grafana (Central Dashboard)                   │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              Unified Dashboards                         │    │
│  │  • Canvas Server Metrics                                │    │
│  │  • LLM Service Metrics                                  │    │
│  │  • MCP Server Metrics                                   │    │
│  │  • Cross-service Analytics                              │    │
│  └─────────────────────────────────────────────────────────┘    │
└─────────────────────┬───────────────────────────────────────────┘
                      │ HTTP/HTTPS
                      ▼
┌─────────────────────────────────────────────────────────────────┐
│                  Prometheus (Metrics Collector)                 │
│  • Scrapes /metrics from all services                           │
│  • Stores time-series data                                      │
│  • Provides query interface for Grafana                         │
└─────────────────────────────────────────────────────────────────┘
                      │
        ┌─────────────┼─────────────┐
        │             │             │
        ▼             ▼             ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ Canvas Server │ │ LLM Service  │ │ MCP Server   │
│ • /metrics   │ │ • /metrics   │ │ • /metrics   │
│ • /health    │ │ • /health    │ │ • /health    │
│ • Structured │ │ • Structured │ │ • Structured │
│   Logging    │ │   Logging    │ │   Logging    │
└──────────────┘ └──────────────┘ └──────────────┘
```

**Monitoring Options:**

1. **Railway Built-in** (Free & Automatic)
   - Basic CPU, memory, and error monitoring per service
   - Automatic log collection per service
   - Simple dashboard in Railway UI
   - **No setup required** - works out of the box

2. **Grafana + Prometheus** (Advanced & Free)
   - **Grafana**: Beautiful dashboards and alerting for ALL services
   - **Prometheus**: Metrics collection and storage for ALL services
   - Railway provides free Grafana instance
   - **Single pane of glass** for entire system
   - Cross-service correlation and alerting

3. **External Services** (Enterprise)
   - **Datadog**: Full observability platform for multiple services
   - **New Relic**: Application performance monitoring across services
   - **CloudWatch**: If using AWS (not Railway)

**Recommendation:**
- **Start with Railway built-in** (free, no setup) for each service
- **Add Grafana + Prometheus** when you have 2+ services - provides unified view
- **External services** only for enterprise-scale monitoring needs

**Benefits of Centralized Grafana:**
- ✅ Single dashboard for all services
- ✅ Cross-service alerting (e.g., "LLM service down affects canvas performance")
- ✅ Unified metrics queries across services
- ✅ Consistent visualization and alerting rules
- ✅ Team collaboration on dashboards

## **📊 Monitoring Best Practices for Multi-Service Architectures**

### **🎯 Core Monitoring Principles**

1. **Monitor What Matters** - Track business outcomes, not just technical metrics
2. **Fail Fast** - Alert on symptoms, not causes (e.g., "API 5xx errors" vs "disk full")
3. **Single Source of Truth** - One place for all operational data
4. **Automation Over Manual** - Self-healing where possible, alerts for human intervention
5. **Context Over Volume** - Correlate metrics across services for better insights

### **📈 Metrics Strategy**

**What to Monitor (Prioritized):**

```typescript
// 🚨 Critical (Always Alert)
- Service availability (uptime %)
- Error rates (5xx responses)
- Response time p95/p99
- Database connection health
- Circuit breaker state

// ⚠️ Important (Alert on Thresholds)
- Memory usage trends
- CPU utilization
- Database query performance
- Redis hit/miss ratios
- Queue depths

// 📊 Informational (Track Trends)
- Active users/connections
- Request volume
- Cache hit rates
- Business metrics (rooms created, messages sent)
```

**Metric Naming Convention:**
```
{service}_{metric}_{unit}
canvas_server_http_requests_total
llm_service_token_usage_count
mcp_server_active_connections_gauge
```

### **🚨 Alerting Best Practices**

**Alerting Philosophy:**
- **Page only for customer impact** - Revenue loss, data loss, security breaches
- **Warn for performance degradation** - Slow responses, high resource usage
- **Info for trends** - Gradual increases that might become issues

**Alert Design:**
```typescript
// ✅ Good: Actionable alerts
"Canvas server p95 response time > 2s for 5 minutes"

// ❌ Bad: Too noisy
"Canvas server CPU > 80%" (happens during normal operation)

// ❌ Bad: Not actionable
"Memory usage increased" (by how much? for how long?)
```

**Alert Routing:**
- **Critical**: Phone/SMS to on-call engineer
- **Warning**: Slack/email to team
- **Info**: Dashboard notification only

### **📝 Logging Strategy**

**Structured Logging:**
```typescript
// ✅ Good: Structured with context
logger.info('Room created', {
  roomId: 'abc123',
  maxParticipants: 50,
  createdBy: 'user@example.com',
  duration: 150, // ms
  userAgent: req.get('User-Agent'),
  ip: req.ip
});

// ❌ Bad: Unstructured
logger.info(`Room ${roomId} created by ${username}`);
```

**Log Levels:**
- **ERROR**: Failures that need immediate attention
- **WARN**: Unexpected but recoverable situations
- **INFO**: Important state changes, user actions
- **DEBUG**: Detailed troubleshooting information

### **🔗 Distributed Tracing**

**Why Tracing Matters:**
```
User Request → Canvas Server → LLM Service → MCP Server → Database
     ↓              ↓              ↓           ↓           ↓
   250ms         100ms         800ms       50ms        300ms
```

**Implementation:**
```typescript
// Add trace ID to each request
const traceId = req.headers['x-trace-id'] || uuidv4();
logger.info('Processing request', { traceId });

// Pass trace ID to downstream services
await fetch('http://llm-service/api/generate', {
  headers: { 'x-trace-id': traceId }
});
```

### **📊 Dashboard Best Practices**

**Dashboard Hierarchy:**
1. **Executive Dashboard** - Business metrics, overall health
2. **Service Dashboards** - Individual service deep dives
3. **Infrastructure Dashboard** - Database, Redis, external services
4. **Alert Dashboard** - Current issues and trends

**Effective Dashboard Design:**
- **Top-left**: Most critical metrics (service health)
- **Color coding**: Red=down, Yellow=warning, Green=healthy
- **Time ranges**: Auto-refresh every 30s, 1h/24h/7d views
- **Annotations**: Mark deployments, incidents, changes

### **🛠️ Tools & Technologies**

**Popular Monitoring Stacks:**

| **Stack** | **Metrics** | **Visualization** | **Alerting** | **Cost** |
|-----------|-------------|-------------------|--------------|----------|
| **Prometheus + Grafana** | Prometheus | Grafana | AlertManager | Free |
| **ELK Stack** | Elasticsearch | Kibana | ElastAlert | Free |
| **Datadog** | Datadog Agent | Datadog | Datadog | $$$ |
| **New Relic** | New Relic Agent | New Relic | New Relic | $$$ |

**For Your Architecture:**
```typescript
// Canvas Server (Node.js)
- prom-client for metrics
- winston for structured logging
- opentelemetry for tracing (future)

// LLM Service (Python/FastAPI)
// - prometheus_client
// - structlog
// - opentelemetry

// MCP Server (Go/Rust)
// - prometheus/client_golang
// - logrus/zap
// - opentelemetry
```

### **🚀 Implementation Patterns**

**1. Consistent Metric Collection:**
```typescript
// Every service should expose:
GET /metrics      // Prometheus format
GET /health       // Health check
GET /ready        // Readiness probe
```

**2. Standardized Error Tracking:**
```typescript
// Every service should track:
- Request count by endpoint
- Error count by error type
- Response time percentiles
- Active connections/sessions
- Resource utilization
```

**3. Cross-Service Correlation:**
```typescript
// Example: Track user journey across services
const traceId = generateTraceId();
await canvasServer.createRoom({ traceId, userId });
await llmService.processMessage({ traceId, roomId });
```

### **⚠️ Common Monitoring Pitfalls**

**❌ Don't Do This:**
- Alert on every metric (alert fatigue)
- Monitor only technical metrics (miss business impact)
- Set up monitoring after incidents (too late)
- Ignore slow performance degradation
- Monitor in silos (no cross-service visibility)

**✅ Do This Instead:**
- **Start simple** - Monitor availability first, add complexity later
- **Test alerts** - Simulate failures to ensure alerts work
- **Review regularly** - Monthly review of metrics and alert effectiveness
- **Document runbooks** - How to respond to each alert type
- **Share dashboards** - Make monitoring accessible to the whole team

### **🎯 For Your Specific Architecture**

**Phase 1** (Single Service):
- Railway built-in monitoring + basic custom metrics
- Simple health checks and error tracking

**Phase 2** (Multi-Service):
- Add Grafana + Prometheus for centralized view
- Implement distributed tracing
- Set up cross-service alerting

**Phase 3** (Scale):
- Consider managed solutions (Datadog) for advanced features
- Implement automated remediation
- Advanced analytics and forecasting

## **🧪 Comprehensive Testing Strategy for Database Persistence**

### **🎯 Testing Overview**

**Critical Testing Areas for Redis/PostgreSQL Upgrade:**

1. **Data Persistence** - Rooms, participants, messages survive server restarts
2. **State Recovery** - Users can reconnect and resume sessions
3. **Performance Impact** - Database operations don't break real-time features
4. **Error Handling** - Graceful degradation when database is unavailable
5. **Data Consistency** - No data loss during concurrent operations

---

## **📋 Testing Categories & Test Cases**

### **1. Regression Tests (Prevent Breaking Changes)**

**Core Functionality Tests:**
```typescript
// ✅ Room Management
test('room creation persists across server restarts')
test('room participant limits are enforced')
test('room keys provide proper access control')
test('room cleanup removes inactive rooms')

// ✅ Participant Management
test('participant join/leave is tracked in database')
test('participant reconnection restores state')
test('participant username conflicts are handled')
test('participant count matches database state')

// ✅ Message Broadcasting
test('chat messages are saved to database')
test('message history is restored on reconnection')
test('message size limits are enforced')
test('message broadcasting works during database issues')

// ✅ Canvas Elements
test('canvas elements persist across restarts')
test('element conflicts are resolved properly')
test('large canvas states are handled efficiently')
test('element versioning works correctly')
```

### **2. End-to-End Tests (Full User Journey)**

**Complete User Flows:**
```typescript
// ✅ Room Creation & Collaboration
test('user creates room → invites participants → draws → leaves → rejoins later')
test('multiple users collaborate on canvas with chat → server restart → resume collaboration')

// ✅ Real-time Features
test('user joins room → sees existing canvas state → draws → others see updates in real-time')
test('chat messages persist → users reconnect → see message history')

// ✅ Error Scenarios
test('database connection lost → graceful degradation → reconnection → state recovery')
test('Redis unavailable → fallback behavior → recovery → normal operation')
```

**E2E Test Architecture:**
```
┌─────────────────┐    WebSocket    ┌─────────────────┐
│   Test Browser  │ ◄────────────► │  Canvas Server  │
│   (Puppeteer)   │                 │  (Node.js)      │
└─────────────────┘                 └─────────────────┘
        │                                      │
        │ HTTP/WS                               │ Database
        ▼                                      ▼
┌─────────────────┐    SQL/Redis     ┌─────────────────┐
│   Test Database │ ◄────────────► │ PostgreSQL +    │
│  (Clean State)  │                 │ Redis Cluster   │
└─────────────────┘                 └─────────────────┘
```

### **3. Database Integration Tests**

**Data Persistence Tests:**
```typescript
// ✅ Room Persistence
test('createRoom() → server restart → getRoom() returns same room')
test('room with 10 participants → restart → all participants restored')
test('room settings persist across restarts')

// ✅ Participant State Recovery
test('participant joins → leaves → rejoins → state restored')
test('participant with custom role → restart → role preserved')
test('multiple reconnections increment connection count')

// ✅ Message History
test('100 chat messages → restart → all messages preserved')
test('message with metadata → restart → metadata intact')
test('concurrent message sending → no data loss')

// ✅ Canvas State
test('complex canvas with 1000 elements → restart → all elements restored')
test('concurrent element updates → version conflicts resolved')
test('canvas element deletion → restart → deletion persisted')
```

### **4. Performance & Load Tests**

**Performance Regression Tests:**
```typescript
// ✅ Database Performance Impact
test('room creation time with/without database < 100ms difference')
test('participant join time with/without persistence < 50ms difference')
test('message broadcast latency with/without database < 10ms difference')

// ✅ Concurrent Load Tests
test('100 concurrent room creations → no failures')
test('50 users joining simultaneously → all succeed')
test('1000 chat messages per minute → no data loss')

// ✅ Memory & Resource Usage
test('memory usage stable during long-running sessions')
test('database connection pool doesn't leak')
test('Redis memory usage stays within limits')
```

### **5. Error Handling & Recovery Tests**

**Database Failure Scenarios:**
```typescript
// ✅ Connection Failures
test('PostgreSQL connection lost → circuit breaker opens → graceful degradation')
test('Redis unavailable → fallback to database → recovery when Redis returns')

// ✅ Data Corruption Recovery
test('partial database write → transaction rollback → consistent state')
test('Redis data inconsistency → database as source of truth')

// ✅ Network Partition Tests
test('database network timeout → retry logic → eventual consistency')
test('Redis cluster failure → failover → service continues')
```

### **6. Migration & Compatibility Tests**

**Schema Migration Tests:**
```typescript
// ✅ Database Schema Upgrades
test('existing rooms work with new schema')
test('participant data migrates correctly')
test('no data loss during schema changes')

// ✅ Backward Compatibility
test('old client versions still work')
test('new features don't break existing functionality')
```

---

## **🛠️ Testing Infrastructure**

### **Test Database Setup**

**Development Testing:**
```yaml
# docker-compose.test.yml
version: '3.8'
services:
  postgres-test:
    image: postgres:15
    environment:
      POSTGRES_DB: embraceboard_test
      POSTGRES_USER: test_user
      POSTGRES_PASSWORD: test_pass
    ports:
      - "5433:5432"

  redis-test:
    image: redis:7-alpine
    ports:
      - "6380:6379"
```

**Test Data Management:**
```typescript
// Test utilities
export class TestDatabase {
  async clean() {
    // Clean all test data
    await db.query('DELETE FROM room_events');
    await db.query('DELETE FROM chat_messages');
    await db.query('DELETE FROM canvas_elements');
    await db.query('DELETE FROM participants');
    await db.query('DELETE FROM rooms');
  }

  async seedRoom(roomData: any) {
    // Create test room with known state
    return await roomManager.createRoom(roomData);
  }
}
```

### **Test Organization**

**Test Structure:**
```
tests/
├── unit/                    # Individual function tests
│   ├── room-manager.test.ts
│   ├── database.test.ts
│   └── redis.test.ts
├── integration/             # Component interaction tests
│   ├── room-persistence.test.ts
│   ├── participant-recovery.test.ts
│   └── message-history.test.ts
├── e2e/                     # Full user journey tests
│   ├── room-collaboration.test.ts
│   ├── chat-persistence.test.ts
│   └── error-recovery.test.ts
├── performance/             # Load and performance tests
│   ├── concurrent-users.test.ts
│   └── database-load.test.ts
└── fixtures/                # Test data and mocks
    ├── sample-rooms.json
    ├── test-participants.json
    └── canvas-states.json
```

---

## **📊 Test Metrics & Coverage**

### **Critical Test Coverage Areas**

| **Component** | **Coverage Target** | **Critical Tests** |
|---------------|-------------------|-------------------|
| **Room Manager** | 95% | Room CRUD, persistence, recovery |
| **Database Layer** | 90% | Connection handling, transactions |
| **Redis Caching** | 85% | Cache consistency, fallback behavior |
| **Error Handling** | 90% | Circuit breakers, graceful degradation |
| **E2E Flows** | 80% | Complete user journeys |

### **Performance Benchmarks**

**Pre vs Post-Persistence:**
```typescript
// Before (In-Memory)
- Room creation: 15ms
- Participant join: 8ms
- Message broadcast: 3ms

// After (With Database)
- Room creation: 45ms (acceptable < 100ms)
- Participant join: 25ms (acceptable < 50ms)
- Message broadcast: 8ms (acceptable < 10ms)
```

**Load Testing Targets:**
- **100 concurrent users** - Response time < 100ms
- **1000 chat messages/minute** - Zero data loss
- **50 simultaneous room operations** - No failures

---

## **🚀 Testing Workflow**

### **Development Testing Cycle**

1. **Unit Tests** - Run on every code change
2. **Integration Tests** - Run before merging to main
3. **E2E Tests** - Run on staging environment
4. **Performance Tests** - Run before production deployment

### **Automated Testing Pipeline**

```yaml
# .github/workflows/test.yml
name: Database Persistence Tests
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_DB: test_db
      redis:
        image: redis:7-alpine

    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
      - run: npm ci
      - run: npm run test:unit
      - run: npm run test:integration
      - run: npm run test:e2e
      - run: npm run test:performance
```

### **Manual Testing Checklist**

**Before Production Deployment:**

- [ ] **Data Migration Test** - Run schema migration on copy of production data
- [ ] **Load Test** - Simulate peak traffic for 1 hour
- [ ] **Recovery Test** - Kill database, restart server, verify state recovery
- [ ] **Rollback Test** - Deploy, test, rollback to previous version
- [ ] **Cross-browser Test** - Verify E2E tests pass on all supported browsers

---

## **✅ Success Criteria**

**Functional Requirements:**
- ✅ All existing features work identically after persistence upgrade
- ✅ Room state survives server restarts
- ✅ Participant sessions can be recovered
- ✅ Chat history and canvas state persist
- ✅ No data loss during concurrent operations

**Performance Requirements:**
- ✅ Response times within acceptable limits (< 2x original)
- ✅ Memory usage stable under load
- ✅ Database connections don't leak
- ✅ Circuit breakers prevent cascade failures

**Reliability Requirements:**
- ✅ Graceful degradation when database unavailable
- ✅ Automatic recovery when services restored
- ✅ No data corruption during failures
- ✅ Comprehensive error logging for debugging

---

## **🎯 Testing Tools & Frameworks**

**Recommended Testing Stack:**
```typescript
// Unit & Integration Testing
- Jest/Vitest for test runner
- Supertest for HTTP testing
- Testcontainers for database testing

// E2E Testing
- Playwright for browser automation
- Puppeteer for headless testing
- Socket.io-client for WebSocket testing

// Performance Testing
- Artillery for load testing
- Clinic.js for performance profiling
- autocannon for HTTP load testing

// Test Database
- Testcontainers for PostgreSQL/Redis
- Database snapshots for complex test data
```

**Test Data Management:**
```typescript
// Test factories for consistent data
export const createTestRoom = (overrides = {}) => ({
  id: 'test-room-123',
  roomKey: 'test-key-456',
  displayName: 'Test Room',
  maxParticipants: 10,
  ...overrides
});

export const createTestParticipant = (overrides = {}) => ({
  socketId: 'socket-123',
  username: 'testuser',
  displayName: 'Test User',
  ...overrides
});
```

This comprehensive testing strategy ensures your Redis/PostgreSQL upgrade is **bulletproof** and maintains all existing functionality while adding robust persistence capabilities! 🛡️

---

## **🎯 Final Success Criteria**

**Core Requirements:**
- ✅ **Database persistence** - All data survives server restarts
- ✅ **State recovery** - Users can reconnect and resume sessions
- ✅ **Performance** - Real-time features remain responsive
- ✅ **Reliability** - Graceful degradation during failures
- ✅ **Security** - No new vulnerabilities introduced

**Testing Requirements:**
- ✅ **95%+ test coverage** for critical components
- ✅ **All regression tests pass** - No existing functionality broken
- ✅ **E2E tests verify** complete user journeys work
- ✅ **Performance benchmarks met** - < 2x response time increase
- ✅ **Error scenarios handled** - Database failures don't crash service

**Operational Requirements:**
- ✅ **Monitoring in place** - Full observability of persistence layer
- ✅ **Deployment ready** - Railway deployment with database plugins
- ✅ **Rollback plan** - Can revert to in-memory version if needed
- ✅ **Documentation complete** - All new features documented

---

## **🚀 Next Steps & Migration**

### **Implementation Priority**
1. **Start with enhanced database clients** (Step 3) - Foundation for everything else
2. **Add error handling system** (Step 4) - Makes debugging much easier
3. **Implement room manager with caching** (Step 6) - Core persistence logic
4. **Enhanced server with monitoring** (Step 7) - Production-ready features
5. **Set up comprehensive testing** - Validate everything works

### **Migration Strategy**
- **Phase 1**: Deploy alongside existing server, test thoroughly
- **Phase 2**: Gradual traffic migration with feature flags
- **Phase 3**: Full migration once confidence is high
- **Phase 4**: Remove old in-memory server

### **Cost & Resources**
- **Infrastructure**: $5-15/month on Railway (databases included)
- **Development Time**: 2-3 weeks for full implementation
- **Testing Time**: 1 week for comprehensive validation

---

**🎉 You have a production-ready Canvas Server with persistence!**

This implementation provides enterprise-grade reliability, monitoring, scalability, and comprehensive testing coverage. The server can now handle production traffic safely while maintaining all existing functionality and adding robust data persistence for future AI and collaboration features.

**Ready to implement?** Start with the database clients and error handling - they'll make the rest of the implementation much smoother! 🚀
