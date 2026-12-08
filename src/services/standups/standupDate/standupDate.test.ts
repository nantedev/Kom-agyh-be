import { describe, expect, it } from 'vitest'
import { getParisToday } from '@/services/standups/standupDate/standupDate.js'

describe("2. L'enregistrement du standup du jour", () => {
  describe('CA1, CA8, CA35 : Calcul du jour civil en Europe/Paris via horloge injectable', () => {
    it('retourne le jour suivant en été (UTC+2) quand il est 22h30 UTC (00h30 à Paris)', () => {
      const summerAfterMidnightUtc = () => new Date('2026-06-15T22:30:00.000Z')

      const parisJour = getParisToday(summerAfterMidnightUtc)

      expect(parisJour).toBe('2026-06-16')
    })

    it('retourne le même jour en été (UTC+2) quand il est 21h59 UTC (23h59 à Paris)', () => {
      const summerBeforeMidnightUtc = () => new Date('2026-06-15T21:59:59.000Z')

      const parisJour = getParisToday(summerBeforeMidnightUtc)

      expect(parisJour).toBe('2026-06-15')
    })

    it('retourne le jour suivant en hiver (UTC+1) quand il est 23h30 UTC (00h30 à Paris)', () => {
      const winterAfterMidnightUtc = () => new Date('2026-01-15T23:30:00.000Z')

      const parisJour = getParisToday(winterAfterMidnightUtc)

      expect(parisJour).toBe('2026-01-16')
    })

    it('retourne le même jour en hiver (UTC+1) quand il est 22h59 UTC (23h59 à Paris)', () => {
      const winterBeforeMidnightUtc = () => new Date('2026-01-15T22:59:59.000Z')

      const parisJour = getParisToday(winterBeforeMidnightUtc)

      expect(parisJour).toBe('2026-01-15')
    })

    it('formate la date en YYYY-MM-DD avec zéro initial pour les mois et jours à un chiffre', () => {
      const singleDigitDateUtc = () => new Date('2026-02-03T12:00:00.000Z')

      const parisJour = getParisToday(singleDigitDateUtc)

      expect(parisJour).toBe('2026-02-03')
    })
  })
})
