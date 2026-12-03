import type { CorsOptions } from 'cors'
import { config } from '@/config/index.js'

export const allowedOrigins = config.allowedOrigins

export const corsOptions: CorsOptions = {
  origin: allowedOrigins,
  credentials: true,
}
