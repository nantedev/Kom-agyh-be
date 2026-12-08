try {
  process.loadEnvFile()
} catch {
  // Pas de fichier .env (variables injectées par l'environnement en prod ou CI).
}

const port = Number(process.env.PORT) || 3000
const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:5173']

const parseAllowedOrigins = (rawOrigins: string | undefined): string[] => {
  if (!rawOrigins) {
    return DEFAULT_ALLOWED_ORIGINS
  }

  const origins = rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)

  return origins.length > 0 ? origins : DEFAULT_ALLOWED_ORIGINS
}

export const config = {
  port,
  betterAuthUrl: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
  betterAuthSecret: process.env.BETTER_AUTH_SECRET,
  allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
  groqApiKey: process.env.GROQ_API_KEY,
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
}
