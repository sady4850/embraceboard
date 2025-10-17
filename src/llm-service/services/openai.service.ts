import OpenAI from 'openai';

export const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export async function responsesPlan(messages: Array<{ role: string; content: string }>, model?: string) {
  const res = await openai.chat.completions.create({
    model: model || process.env.OPENAI_RESPONSES_MODEL_PLAN || 'gpt-4o-mini',
    messages: messages as any,
    max_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '1024', 10)
  });
  const text = res.choices[0]?.message?.content ?? '';
  return { text, raw: res };
}

export async function responsesExecute(messages: Array<{ role: string; content: string }>, model?: string) {
  const res = await openai.chat.completions.create({
    model: model || process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-4o',
    messages: messages as any,
    max_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '4096', 10)
  });
  const text = res.choices[0]?.message?.content ?? '';
  return { text, raw: res };
}

