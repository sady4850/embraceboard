#!/usr/bin/env ts-node
/**
 * Script to delete a user from the database
 * Usage: ts-node scripts/delete-user.ts <email-or-clerk-user-id>
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function deleteUser(identifier: string) {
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
        usageQuota: true,
        usageEvents: true,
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
          createdAt: true,
        },
      });
      allUsers.forEach((u) => {
        console.log(`  - ${u.email} (Clerk ID: ${u.clerkUserId})`);
      });
      process.exit(1);
    }

    console.log(`Found user: ${user.email} (${user.clerkUserId})`);
    console.log(`  - Subscription: ${user.subscription ? 'Yes' : 'No'}`);
    console.log(`  - Usage Quota: ${user.usageQuota ? 'Yes' : 'No'}`);
    console.log(`  - Usage Events: ${user.usageEvents.length}`);

    // Delete user (cascade will delete related records)
    await prisma.user.delete({
      where: { id: user.id },
    });

    console.log(`✅ User ${user.email} deleted successfully`);
  } catch (error) {
    console.error('❌ Error deleting user:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const identifier = process.argv[2];

if (!identifier) {
  console.error('Usage: ts-node scripts/delete-user.ts <email-or-clerk-user-id>');
  console.error('\nExample:');
  console.error('  ts-node scripts/delete-user.ts user@example.com');
  console.error('  ts-node scripts/delete-user.ts user_2abc123xyz');
  process.exit(1);
}

deleteUser(identifier);

