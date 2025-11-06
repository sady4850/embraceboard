import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // Validate database connectivity
  try {
    await prisma.$connect();
    console.log('✓ Database connection successful');
  } catch (error) {
    console.error('✗ Database connection failed:', error);
    throw error;
  }

  // No seed data needed - schema validation only
  // Users and subscriptions will be created via:
  // 1. Clerk webhooks (user.created)
  // 2. DodoPayments webhooks (subscription events)

  console.log('✓ Database seeded successfully');
  console.log('');
  console.log('Next steps:');
  console.log('  1. Set up Clerk webhook to create users');
  console.log('  2. Set up DodoPayments webhook to create subscriptions');
  console.log('  3. Run migration script to sync existing Clerk users');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
