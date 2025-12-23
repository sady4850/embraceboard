#!/usr/bin/env ts-node
/**
 * Script to list all users in the database
 * Usage: ts-node scripts/list-users.ts
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function listUsers() {
  try {
    const users = await prisma.user.findMany({
      include: {
        subscription: {
          select: {
            status: true,
            tier: true,
            billingInterval: true,
            dodopaymentsSubscriptionId: true,
          },
        },
        usageQuota: {
          select: {
            aiTokensUsed: true,
            aiCostUsedMilli: true,
          },
        },
        _count: {
          select: {
            usageEvents: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (users.length === 0) {
      console.log('No users found in database');
      return;
    }

    console.log(`\nFound ${users.length} user(s):\n`);
    console.log('─'.repeat(100));

    users.forEach((user, index) => {
      console.log(`\n${index + 1}. ${user.email}`);
      console.log(`   ID: ${user.id}`);
      console.log(`   Clerk User ID: ${user.clerkUserId}`);
      console.log(`   Display Name: ${user.displayName || 'N/A'}`);
      console.log(`   Created: ${user.createdAt.toISOString()}`);

      if (user.subscription) {
        console.log(`   Subscription: ${user.subscription.status} (${user.subscription.tier}, ${user.subscription.billingInterval})`);
        if (user.subscription.dodopaymentsSubscriptionId) {
          console.log(`   DodoPayments Subscription ID: ${user.subscription.dodopaymentsSubscriptionId}`);
        }
      } else {
        console.log(`   Subscription: None`);
      }

      if (user.usageQuota) {
        console.log(`   Usage: ${user.usageQuota.aiTokensUsed} tokens, $${(user.usageQuota.aiCostUsedMilli / 1000).toFixed(3)} spent`);
      }

      console.log(`   Usage Events: ${user._count.usageEvents}`);
    });

    console.log('\n' + '─'.repeat(100));
  } catch (error) {
    console.error('❌ Error listing users:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

listUsers();

