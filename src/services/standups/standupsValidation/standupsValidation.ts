import type { PostConversationBody, PostStandupBody } from '@/types/apiContract.js'
import type { ValidationResult } from '@/types/validation.js'

export type { ValidationResult }

const UNIMPLEMENTED_VALIDATION_ERROR: ValidationResult<never> = {
  success: false,
  error: {
    code: 'INTERNAL_ERROR',
    message: 'Validation standup non implémentée',
  },
}

export const validatePostConversation = (
  _input: unknown
): ValidationResult<PostConversationBody> => UNIMPLEMENTED_VALIDATION_ERROR

export const validatePostStandup = (
  _input: unknown
): ValidationResult<PostStandupBody> => UNIMPLEMENTED_VALIDATION_ERROR
