import type { NextFunction, Request, Response } from 'express'
import { groqRepository } from '@/repositories/groqRepository.js'
import { standupsRepository } from '@/repositories/standupsRepository.js'
import {
  getTodayStandup as getTodayStandupService,
  saveTodayStandup as saveTodayStandupService,
  streamStandupConversation,
} from '@/services/standups/standupsService/standupsService.js'
import type { PostConversationBody, PostStandupBody, Session, SseEvent } from '@/types/apiContract.js'

const getSessionUserId = (res: Response): string => {
  const session = res.locals.session as NonNullable<Session>

  return session.user.id
}

export const getTodayStandup = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getSessionUserId(res)
    const todayResponse = await getTodayStandupService(userId, standupsRepository)

    res.status(200).json(todayResponse)
  } catch (error) {
    next(error)
  }
}

export const saveTodayStandup = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getSessionUserId(res)
    const { summary } = res.locals.body as PostStandupBody
    const standup = await saveTodayStandupService(userId, summary, standupsRepository)

    res.status(200).json(standup)
  } catch (error) {
    next(error)
  }
}

export const handleStandupConversation = async (
  _req: Request,
  res: Response
): Promise<void> => {
  const { messages } = res.locals.body as PostConversationBody
  const abortController = new AbortController()

  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort()
    }
  })

  res.status(200)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const writeEvent = (event: SseEvent): void => {
    if (res.writableEnded || abortController.signal.aborted) {
      return
    }

    res.write(`data: ${JSON.stringify(event)}\n\n`)
  }

  try {
    await streamStandupConversation(messages, groqRepository, writeEvent, {
      signal: abortController.signal,
    })
  } catch (error) {
    const errorDetail = error instanceof Error ? error.message : 'Unexpected SSE error'
    console.error(`[standups] Unexpected SSE error: ${errorDetail}`)

    writeEvent({
      type: 'error',
      error: {
        code: 'LLM_UNAVAILABLE',
        message: 'Le service IA est momentanément indisponible. Réessaie plus tard.',
      },
    })
  } finally {
    if (!res.writableEnded) {
      res.end()
    }
  }
}
