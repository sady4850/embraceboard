#!/usr/bin/env ts-node
/**
 * Script to grant a subscription to a user
 * 
 * Usage:
 *   cd src/app-api
 *   yarn ts-node scripts/grant-subscription.ts <email-or-clerk-user-id> [billing-interval]
 * 
 * Or from project root:
 *   yarn --cwd src/app-api ts-node scripts/grant-subscription.ts <email-or-clerk-user-id> [billing-interval]
 * 
 * Examples:
 *   yarn ts-node scripts/grant-subscription.ts user@example.com
 *   yarn ts-node scripts/grant-subscription.ts user_2abc123xyz month
 *   yarn ts-node scripts/grant-subscription.ts user@example.com year
 */

import dotenv from 'dotenv';
import path from 'path';

// Load .env from src/app-api directory
// Works whether run from project root or src/app-api directory
const envPath = path.resolve(process.cwd(), 'src/app-api/.env');
const fallbackPath = path.resolve(process.cwd(), '.env');

// Try src/app-api/.env first (when run from project root), then .env (when run from src/app-api)
const result = dotenv.config({ path: envPath });
if (result.error) {
  dotenv.config({ path: fallbackPath });
}

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function grantSubscription(
  identifier: string,
  billingInterval: 'month' | 'year' = 'month',
) {
  try {
    // Try to find user by email or clerkUserId
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier },
          { clerkUserId: identifier },
        ],
      },
      include: {
        subscription: true,
      },
    });

    if (!user) {
      console.error(`❌ User not found: ${identifier}`);
      console.log('\nAvailable users:');
      const allUsers = await prisma.user.findMany({
        select: {
          id: true,
          email: true,
          clerkUserId: true,
          displayName: true,
        },
      });
      if (allUsers.length === 0) {
        console.log('  (No users found in database)');
      } else {
        allUsers.forEach((u) => {
          console.log(`  - ${u.email} (Clerk ID: ${u.clerkUserId})`);
        });
      }
      process.exit(1);
    }

    console.log(`Found user: ${user.email} (${user.clerkUserId})`);

    // Set billing period dates
    const periodStart = new Date();
    const periodEnd = new Date(periodStart);
    if (billingInterval === 'year') {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    // Default pricing (in cents) - adjust as needed
    const pricePerPeriodCents = billingInterval === 'year' ? 19000 : 1900;

    // Create or update subscription
    await prisma.$transaction(async (tx) => {
      // Upsert subscription
      const subscription = await tx.subscription.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          status: 'active',
          tier: 'pro',
          billingInterval,
          pricePerPeriodCents,
          currency: 'USD',
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          // DodoPayments fields are optional for manual subscriptions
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
          // Don't overwrite DodoPayments fields if they exist
        },
      });

      // Usage tracking now uses UsageEvent only (no quota table needed)
      // Quota checks query UsageEvent by period automatically

      console.log(`\n✅ Subscription granted successfully!`);
      console.log(`   Status: ${subscription.status}`);
      console.log(`   Tier: ${subscription.tier}`);
      console.log(`   Billing Interval: ${subscription.billingInterval}`);
      console.log(`   Current Period: ${periodStart.toISOString()} to ${periodEnd.toISOString()}`);
      console.log(`   Price: $${(pricePerPeriodCents / 100).toFixed(2)} ${subscription.currency}`);
    });
  } catch (error) {
    console.error('❌ Error granting subscription:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const identifier = process.argv[2];
const billingIntervalArg = process.argv[3] as 'month' | 'year' | undefined;

if (!identifier) {
  console.error('Usage: yarn ts-node scripts/grant-subscription.ts <email-or-clerk-user-id> [billing-interval]');
  console.error('\nArguments:');
  console.error('  email-or-clerk-user-id  User email or Clerk User ID');
  console.error('  billing-interval        Optional: "month" (default) or "year"');
  console.error('\nExamples:');
  console.error('  yarn ts-node scripts/grant-subscription.ts user@example.com');
  console.error('  yarn ts-node scripts/grant-subscription.ts user_2abc123xyz month');
  console.error('  yarn ts-node scripts/grant-subscription.ts user@example.com year');
  process.exit(1);
}

const billingInterval = billingIntervalArg === 'year' ? 'year' : 'month';

grantSubscription(identifier, billingInterval);

