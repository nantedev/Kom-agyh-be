import type {
  LlmMessage,
  SummaryLlmClient,
} from '@/services/standups/standupSummary/standupSummary.js'
import type {
  GetTodayResponse,
  Jour,
  Message,
  SseEvent,
  Standup,
  StandupSummary,
} from '@/types/apiContract.js'

export type { LlmMessage }

export interface StandupLlmClient extends SummaryLlmClient {
  streamChat(messages: LlmMessage[]): AsyncIterable<string>
}

export interface StandupRepository {
  findByUserAndJour(userId: string, jour: Jour): Promise<Standup | null>
  upsert(userId: string, jour: Jour, summary: StandupSummary): Promise<Standup>
}

export const getTodayStandup = async (
  _userId: string,
  _standupRepo: StandupRepository,
  _now: () => Date = () => new Date()
): Promise<GetTodayResponse> => {
  return {
    done: true,
    standup: {
      id: 'stub-id',
      jour: '1970-01-01',
      summary: {
        fait: ['STUB'],
        blocages: ['STUB'],
        prevu: ['STUB'],
      },
    },
  }
}

export const saveTodayStandup = async (
  _userId: string,
  _summary: StandupSummary,
  _standupRepo: StandupRepository,
  _now: () => Date = () => new Date()
): Promise<Standup> => {
  return {
    id: 'stub-id',
    jour: '1970-01-01',
    summary: {
      fait: ['STUB'],
      blocages: ['STUB'],
      prevu: ['STUB'],
    },
  }
}

export const streamStandupConversation = async (
  _messages: Message[],
  _llmClient: StandupLlmClient,
  _onEvent: (event: SseEvent) => void | Promise<void>
): Promise<void> => {}
