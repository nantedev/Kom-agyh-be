import { Router } from 'express'
import {
  getTodayStandup,
  handleStandupConversation,
  saveTodayStandup,
} from '@/controllers/standupsController.js'
import { requireSession } from '@/middlewares/requireSession/requireSession.js'
import { validateBody } from '@/middlewares/validateBody.js'
import {
  validatePostConversation,
  validatePostStandup,
} from '@/services/standups/standupsValidation/standupsValidation.js'

export const standupsRoutes = Router()

standupsRoutes.get('/today', requireSession, getTodayStandup)
standupsRoutes.post('/', requireSession, validateBody(validatePostStandup), saveTodayStandup)
standupsRoutes.post(
  '/conversation',
  requireSession,
  validateBody(validatePostConversation),
  handleStandupConversation
)
