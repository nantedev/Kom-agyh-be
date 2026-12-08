import { describe, expect, it, vi } from 'vitest'
import {
  DONE_MARKER,
  SUMMARY_INSTRUCTION,
  SYSTEM_PROMPT,
} from '@/services/standups/standupPrompts.js'
import {
  getTodayStandup,
  saveTodayStandup,
  streamStandupConversation,
  type LlmMessage,
  type StandupLlmClient,
  type StandupRepository,
} from '@/services/standups/standupsService/standupsService.js'
import type { Message, SseEvent, Standup, StandupSummary } from '@/types/apiContract.js'

const createFakeStream = (chunks: string[]): AsyncIterable<string> => ({
  async *[Symbol.asyncIterator]() {
    for (const chunk of chunks) {
      yield chunk
    }
  },
})

const createFailingStream = (chunksBeforeError: string[], error: unknown): AsyncIterable<string> => ({
  async *[Symbol.asyncIterator]() {
    for (const chunk of chunksBeforeError) {
      yield chunk
    }
    throw error
  },
})

const createUnusedStandupRepo = (): StandupRepository => ({
  findByUserAndJour: vi.fn(),
  upsert: vi.fn(),
})

describe('1. La conversation avec l’IA, en streaming', () => {
  describe('CA2, CA4 : SYSTEM_PROMPT + historique, retrait de DONE_MARKER et relais SSE token', () => {
    it('envoie SYSTEM_PROMPT suivi de l’historique complet et relaie chaque fragment en SSE token', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier jai travaillé sur l’auth' },
        { role: 'assistant', content: 'As-tu des blocages ?' },
        { role: 'user', content: 'Aucun blocage.' },
      ]
      const emittedEvents: SseEvent[] = []
      const streamChatMock = vi
        .fn<(messages: LlmMessage[]) => AsyncIterable<string>>()
        .mockReturnValueOnce(createFakeStream(['Noté ! ', 'Que prévois-tu ', 'aujourd’hui ?']))
      const llmClient: StandupLlmClient = {
        streamChat: streamChatMock,
        generateSummary: vi.fn(),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      expect(streamChatMock).toHaveBeenCalledTimes(1)
      const sentMessages = streamChatMock.mock.calls[0]?.[0]
      expect(sentMessages).toEqual([
        { role: 'system', content: SYSTEM_PROMPT },
        ...conversationHistory,
      ])
      const tokenEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'token' }> => event.type === 'token'
      )
      expect(tokenEvents.length).toBeGreaterThanOrEqual(2)
      expect(tokenEvents.map((event) => event.text).join('')).toBe(
        'Noté ! Que prévois-tu aujourd’hui ?'
      )
    })

    it('retire DONE_MARKER lorsqu’il arrive dans un fragment avec du texte', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi
          .fn()
          .mockReturnValueOnce(createFakeStream(['Parfait, ', `c’est complet.${DONE_MARKER}`])),
        generateSummary: vi
          .fn()
          .mockResolvedValueOnce(JSON.stringify({ fait: ['A'], blocages: [], prevu: ['B'] })),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const tokenEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'token' }> => event.type === 'token'
      )
      const emittedText = tokenEvents.map((event) => event.text).join('')
      expect(emittedText).toBe('Parfait, c’est complet.')
      expect(emittedText).not.toContain(DONE_MARKER)
    })

    it('retire DONE_MARKER même lorsqu’il est découpé à cheval sur plusieurs fragments', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi
          .fn()
          .mockReturnValueOnce(createFakeStream(['Merci ! ', '[[STANDUP_', 'COMPLETE]]'])),
        generateSummary: vi
          .fn()
          .mockResolvedValueOnce(JSON.stringify({ fait: ['A'], blocages: [], prevu: ['B'] })),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const tokenEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'token' }> => event.type === 'token'
      )
      expect(tokenEvents.map((event) => event.text).join('')).toBe('Merci ! ')
      expect(tokenEvents.some((event) => event.text.includes('[['))).toBe(false)
      expect(tokenEvents.every((event) => event.text.length > 0)).toBe(true)
    })

    it('n’émet aucun token vide quand un fragment final contient uniquement DONE_MARKER', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFakeStream(['Tout est noté.', DONE_MARKER])),
        generateSummary: vi
          .fn()
          .mockResolvedValueOnce(JSON.stringify({ fait: ['A'], blocages: [], prevu: ['B'] })),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const tokenEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'token' }> => event.type === 'token'
      )
      expect(tokenEvents).toEqual([{ type: 'token', text: 'Tout est noté.' }])
    })
  })

  describe('CA5 : Détection de DONE_MARKER, génération du récap et émission SSE summary', () => {
    it('n’appelle pas generateSummary et n’émet pas d’événement summary tant que DONE_MARKER est absent', async () => {
      const conversationHistory: Message[] = [{ role: 'user', content: 'Hier jai fait la config.' }]
      const emittedEvents: SseEvent[] = []
      const generateSummaryMock = vi.fn()
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFakeStream(['As-tu des blocages ?'])),
        generateSummary: generateSummaryMock,
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      expect(generateSummaryMock).not.toHaveBeenCalled()
      const summaryEvents = emittedEvents.filter((event) => event.type === 'summary')
      expect(summaryEvents).toEqual([])
    })

    it('déclenche la génération du récap avec SUMMARY_INSTRUCTION à la détection de DONE_MARKER et émet SSE summary', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier auth, bloqué sur CI, aujourd’hui standup.' },
      ]
      const expectedSummary: StandupSummary = {
        fait: ['Auth'],
        blocages: ['CI'],
        prevu: ['Standup'],
      }
      const emittedEvents: SseEvent[] = []
      const generateSummaryMock = vi
        .fn<(messages: LlmMessage[]) => Promise<string>>()
        .mockResolvedValueOnce(JSON.stringify(expectedSummary))
      const llmClient: StandupLlmClient = {
        streamChat: vi
          .fn()
          .mockReturnValueOnce(createFakeStream([`C’est noté.${DONE_MARKER}`])),
        generateSummary: generateSummaryMock,
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      expect(generateSummaryMock).toHaveBeenCalledTimes(1)
      const summaryMessages = generateSummaryMock.mock.calls[0]?.[0]
      expect(summaryMessages?.some((msg) => msg.content.includes(SUMMARY_INSTRUCTION))).toBe(true)
      const summaryEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'summary' }> => event.type === 'summary'
      )
      expect(summaryEvents).toEqual([{ type: 'summary', summary: expectedSummary }])
    })

    it('conserve les catégories vides en tableaux [] dans l’événement SSE summary', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier rien, aucun blocage, aujourd’hui tests.' },
      ]
      const summaryWithEmptyCategories: StandupSummary = {
        fait: [],
        blocages: [],
        prevu: ['Tests'],
      }
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi
          .fn()
          .mockReturnValueOnce(createFakeStream([`Merci.${DONE_MARKER}`])),
        generateSummary: vi
          .fn()
          .mockResolvedValueOnce(JSON.stringify(summaryWithEmptyCategories)),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const summaryEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'summary' }> => event.type === 'summary'
      )
      expect(summaryEvents).toEqual([{ type: 'summary', summary: summaryWithEmptyCategories }])
    })
  })
})

describe("2. L'enregistrement du standup du jour", () => {
  describe('CA1, CA8 : Lecture de l’état du jour en Europe/Paris scopée par utilisateur', () => {
    it('retourne { done: false, standup: null } quand aucun standup n’existe pour l’utilisateur ce jour-là', async () => {
      const findByUserAndJourMock = vi.fn().mockResolvedValueOnce(null)
      const standupRepo: StandupRepository = {
        ...createUnusedStandupRepo(),
        findByUserAndJour: findByUserAndJourMock,
      }
      const clock = () => new Date('2026-06-15T10:00:00.000Z')

      const todayResponse = await getTodayStandup('user-1', standupRepo, clock)

      expect(findByUserAndJourMock).toHaveBeenCalledWith('user-1', '2026-06-15')
      expect(todayResponse).toEqual({
        done: false,
        standup: null,
      })
    })

    it('retourne { done: true, standup } quand un standup existe déjà pour l’utilisateur ce jour-là', async () => {
      const existingStandup: Standup = {
        id: 'standup-1',
        jour: '2026-06-15',
        summary: {
          fait: ['Endpoint auth'],
          blocages: [],
          prevu: ['Endpoint standup'],
        },
      }
      const findByUserAndJourMock = vi.fn().mockResolvedValueOnce(existingStandup)
      const standupRepo: StandupRepository = {
        ...createUnusedStandupRepo(),
        findByUserAndJour: findByUserAndJourMock,
      }
      const clock = () => new Date('2026-06-15T10:00:00.000Z')

      const todayResponse = await getTodayStandup('user-1', standupRepo, clock)

      expect(findByUserAndJourMock).toHaveBeenCalledWith('user-1', '2026-06-15')
      expect(todayResponse).toEqual({
        done: true,
        standup: existingStandup,
      })
    })

    it('calcule aujourd’hui en Europe/Paris lors du passage de minuit (22h30 UTC été = lendemain Paris)', async () => {
      const findByUserAndJourMock = vi.fn().mockResolvedValueOnce(null)
      const standupRepo: StandupRepository = {
        ...createUnusedStandupRepo(),
        findByUserAndJour: findByUserAndJourMock,
      }
      const afterParisMidnightClock = () => new Date('2026-06-15T22:30:00.000Z')

      await getTodayStandup('user-42', standupRepo, afterParisMidnightClock)

      expect(findByUserAndJourMock).toHaveBeenCalledWith('user-42', '2026-06-16')
    })
  })

  describe('CA26, CA35 : Persistance directe du récap reçu daté en Europe/Paris sans appel LLM', () => {
    it('persiste exactement le récap reçu pour l’utilisateur et le jour Europe/Paris courant', async () => {
      const summaryToSave: StandupSummary = {
        fait: ['Corrigé CORS'],
        blocages: [],
        prevu: ['Livrer KOM-18'],
      }
      const savedStandup: Standup = {
        id: 'standup-99',
        jour: '2026-06-15',
        summary: summaryToSave,
      }
      const upsertMock = vi.fn().mockResolvedValueOnce(savedStandup)
      const standupRepo: StandupRepository = {
        ...createUnusedStandupRepo(),
        upsert: upsertMock,
      }
      const clock = () => new Date('2026-06-15T14:00:00.000Z')

      const persistedStandup = await saveTodayStandup('user-1', summaryToSave, standupRepo, clock)

      expect(upsertMock).toHaveBeenCalledWith('user-1', '2026-06-15', summaryToSave)
      expect(persistedStandup).toEqual(savedStandup)
    })

    it('date le standup au jour civil local Europe/Paris à 00h30 heure de Paris (22h30 UTC la veille)', async () => {
      const summaryToSave: StandupSummary = {
        fait: ['PR review'],
        blocages: [],
        prevu: ['Tests'],
      }
      const savedStandup: Standup = {
        id: 'standup-100',
        jour: '2026-06-16',
        summary: summaryToSave,
      }
      const upsertMock = vi.fn().mockResolvedValueOnce(savedStandup)
      const standupRepo: StandupRepository = {
        ...createUnusedStandupRepo(),
        upsert: upsertMock,
      }
      const afterParisMidnightClock = () => new Date('2026-06-15T22:30:00.000Z')

      const persistedStandup = await saveTodayStandup(
        'user-1',
        summaryToSave,
        standupRepo,
        afterParisMidnightClock
      )

      expect(upsertMock).toHaveBeenCalledWith('user-1', '2026-06-16', summaryToSave)
      expect(persistedStandup.jour).toBe('2026-06-16')
    })
  })
})

describe("4. Les erreurs du flux et l'accès", () => {
  describe('CA29 : Échec du récap après retry émettant SUMMARY_MALFORMED', () => {
    it('émet SSE error SUMMARY_MALFORMED et aucun summary si le récap reste invalide après 1 retry', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFakeStream([`C’est bon.${DONE_MARKER}`])),
        generateSummary: vi
          .fn()
          .mockResolvedValueOnce('pas du json')
          .mockResolvedValueOnce('{"fait": []}'),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const summaryEvents = emittedEvents.filter((event) => event.type === 'summary')
      const errorEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
      )
      expect(summaryEvents).toEqual([])
      expect(errorEvents).toEqual([
        {
          type: 'error',
          error: {
            code: 'SUMMARY_MALFORMED',
            message: expect.any(String),
          },
        },
      ])
      expect(errorEvents[0]?.error.message.trim().length ?? 0).toBeGreaterThan(0)
    })
  })

  describe('CA31, CA32 : Erreurs du provider LLM converties en événement SSE error', () => {
    it('émet LLM_QUOTA_EXCEEDED en SSE error sur erreur 429 pendant le streaming', async () => {
      const conversationHistory: Message[] = [{ role: 'user', content: 'Bonjour' }]
      const quotaError = Object.assign(new Error('429 Too Many Requests'), { status: 429 })
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFailingStream(['Bon'], quotaError)),
        generateSummary: vi.fn(),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const summaryEvents = emittedEvents.filter((event) => event.type === 'summary')
      const errorEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
      )
      expect(summaryEvents).toEqual([])
      expect(errorEvents).toEqual([
        {
          type: 'error',
          error: {
            code: 'LLM_QUOTA_EXCEEDED',
            message: expect.any(String),
          },
        },
      ])
      expect(errorEvents[0]?.error.message).not.toContain('Too Many Requests')
    })

    it.each([500, 503])(
      'émet LLM_UNAVAILABLE en SSE error sur erreur %i du provider pendant le streaming',
      async (providerStatus) => {
        const conversationHistory: Message[] = [{ role: 'user', content: 'Bonjour' }]
        const providerError = Object.assign(new Error('Upstream provider failure'), {
          status: providerStatus,
        })
        const emittedEvents: SseEvent[] = []
        const llmClient: StandupLlmClient = {
          streamChat: vi.fn().mockReturnValueOnce(createFailingStream([], providerError)),
          generateSummary: vi.fn(),
        }

        await streamStandupConversation(conversationHistory, llmClient, (event) => {
          emittedEvents.push(event)
        })

        const errorEvents = emittedEvents.filter(
          (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
        )
        expect(errorEvents).toEqual([
          {
            type: 'error',
            error: {
              code: 'LLM_UNAVAILABLE',
              message: expect.any(String),
            },
          },
        ])
        expect(errorEvents[0]?.error.message).not.toContain('Upstream provider failure')
      }
    )

    it.each([
      Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }),
      Object.assign(new Error('connect ETIMEDOUT 10.0.0.1:443'), { code: 'ETIMEDOUT' }),
    ])('émet LLM_UNAVAILABLE en SSE error sur timeout pendant le streaming (%o)', async (timeoutError) => {
      const conversationHistory: Message[] = [{ role: 'user', content: 'Bonjour' }]
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFailingStream(['Début '], timeoutError)),
        generateSummary: vi.fn(),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const errorEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
      )
      expect(errorEvents).toEqual([
        {
          type: 'error',
          error: {
            code: 'LLM_UNAVAILABLE',
            message: expect.any(String),
          },
        },
      ])
    })

    it('émet LLM_QUOTA_EXCEEDED en SSE error si un 429 survient pendant la génération du récap', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const quotaError = Object.assign(new Error('Rate limit reached'), { status: 429 })
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFakeStream([`Parfait.${DONE_MARKER}`])),
        generateSummary: vi.fn().mockRejectedValueOnce(quotaError),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const summaryEvents = emittedEvents.filter((event) => event.type === 'summary')
      const errorEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
      )
      expect(summaryEvents).toEqual([])
      expect(errorEvents).toEqual([
        {
          type: 'error',
          error: {
            code: 'LLM_QUOTA_EXCEEDED',
            message: expect.any(String),
          },
        },
      ])
    })

    it('émet LLM_UNAVAILABLE en SSE error si un 503 survient pendant la génération du récap', async () => {
      const conversationHistory: Message[] = [
        { role: 'user', content: 'Hier A, aucun blocage, aujourd’hui B.' },
      ]
      const unavailableError = Object.assign(new Error('Service Unavailable'), { status: 503 })
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFakeStream([`Parfait.${DONE_MARKER}`])),
        generateSummary: vi.fn().mockRejectedValueOnce(unavailableError),
      }

      await streamStandupConversation(conversationHistory, llmClient, (event) => {
        emittedEvents.push(event)
      })

      const summaryEvents = emittedEvents.filter((event) => event.type === 'summary')
      const errorEvents = emittedEvents.filter(
        (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
      )
      expect(summaryEvents).toEqual([])
      expect(errorEvents).toEqual([
        {
          type: 'error',
          error: {
            code: 'LLM_UNAVAILABLE',
            message: expect.any(String),
          },
        },
      ])
    })

    it('loggue côté serveur le code et le détail d’une erreur Groq SSE sans les exposer au client', async () => {
      const conversationHistory: Message[] = [{ role: 'user', content: 'Bonjour' }]
      const providerError = Object.assign(new Error('Groq upstream 503 trace'), { status: 503 })
      const emittedEvents: SseEvent[] = []
      const llmClient: StandupLlmClient = {
        streamChat: vi.fn().mockReturnValueOnce(createFailingStream([], providerError)),
        generateSummary: vi.fn(),
      }
      const errorLogSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      try {
        await streamStandupConversation(conversationHistory, llmClient, (event) => {
          emittedEvents.push(event)
        })

        expect(errorLogSpy).toHaveBeenCalledWith(
          '[standups] SSE error (LLM_UNAVAILABLE): Groq upstream 503 trace'
        )
        const errorEvents = emittedEvents.filter(
          (event): event is Extract<SseEvent, { type: 'error' }> => event.type === 'error'
        )
        expect(errorEvents).toEqual([
          {
            type: 'error',
            error: {
              code: 'LLM_UNAVAILABLE',
              message: expect.any(String),
            },
          },
        ])
        expect(errorEvents[0]?.error.message).not.toContain('Groq upstream 503 trace')
      } finally {
        errorLogSpy.mockRestore()
      }
    })
  })
})
