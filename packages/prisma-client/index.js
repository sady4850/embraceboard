// Generated Prisma Client wrapper. Consumer services should import from this package
// instead of instantiating @prisma/client directly to avoid schema drift.

const { PrismaClient } = require('@prisma/client');

let client;

function getPrismaClient() {
  if (!client) {
    client = new PrismaClient();
  }
  return client;
}

module.exports = {
  PrismaClient,
  getPrismaClient,
  ...require('@prisma/client'),
};
