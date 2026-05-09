/**
 * Prisma Service for llm-service
 *
 * The Prisma client is generated from src/app-api/prisma/schema.prisma
 * (via the `db:generate` / `postinstall` scripts) so both services share
 * a single source of truth for the database schema.
 */

import { PrismaClient } from '@prisma/client';

let client: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient {
  if (!client) {
    client = new PrismaClient();
  }
  return client;
}

export const prismaClient = getPrismaClient();
