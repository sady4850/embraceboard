#!/usr/bin/env ts-node
/**
 * Script to create a user manually in the database
 *
 * Usage:
 *   yarn ts-node scripts/create-user.ts <external-user-id> <email> [display-name]
 */

import dotenv from 'dotenv';
import path from 'path';

const envPath = path.resolve(process.cwd(), 'src/app-api/.env');
const fallbackPath = path.resolve(process.cwd(), '.env');

const result = dotenv.config({ path: envPath });
if (result.error) {
  dotenv.config({ path: fallbackPath });
}

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function createUser(
  externalUserId: string,
  email: string,
  displayName?: string,
) {
  try {
    const existingUser = await prisma.user.findUnique({
      where: { externalUserId },
    });

    if (existingUser) {
      console.log(`⚠️  User already exists: ${existingUser.email} (${existingUser.externalUserId})`);
      return;
    }

    const user = await prisma.user.create({
      data: {
        externalUserId,
        email,
        displayName: displayName || null,
      },
    });

    console.log(`✅ User created successfully!`);
    console.log(`   Email: ${user.email}`);
    console.log(`   External User ID: ${user.externalUserId}`);
    console.log(`   Display Name: ${user.displayName || 'N/A'}`);
    console.log(`   User ID: ${user.id}`);
  } catch (error) {
    console.error('❌ Error creating user:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const args = process.argv.slice(2);
const externalUserId = args[0];
const email = args[1];
const displayName = args[2];

if (!externalUserId || !email) {
  console.error('Usage: yarn ts-node scripts/create-user.ts <external-user-id> <email> [display-name]');
  process.exit(1);
}

createUser(externalUserId, email, displayName);
