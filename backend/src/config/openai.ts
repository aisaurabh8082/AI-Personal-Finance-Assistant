import OpenAI from 'openai';
import type { config } from './env';

let client: OpenAI | undefined;

export function getOpenAIClient(settings: NonNullable<typeof config.openai.settings>) {
  return client ??= new OpenAI({
    ...(process.env.BLOCK_OPENAI_NETWORK==='1' && {fetch:async ():Promise<Response>=>{
      throw new Error('Offline test transport prohibits OpenAI requests');
    }}),
    apiKey: settings.OPENAI_API_KEY,
    baseURL: 'https://api.openai.com/v1',
    timeout: settings.OPENAI_TIMEOUT_MS,
    maxRetries: 0, // Only the AI service retries classified transient failures.
    logLevel: 'off',
  });
}
