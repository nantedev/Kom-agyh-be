import type { StandupSummary } from '@/types/apiContract.js'

export type LlmMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface SummaryLlmClient {
  generateSummary(messages: LlmMessage[]): Promise<string>
}

export const generateSummaryWithRetry = async (
  _messages: LlmMessage[],
  _llmClient: SummaryLlmClient
): Promise<StandupSummary> => {
  return {
    fait: ['STUB'],
    blocages: ['STUB'],
    prevu: ['STUB'],
  }
}
