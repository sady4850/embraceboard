#!/usr/bin/env ts-node
/**
 * Smoke test for the RAG tables.
 *
 * Flow:
 * 1) Upsert a test user.
 * 2) Insert a RagDocument + RagChunk.
 * 3) Write a deterministic embedding vector to the chunk.
 * 4) Run a simple vector search against the same document.
 *
 * Usage:
 *   ts-node scripts/rag-smoke-test.ts
 */

import crypto from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const VECTOR_DIMENSION = 1536;

function buildEmbedding(seed: number): number[] {
  const values = new Array<number>(VECTOR_DIMENSION).fill(0);
  values[0] = 1;
  values[seed % VECTOR_DIMENSION] = 0.5;
  values[(seed * 7) % VECTOR_DIMENSION] = 0.25;
  return values;
}

function vectorLiteral(values: number[]): Prisma.Sql {
  return Prisma.sql`ARRAY[${Prisma.join(values)}]::vector(${Prisma.raw(
    VECTOR_DIMENSION.toString(),
  )})`;
}

async function main() {
  const runId = crypto.randomUUID().slice(0, 8);
  const externalUserId = `rag_smoke_${runId}`;
  const email = `rag-smoke-${runId}@example.com`;
  const source = `smoke:${runId}`;

  try {
    const user = await prisma.user.upsert({
      where: { externalUserId },
      update: {},
      create: {
        externalUserId,
        email,
        displayName: 'RAG Smoke Test User',
      },
    });

    const document = await prisma.ragDocument.create({
      data: {
        userId: user.id,
        source,
        kind: 'smoke',
        title: 'RAG Smoke Test Document',
        chunkCount: 1,
      },
    });

    const chunk = await prisma.ragChunk.create({
      data: {
        documentId: document.id,
        content: 'Sample content for RAG smoke test',
        chunkIndex: 0,
        page: 1,
        metadata: { runId },
      },
    });

    const embedding = buildEmbedding(1);
    const queryVector = buildEmbedding(1);
    const farVector = buildEmbedding(500);

    await prisma.$executeRaw`
      UPDATE "RagChunk"
      SET embedding = ${vectorLiteral(embedding)}
      WHERE id = ${chunk.id};
    `;

    const [nearResult] = await prisma.$queryRaw<Array<{ id: string; similarity: number }>>`
      SELECT id, 1 - ("embedding" <=> ${vectorLiteral(queryVector)}) AS similarity
      FROM "RagChunk"
      WHERE "documentId" = ${document.id}
      ORDER BY "embedding" <=> ${vectorLiteral(queryVector)}
      LIMIT 1;
    `;

    const [farResult] = await prisma.$queryRaw<Array<{ id: string; similarity: number }>>`
      SELECT id, 1 - ("embedding" <=> ${vectorLiteral(farVector)}) AS similarity
      FROM "RagChunk"
      WHERE "documentId" = ${document.id}
      ORDER BY "embedding" <=> ${vectorLiteral(farVector)}
      LIMIT 1;
    `;

    console.log('✅ Smoke test inserted document and chunk:');
    console.log(`   Document ID: ${document.id}`);
    console.log(`   Chunk ID: ${chunk.id}`);
    console.log('');
    console.log('Similarity (higher is closer):');
    console.log(` - Near vector: ${nearResult?.similarity?.toFixed(4) ?? 'n/a'}`);
    console.log(` - Far vector:  ${farResult?.similarity?.toFixed(4) ?? 'n/a'}`);
  } catch (error) {
    console.error('❌ Smoke test failed:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
