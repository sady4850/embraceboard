#!/usr/bin/env ts-node
/**
 * Script to delete a user from the database
 * Usage: ts-node scripts/delete-user.ts <email-or-external-user-id>
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function deleteUser(identifier: string) {
  try {
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier },
          { externalUserId: identifier },
        ],
      },
    });

    if (!user) {
      console.error(`❌ User not found: ${identifier}`);
      console.log('\nAvailable users:');
      const allUsers = await prisma.user.findMany({
        select: {
          id: true,
          email: true,
          externalUserId: true,
          displayName: true,
          createdAt: true,
        },
      });
      allUsers.forEach((u) => {
        console.log(`  - ${u.email} (External ID: ${u.externalUserId})`);
      });
      process.exit(1);
    }

    console.log(`Found user: ${user.email} (${user.externalUserId})`);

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
  console.error('Usage: ts-node scripts/delete-user.ts <email-or-external-user-id>');
  process.exit(1);
}

deleteUser(identifier);
