import * as z from 'zod'
import type { PostConversationBody, PostStandupBody, StandupSummary } from '@/types/apiContract.js'
import type { ValidationResult } from '@/types/validation.js'

export type { ValidationResult }

const messageSchema = z.object(
  {
    role: z.enum(['user', 'assistant'], {
      error: 'Le rôle du message est invalide',
    }),
    content: z
      .string({ error: 'Le message est requis' })
      .refine((value) => value.trim().length > 0, 'Le message ne peut pas être vide'),
  },
  { error: 'Le message est invalide' }
)

const postConversationSchema = z.object(
  {
    messages: z
      .array(messageSchema, { error: 'La liste de messages est requise' })
      .min(1, 'Au moins un message est requis'),
  },
  { error: 'Les données envoyées sont invalides' }
)

export const standupSummarySchema: z.ZodType<StandupSummary> = z.object(
  {
    fait: z.array(z.string({ error: 'Les éléments faits doivent être des chaînes' }), {
      error: 'La catégorie fait est requise',
    }),
    blocages: z.array(z.string({ error: 'Les blocages doivent être des chaînes' }), {
      error: 'La catégorie blocages est requise',
    }),
    prevu: z.array(z.string({ error: 'Les éléments prévus doivent être des chaînes' }), {
      error: 'La catégorie prevu est requise',
    }),
  },
  { error: 'Le résumé du standup est invalide' }
)

const postStandupSchema = z.object(
  {
    summary: standupSummarySchema,
  },
  { error: 'Les données envoyées sont invalides' }
)

const toValidationError = (issues: z.core.$ZodIssue[]): ValidationResult<never> => ({
  success: false,
  error: {
    code: 'VALIDATION_ERROR',
    message: issues[0]?.message ?? 'Les données envoyées sont invalides',
  },
})

export const validatePostConversation = (
  input: unknown
): ValidationResult<PostConversationBody> => {
  const parsed = postConversationSchema.safeParse(input)

  if (!parsed.success) {
    return toValidationError(parsed.error.issues)
  }

  return {
    success: true,
    data: parsed.data,
  }
}

export const validatePostStandup = (input: unknown): ValidationResult<PostStandupBody> => {
  const parsed = postStandupSchema.safeParse(input)

  if (!parsed.success) {
    return toValidationError(parsed.error.issues)
  }

  return {
    success: true,
    data: parsed.data,
  }
}
