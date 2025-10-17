import { responsesPlan } from './openai.service';

export async function planMessage(message: string) {
  const input = [
    { role: 'system', content: 'You are a planner that outlines steps for canvas-related requests.' },
    { role: 'user', content: message }
  ];
  const { text } = await responsesPlan(input);
  // Minimal structure: wrap text as plan
  return { plan: { summary: text, messages: input } };
}

