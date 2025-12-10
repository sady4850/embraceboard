import { z } from 'zod';

export const SEARCH_DOCUMENTS_TOOL = 'search_documents';

export const SearchDocumentsParamsSchema = z
  .object({
    query: z.string().min(1, 'query is required'),
    limit: z.number().int().positive().max(20).optional(),
  })
  .strict();

export type SearchDocumentsParams = z.infer<typeof SearchDocumentsParamsSchema>;

export const SearchDocumentsResponseSchema = z.object({
  chunks: z.array(
    z.object({
      documentId: z.string(),
      documentTitle: z.string(),
      content: z.string(),
      page: z.number().nullable(),
      similarity: z.number(),
    }),
  ),
  totalFound: z.number(),
});

export const SEARCH_DOCUMENTS_TOOL_DESCRIPTION =
  'Search the user’s indexed documents for relevant chunks. Use when the question asks about uploaded PDFs or indexed files.';

export const SEARCH_DOCUMENTS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    query: { type: 'string', minLength: 1 },
    limit: { type: 'number', minimum: 1, maximum: 20 },
  },
  required: ['query'],
  additionalProperties: false,
};
