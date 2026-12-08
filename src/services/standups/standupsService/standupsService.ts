import { getParisToday } from '@/services/standups/standupDate/standupDate.js'
import { DONE_MARKER, SYSTEM_PROMPT } from '@/services/standups/standupPrompts.js'
import {
  generateSummaryWithRetry,
  type LlmMessage,
  type SummaryLlmClient,
} from '@/services/standups/standupSummary/standupSummary.js'
import type {
  ApiError,
  GetTodayResponse,
  Jour,
  Message,
  SseEvent,
  Standup,
  StandupSummary,
} from '@/types/apiContract.js'

export type { LlmMessage }

export interface StandupLlmClient extends SummaryLlmClient {
  streamChat(messages: LlmMessage[], options?: { signal?: AbortSignal }): AsyncIterable<string>
}

export interface StandupRepository {
  findByUserAndJour(userId: string, jour: Jour): Promise<Standup | null>
  upsert(userId: string, jour: Jour, summary: StandupSummary): Promise<Standup>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isSummaryMalformedError = (error: unknown): error is ApiError =>
  isRecord(error) && error.code === 'SUMMARY_MALFORMED' && typeof error.message === 'string'

const mapLlmErrorToApiError = (error: unknown): ApiError => {
  if (isSummaryMalformedError(error)) {
    return error
  }

  const status =
    isRecord(error) && typeof error.status === 'number'
      ? error.status
      : isRecord(error) && typeof error.statusCode === 'number'
        ? error.statusCode
        : undefined

  if (status === 429) {
    return {
      code: 'LLM_QUOTA_EXCEEDED',
      message: 'Le service IA a atteint sa limite de requêtes. Réessaie dans un instant.',
    }
  }

  return {
    code: 'LLM_UNAVAILABLE',
    message: 'Le service IA est momentanément indisponible. Réessaie plus tard.',
  }
}

const findTrailingPrefixLength = (text: string, marker: string): number => {
  const maxPrefixLength = Math.min(text.length, marker.length - 1)

  for (let len = maxPrefixLength; len > 0; len -= 1) {
    if (text.endsWith(marker.slice(0, len))) {
      return len
    }
  }

  return 0
}

export const getTodayStandup = async (
  userId: string,
  standupRepo: StandupRepository,
  now: () => Date = () => new Date()
): Promise<GetTodayResponse> => {
  const jour = getParisToday(now)
  const standup = await standupRepo.findByUserAndJour(userId, jour)

  return {
    done: standup !== null,
    standup,
  }
}

export const saveTodayStandup = async (
  userId: string,
  summary: StandupSummary,
  standupRepo: StandupRepository,
  now: () => Date = () => new Date()
): Promise<Standup> => {
  const jour = getParisToday(now)

  return standupRepo.upsert(userId, jour, summary)
}

export const streamStandupConversation = async (
  messages: Message[],
  llmClient: StandupLlmClient,
  onEvent: (event: SseEvent) => void | Promise<void>,
  options?: { signal?: AbortSignal }
): Promise<void> => {
  const chatMessages: LlmMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...messages,
  ]

  let pending = ''
  let assistantText = ''
  let isStandupComplete = false

  const emitToken = async (text: string): Promise<void> => {
    if (text.length === 0) {
      return
    }

    assistantText += text
    await onEvent({ type: 'token', text })
  }

  try {
    for await (const chunk of llmClient.streamChat(chatMessages, options)) {
      if (options?.signal?.aborted) {
        return
      }

      if (isStandupComplete || chunk.length === 0) {
        continue
      }

      pending += chunk
      const markerIndex = pending.indexOf(DONE_MARKER)

      if (markerIndex !== -1) {
        await emitToken(pending.slice(0, markerIndex))
        pending = ''
        isStandupComplete = true
        continue
      }

      const trailingPrefixLength = findTrailingPrefixLength(pending, DONE_MARKER)
      const safeToEmitLength = pending.length - trailingPrefixLength

      if (safeToEmitLength > 0) {
        await emitToken(pending.slice(0, safeToEmitLength))
        pending = pending.slice(safeToEmitLength)
      }
    }

    if (options?.signal?.aborted) {
      return
    }

    if (!isStandupComplete) {
      await emitToken(pending)
      return
    }

    const summaryInputMessages: LlmMessage[] =
      assistantText.trim().length > 0
        ? [...messages, { role: 'assistant', content: assistantText }]
        : [...messages]

    const summary = await generateSummaryWithRetry(summaryInputMessages, llmClient, options)
    await onEvent({ type: 'summary', summary })
  } catch (error) {
    if (options?.signal?.aborted) {
      return
    }

    const apiError = mapLlmErrorToApiError(error)
    const errorDetail = error instanceof Error ? error.message : apiError.message
    console.error(`[standups] SSE error (${apiError.code}): ${errorDetail}`)

    await onEvent({ type: 'error', error: apiError })
  }
}
