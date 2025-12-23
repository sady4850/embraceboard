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
        await grantSubscription(existingUser.id, 'month');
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
      await grantSubscription(user.id, 'month');
    }
  } catch (error) {
    console.error('❌ Error creating user:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

async function grantSubscription(userId: string, billingInterval: 'month' | 'year' = 'month') {
  // Set billing period dates
  const periodStart = new Date();
  const periodEnd = new Date(periodStart);
  if (billingInterval === 'year') {
    periodEnd.setFullYear(periodEnd.getFullYear() + 1);
  } else {
    periodEnd.setMonth(periodEnd.getMonth() + 1);
  }

  // Default pricing (in cents)
  const pricePerPeriodCents = billingInterval === 'year' ? 19000 : 1900;

  await prisma.$transaction(async (tx) => {
    // Upsert subscription
    const subscription = await tx.subscription.upsert({
      where: { userId },
      create: {
        userId,
        status: 'active',
        tier: 'pro',
        billingInterval,
        pricePerPeriodCents,
        currency: 'USD',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        dodopaymentsSubscriptionId: null,
        dodopaymentsCustomerId: null,
        dodopaymentsTransactionId: null,
        dodopaymentsPriceId: null,
      },
      update: {
        status: 'active',
        tier: 'pro',
        billingInterval,
        pricePerPeriodCents,
        currency: 'USD',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });

    // Usage tracking now uses UsageEvent only (no quota table needed)
    // Quota checks query UsageEvent by period automatically

    console.log(`✅ Subscription granted!`);
    console.log(`   Status: ${subscription.status}`);
    console.log(`   Tier: ${subscription.tier}`);
    console.log(`   Billing Interval: ${subscription.billingInterval}`);
    console.log(`   Current Period: ${periodStart.toISOString()} to ${periodEnd.toISOString()}`);
    console.log(`   Price: $${(pricePerPeriodCents / 100).toFixed(2)} ${subscription.currency}`);
  });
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

