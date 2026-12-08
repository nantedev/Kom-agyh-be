import { prisma } from '@/repositories/prisma.js'
import type { StandupRepository } from '@/services/standups/standupsService/standupsService.js'
import type { Jour, Standup, StandupSummary } from '@/types/apiContract.js'

// @db.Date attend un Date à minuit UTC pour stocker et requêter le jour civil sans décalage.
const toDbDate = (jour: Jour): Date => new Date(`${jour}T00:00:00.000Z`)

const toStandup = (row: {
  id: string
  jour: Date
  fait: string[]
  blocages: string[]
  prevu: string[]
}): Standup => ({
  id: row.id,
  jour: row.jour.toISOString().slice(0, 10),
  summary: {
    fait: row.fait,
    blocages: row.blocages,
    prevu: row.prevu,
  },
})

export class PrismaStandupRepository implements StandupRepository {
  async findByUserAndJour(userId: string, jour: Jour): Promise<Standup | null> {
    const row = await prisma.standup.findUnique({
      where: {
        userId_jour: {
          userId,
          jour: toDbDate(jour),
        },
      },
    })

    return row ? toStandup(row) : null
  }

  async upsert(userId: string, jour: Jour, summary: StandupSummary): Promise<Standup> {
    const row = await prisma.standup.upsert({
      where: {
        userId_jour: {
          userId,
          jour: toDbDate(jour),
        },
      },
      create: {
        userId,
        jour: toDbDate(jour),
        fait: summary.fait,
        blocages: summary.blocages,
        prevu: summary.prevu,
      },
      update: {
        fait: summary.fait,
        blocages: summary.blocages,
        prevu: summary.prevu,
      },
    })

    return toStandup(row)
  }
}

export const standupsRepository = new PrismaStandupRepository()
