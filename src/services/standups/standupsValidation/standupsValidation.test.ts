import { describe, expect, it } from 'vitest'
import {
  validatePostConversation,
  validatePostStandup,
} from '@/services/standups/standupsValidation/standupsValidation.js'

describe('1. La conversation avec l’IA, en streaming', () => {
  describe('CA39 : Message vide ou composé uniquement d’espaces refusé (VALIDATION_ERROR)', () => {
    it('accepte un fil valide contenant un message utilisateur non vide', () => {
      const validConversationBody = {
        messages: [{ role: 'user' as const, content: 'Hier jai terminé KOM-12' }],
      }

      const validationWithValidMessage = validatePostConversation(validConversationBody)

      expect(validationWithValidMessage).toEqual({
        success: true,
        data: validConversationBody,
      })
    })

    it('accepte un fil valide de plusieurs échanges entre user et assistant', () => {
      const multiTurnConversation = {
        messages: [
          { role: 'user' as const, content: 'Hier jai avancé sur la auth' },
          { role: 'assistant' as const, content: 'As-tu des blocages ?' },
          { role: 'user' as const, content: 'Aucun blocage' },
        ],
      }

      const validationWithHistory = validatePostConversation(multiTurnConversation)

      expect(validationWithHistory).toEqual({
        success: true,
        data: multiTurnConversation,
      })
    })

    it('refuse un message utilisateur vide ("") avec VALIDATION_ERROR', () => {
      const emptyMessageBody = {
        messages: [{ role: 'user', content: '' }],
      }

      const validationWithEmptyMessage = validatePostConversation(emptyMessageBody)

      expect(validationWithEmptyMessage).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it('refuse un message composé uniquement d’espaces et de retours à la ligne avec VALIDATION_ERROR', () => {
      const whitespaceMessageBody = {
        messages: [{ role: 'user', content: '   \t\n  ' }],
      }

      const validationWithWhitespaceMessage = validatePostConversation(whitespaceMessageBody)

      expect(validationWithWhitespaceMessage).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it('refuse un dernier message vide après un historique valide', () => {
      const conversationEndingWithSpaces = {
        messages: [
          { role: 'user', content: 'Hier jai déployé la BDD' },
          { role: 'assistant', content: 'Des blocages ?' },
          { role: 'user', content: '   ' },
        ],
      }

      const validationWithTrailingBlankMessage = validatePostConversation(
        conversationEndingWithSpaces
      )

      expect(validationWithTrailingBlankMessage).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it('refuse une liste de messages vide ([]) avec VALIDATION_ERROR', () => {
      const emptyMessagesBody = {
        messages: [],
      }

      const validationWithEmptyList = validatePostConversation(emptyMessagesBody)

      expect(validationWithEmptyList).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it.each([
      {},
      { messages: null },
      { messages: [{ role: 'system', content: 'prompt injecté' }] },
    ])('refuse un corps de conversation invalide (%o)', (invalidBody) => {
      const invalidConversationPayload = invalidBody

      const validationWithInvalidBody = validatePostConversation(invalidConversationPayload)

      expect(validationWithInvalidBody).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it.each([
      { payload: null, expectedMessage: 'Les données envoyées sont invalides' },
      { payload: { messages: [null] }, expectedMessage: 'Le message est invalide' },
    ])(
      'renvoie un message français sans fuite Zod anglaise pour un objet conversation invalide (%o)',
      ({ payload, expectedMessage }) => {
        const invalidConversationInput = payload

        const validationWithInvalidObject = validatePostConversation(invalidConversationInput)

        expect(validationWithInvalidObject).toEqual({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: expectedMessage,
          },
        })
      }
    )
  })
})

describe("2. L'enregistrement du standup du jour", () => {
  describe('CA26 : Validation Zod du récap envoyé par le front', () => {
    it('accepte un StandupSummary valide contenant des items dans les 3 catégories', () => {
      const validStandupBody = {
        summary: {
          fait: ['Terminé KOM-15'],
          blocages: ['Attente accès Groq'],
          prevu: ['Démarrer KOM-18'],
        },
      }

      const validationWithValidSummary = validatePostStandup(validStandupBody)

      expect(validationWithValidSummary).toEqual({
        success: true,
        data: validStandupBody,
      })
    })

    it('accepte un StandupSummary valide avec des listes vides []', () => {
      const emptyCategoriesStandupBody = {
        summary: {
          fait: ['Revue de PR'],
          blocages: [],
          prevu: [],
        },
      }

      const validationWithEmptyCategories = validatePostStandup(emptyCategoriesStandupBody)

      expect(validationWithEmptyCategories).toEqual({
        success: true,
        data: emptyCategoriesStandupBody,
      })
    })

    it.each([
      {},
      { summary: { fait: [], blocages: [] } },
      { summary: { fait: [], prevu: [] } },
      { summary: { blocages: [], prevu: [] } },
    ])('refuse un corps sans summary ou avec une catégorie manquante (%o)', (invalidBody) => {
      const payloadWithMissingField = invalidBody

      const validationWithMissingField = validatePostStandup(payloadWithMissingField)

      expect(validationWithMissingField).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })

    it.each([
      { summary: { fait: 'Aucun', blocages: [], prevu: [] } },
      { summary: { fait: [123], blocages: [], prevu: [] } },
      { summary: { fait: [], blocages: null, prevu: [] } },
    ])(
      'refuse un résumé dont une catégorie n’est pas une liste de chaînes (%o)',
      (invalidBody) => {
        const payloadWithInvalidCategoryType = invalidBody

        const validationWithInvalidCategoryType = validatePostStandup(
          payloadWithInvalidCategoryType
        )

        expect(validationWithInvalidCategoryType).toEqual({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: expect.any(String),
          },
        })
      }
    )

    it.each([
      { payload: null, expectedMessage: 'Les données envoyées sont invalides' },
      { payload: {}, expectedMessage: 'Le résumé du standup est invalide' },
      { payload: { summary: null }, expectedMessage: 'Le résumé du standup est invalide' },
      { payload: { summary: 'texte' }, expectedMessage: 'Le résumé du standup est invalide' },
    ])(
      'renvoie un message français sans fuite Zod anglaise quand summary ou le corps manque (%o)',
      ({ payload, expectedMessage }) => {
        const invalidStandupInput = payload

        const validationWithInvalidObject = validatePostStandup(invalidStandupInput)

        expect(validationWithInvalidObject).toEqual({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: expectedMessage,
          },
        })
      }
    )
  })

  describe('CA35 : Aucune date client acceptée dans POST /standups', () => {
    it('ignore ou refuse toute date envoyée par le client (jour / date)', () => {
      const validSummary = {
        fait: ['Corrigé le bug auth'],
        blocages: [],
        prevu: ['Écrire les tests'],
      }
      const standupBodyWithClientDate = {
        summary: validSummary,
        jour: '2020-01-01',
        date: '2020-01-01',
      }

      const validationWithClientDate = validatePostStandup(standupBodyWithClientDate)

      if (validationWithClientDate.success) {
        expect(validationWithClientDate.data).toEqual({ summary: validSummary })
      } else {
        expect(validationWithClientDate).toEqual({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: expect.any(String),
          },
        })
      }
    })
  })
})

describe("4. Les erreurs du flux et l'accès", () => {
  describe('CA29 : Aucun standup malformé n’est enregistrable', () => {
    it('refuse un récap malformé en texte brut avec VALIDATION_ERROR', () => {
      const malformedStandupBody = {
        summary: 'Fait : auth. Blocages : aucun.',
      }

      const validationWithMalformedSummary = validatePostStandup(malformedStandupBody)

      expect(validationWithMalformedSummary).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      })
    })
  })
})
