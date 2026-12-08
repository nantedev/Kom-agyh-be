import Groq from 'groq-sdk'
import { config } from '@/config/index.js'
import type {
  LlmMessage,
  StandupLlmClient,
} from '@/services/standups/standupsService/standupsService.js'

const GROQ_TIMEOUT_MS = 30_000

const getGroqClient = (): Groq => {
  if (!config.groqApiKey) {
    throw new Error('GROQ_API_KEY is not configured')
  }

  // maxRetries: 0 laisse remonter 429/500/503/timeout directement au mapping SSE (CA31, CA32).
  return new Groq({
    apiKey: config.groqApiKey,
    timeout: GROQ_TIMEOUT_MS,
    maxRetries: 0,
  })
}

export class GroqStandupLlmRepository implements StandupLlmClient {
  async *streamChat(
    messages: LlmMessage[],
    options?: { signal?: AbortSignal }
  ): AsyncIterable<string> {
    const client = getGroqClient()
    const stream = await client.chat.completions.create(
      {
        model: config.groqModel,
        messages,
        stream: true,
      },
      options?.signal ? { signal: options.signal } : undefined
    )

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content
      if (content) {
        yield content
      }
    }
  }

  async generateSummary(
    messages: LlmMessage[],
    options?: { signal?: AbortSignal }
  ): Promise<string> {
    const client = getGroqClient()
    const completion = await client.chat.completions.create(
      {
        model: config.groqModel,
        messages,
        response_format: { type: 'json_object' },
      },
      options?.signal ? { signal: options.signal } : undefined
    )

    return completion.choices[0]?.message?.content ?? ''
  }
}

export const groqRepository = new GroqStandupLlmRepository()
