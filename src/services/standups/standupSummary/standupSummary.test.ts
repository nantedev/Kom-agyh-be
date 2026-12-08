import { describe, expect, it, vi } from 'vitest'
import { SUMMARY_INSTRUCTION } from '@/services/standups/standupPrompts.js'
import {
  generateSummaryWithRetry,
  type LlmMessage,
} from '@/services/standups/standupSummary/standupSummary.js'

describe("4. Les erreurs du flux et l'accès", () => {
  describe('CA29 : generateSummaryWithRetry valide, retente 1 fois et échoue en SUMMARY_MALFORMED', () => {
    it('parse et retourne le StandupSummary dès le 1er essai quand le JSON est conforme', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Hier jai migré auth, aucun blocage, aujourdhui tests.' },
      ]
      const validJson = JSON.stringify({
        fait: ['Migré auth'],
        blocages: [],
        prevu: ['Tests'],
      })
      const generateSummaryMock = vi
        .fn<(messages: LlmMessage[]) => Promise<string>>()
        .mockResolvedValueOnce(validJson)

      const parsedSummary = await generateSummaryWithRetry(conversation, {
        generateSummary: generateSummaryMock,
      })

      expect(generateSummaryMock).toHaveBeenCalledTimes(1)
      const firstCallMessages = generateSummaryMock.mock.calls[0]?.[0]
      expect(firstCallMessages?.some((msg) => msg.content.includes(SUMMARY_INSTRUCTION))).toBe(true)
      expect(parsedSummary).toEqual({
        fait: ['Migré auth'],
        blocages: [],
        prevu: ['Tests'],
      })
    })

    it('conserve toutes les catégories vides en tableaux []', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Rien fait, rien bloqué, rien prévu.' },
      ]
      const jsonWithEmptyCategories = '{"fait":[],"blocages":[],"prevu":[]}'
      const generateSummaryMock = vi.fn().mockResolvedValueOnce(jsonWithEmptyCategories)

      const parsedSummary = await generateSummaryWithRetry(conversation, {
        generateSummary: generateSummaryMock,
      })

      expect(parsedSummary).toEqual({
        fait: [],
        blocages: [],
        prevu: [],
      })
    })

    it('retente 1 fois quand le 1er JSON est cassé et retourne le résumé valide du 2e essai', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Hier jai fini le login, pas de blocage, aujourd’hui SSE.' },
      ]
      const brokenJson = 'Voici le résumé : {"fait": ["Fini le login"'
      const validJson = JSON.stringify({
        fait: ['Fini le login'],
        blocages: [],
        prevu: ['SSE'],
      })
      const generateSummaryMock = vi
        .fn()
        .mockResolvedValueOnce(brokenJson)
        .mockResolvedValueOnce(validJson)

      const retriedSummary = await generateSummaryWithRetry(conversation, {
        generateSummary: generateSummaryMock,
      })

      expect(generateSummaryMock).toHaveBeenCalledTimes(2)
      expect(retriedSummary).toEqual({
        fait: ['Fini le login'],
        blocages: [],
        prevu: ['SSE'],
      })
    })

    it('retente 1 fois quand une catégorie manque au 1er essai et retourne le résumé valide du 2e essai', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Hier jai fini KOM-12, aucun blocage, aujourd’hui KOM-18.' },
      ]
      const incompleteJson = '{"fait": ["Fini KOM-12"], "blocages": []}'
      const validJson = JSON.stringify({
        fait: ['Fini KOM-12'],
        blocages: [],
        prevu: ['KOM-18'],
      })
      const generateSummaryMock = vi
        .fn()
        .mockResolvedValueOnce(incompleteJson)
        .mockResolvedValueOnce(validJson)

      const retriedSummary = await generateSummaryWithRetry(conversation, {
        generateSummary: generateSummaryMock,
      })

      expect(generateSummaryMock).toHaveBeenCalledTimes(2)
      expect(retriedSummary).toEqual({
        fait: ['Fini KOM-12'],
        blocages: [],
        prevu: ['KOM-18'],
      })
    })

    it('échoue avec SUMMARY_MALFORMED après 1 seul retry (2 appels max) si la 2e sortie est aussi du JSON cassé', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Hier jai travaillé sur le backend.' },
      ]
      const generateSummaryMock = vi
        .fn()
        .mockResolvedValueOnce('pas du json')
        .mockResolvedValueOnce('{cassé')

      await expect(
        generateSummaryWithRetry(conversation, {
          generateSummary: generateSummaryMock,
        })
      ).rejects.toMatchObject({
        code: 'SUMMARY_MALFORMED',
        message: expect.any(String),
      })

      expect(generateSummaryMock).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['{"fait": ["A"], "blocages": []}', '{"fait": "A", "blocages": [], "prevu": []}'],
      ['{"fait": [42], "blocages": [], "prevu": []}', '{"fait": [], "blocages": null, "prevu": []}'],
    ])(
      'échoue avec SUMMARY_MALFORMED après 1 seul retry si la 2e sortie reste malformée (%s -> %s)',
      async (firstInvalidOutput, secondInvalidOutput) => {
        const conversation: LlmMessage[] = [
          { role: 'user', content: 'Hier jai fait la revue.' },
        ]
        const generateSummaryMock = vi
          .fn()
          .mockResolvedValueOnce(firstInvalidOutput)
          .mockResolvedValueOnce(secondInvalidOutput)

        await expect(
          generateSummaryWithRetry(conversation, {
            generateSummary: generateSummaryMock,
          })
        ).rejects.toMatchObject({
          code: 'SUMMARY_MALFORMED',
          message: expect.any(String),
        })

        expect(generateSummaryMock).toHaveBeenCalledTimes(2)
      }
    )

    it('propage une erreur provider (ex. 429) sans la convertir en SUMMARY_MALFORMED ni déclencher de retry format', async () => {
      const conversation: LlmMessage[] = [
        { role: 'user', content: 'Hier jai fait la revue.' },
      ]
      const quotaError = Object.assign(new Error('Rate limit reached'), { status: 429 })
      const generateSummaryMock = vi.fn().mockRejectedValueOnce(quotaError)

      await expect(
        generateSummaryWithRetry(conversation, {
          generateSummary: generateSummaryMock,
        })
      ).rejects.toBe(quotaError)

      expect(generateSummaryMock).toHaveBeenCalledTimes(1)
    })
  })
})
