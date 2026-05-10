import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const LOCAL_USER_ID = 'local-user';

async function main() {
  console.log('🌱 Seeding database...');

  try {
    await prisma.$connect();
    console.log('✓ Database connection successful');
  } catch (error) {
    console.error('✗ Database connection failed:', error);
    throw error;
  }

  await prisma.user.upsert({
    where: { externalUserId: LOCAL_USER_ID },
    update: {},
    create: {
      externalUserId: LOCAL_USER_ID,
      email: 'local@embraceboard.local',
      displayName: 'Local User',
    },
  });
  console.log(`✓ Local user ensured (externalUserId=${LOCAL_USER_ID})`);

  console.log('✓ Database seeded successfully');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
