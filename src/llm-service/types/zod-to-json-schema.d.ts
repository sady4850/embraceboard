declare module 'zod-to-json-schema' {
  import type { ZodTypeAny } from 'zod';

  export function zodToJsonSchema<T extends ZodTypeAny>(
    schema: T,
    options?: { name?: string },
  ): Record<string, unknown>;
}


