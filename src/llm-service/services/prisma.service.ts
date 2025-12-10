/**
 * Prisma Service for llm-service
 *
 * Uses the shared Prisma client package generated from app-api's schema.
 * This avoids schema drift and keeps a single source of truth for models/migrations.
 */

import { getPrismaClient } from '@sady4850/prisma-client';

export const prismaClient = getPrismaClient();
