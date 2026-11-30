import { LocalRepository } from './localRepo'
import type { CloudRepository } from './repository'
import { SupabaseRepository } from './supabaseRepo'

let singleton: CloudRepository | null = null

export function getRepository(): CloudRepository {
  if (singleton) return singleton
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (url && anonKey) {
    singleton = new SupabaseRepository(url, anonKey)
  } else {
    singleton = new LocalRepository()
  }
  return singleton
}

export * from './repository'
