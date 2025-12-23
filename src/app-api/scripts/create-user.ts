#!/usr/bin/env ts-node
/**
 * Script to create a user manually in the database
 * 
 * Usage:
 *   cd src/app-api
 *   yarn ts-node scripts/create-user.ts <clerk-user-id> <email> [display-name] [--with-subscription]
 * 
 * Or from project root:
 *   yarn --cwd src/app-api ts-node scripts/create-user.ts <clerk-user-id> <email> [display-name] [--with-subscription]
 * 
 * Examples:
 *   yarn ts-node scripts/create-user.ts user_123abc user@example.com
 *   yarn ts-node scripts/create-user.ts user_123abc user@example.com "John Doe"
 *   yarn ts-node scripts/create-user.ts user_123abc user@example.com "John Doe" --with-subscription
 */

import dotenv from 'dotenv';
import path from 'path';

// Load .env from src/app-api directory
const envPath = path.resolve(process.cwd(), 'src/app-api/.env');
const fallbackPath = path.resolve(process.cwd(), '.env');

// Try src/app-api/.env first (when run from project root), then .env (when run from src/app-api)
const result = dotenv.config({ path: envPath });
if (result.error) {
  dotenv.config({ path: fallbackPath });
}

import { PrismaClient } from '@prisma/client';
import { grantSubscription } from '../services/subscription.service';

const prisma = new PrismaClient();

async function createUser(
  clerkUserId: string,
  email: string,
  displayName?: string,
  withSubscription: boolean = false,
) {
  try {
    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { clerkUserId },
      include: {
        subscription: true,
      },
    });

    if (existingUser) {
      console.log(`⚠️  User already exists: ${existingUser.email} (${existingUser.clerkUserId})`);
      if (existingUser.subscription) {
        console.log(`   Subscription: ${existingUser.subscription.status} (${existingUser.subscription.tier})`);
      } else {
        console.log(`   Subscription: None`);
      }

      if (withSubscription && !existingUser.subscription) {
        console.log(`\n📝 Granting subscription to existing user...`);
        await grantSubscription(prisma, existingUser.id, 'month');
      }
      return;
    }

    // Create user
    const user = await prisma.user.create({
      data: {
        clerkUserId,
        email,
        displayName: displayName || null,
      },
    });

    console.log(`✅ User created successfully!`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Clerk User ID: ${user.clerkUserId}`);
    console.log(`   Display Name: ${user.displayName || 'N/A'}`);
    console.log(`   User ID: ${user.id}`);

    // Grant subscription if requested
    if (withSubscription) {
      console.log(`\n📝 Granting subscription...`);
      await grantSubscription(prisma, user.id, 'month');
    }
  } catch (error) {
    console.error('❌ Error creating user:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const args = process.argv.slice(2);
const withSubscription = args.includes('--with-subscription');
const filteredArgs = args.filter(arg => arg !== '--with-subscription');

const clerkUserId = filteredArgs[0];
const email = filteredArgs[1];
const displayName = filteredArgs[2];

if (!clerkUserId || !email) {
  console.error('Usage: yarn ts-node scripts/create-user.ts <clerk-user-id> <email> [display-name] [--with-subscription]');
  console.error('\nArguments:');
  console.error('  clerk-user-id        Clerk User ID (required)');
  console.error('  email                User email address (required)');
  console.error('  display-name         Optional display name');
  console.error('  --with-subscription  Optional flag to grant subscription immediately');
  console.error('\nExamples:');
  console.error('  yarn ts-node scripts/create-user.ts user_123abc user@example.com');
  console.error('  yarn ts-node scripts/create-user.ts user_123abc user@example.com "John Doe"');
  console.error('  yarn ts-node scripts/create-user.ts user_123abc user@example.com "John Doe" --with-subscription');
  process.exit(1);
}

createUser(clerkUserId, email, displayName, withSubscription);
