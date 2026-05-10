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
      console.log(`   External User ID: ${user.externalUserId}`);
      console.log(`   Display Name: ${user.displayName || 'N/A'}`);
      console.log(`   Created: ${user.createdAt.toISOString()}`);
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
