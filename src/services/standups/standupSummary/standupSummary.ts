import { SUMMARY_INSTRUCTION } from '@/services/standups/standupPrompts.js'
import { standupSummarySchema } from '@/services/standups/standupsValidation/standupsValidation.js'
import type { ApiError, StandupSummary } from '@/types/apiContract.js'

export type LlmMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface SummaryLlmClient {
  generateSummary(messages: LlmMessage[], options?: { signal?: AbortSignal }): Promise<string>
}

const SUMMARY_RETRY_PROMPT =
  'Ta réponse précédente ne respectait pas le format JSON strict attendu. Réponds uniquement avec un objet JSON valide de la forme {"fait": string[], "blocages": string[], "prevu": string[]}, sans aucun texte autour.'

const SUMMARY_MALFORMED_ERROR: ApiError = {
  code: 'SUMMARY_MALFORMED',
  message: 'Le résumé généré par l’IA n’est pas dans le format attendu',
}

const parseStandupSummary = (rawOutput: string): StandupSummary | null => {
  try {
    const parsedJson: unknown = JSON.parse(rawOutput)
    const validated = standupSummarySchema.safeParse(parsedJson)

    return validated.success ? validated.data : null
  } catch {
    return null
  }
}

export const generateSummaryWithRetry = async (
  messages: LlmMessage[],
  llmClient: SummaryLlmClient,
  options?: { signal?: AbortSignal }
): Promise<StandupSummary> => {
  const baseMessages: LlmMessage[] = [
    ...messages,
    { role: 'user', content: SUMMARY_INSTRUCTION },
  ]

  const firstAttemptRaw = await llmClient.generateSummary(baseMessages, options)
  const firstSummary = parseStandupSummary(firstAttemptRaw)

  if (firstSummary !== null) {
    return firstSummary
  }

  const retryMessages: LlmMessage[] = [
    ...baseMessages,
    { role: 'assistant', content: firstAttemptRaw },
    { role: 'user', content: SUMMARY_RETRY_PROMPT },
  ]

  const secondAttemptRaw = await llmClient.generateSummary(retryMessages, options)
  const secondSummary = parseStandupSummary(secondAttemptRaw)

  if (secondSummary !== null) {
    return secondSummary
  }

  throw SUMMARY_MALFORMED_ERROR
}
