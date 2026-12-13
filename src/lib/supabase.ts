import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(url && anonKey)

if (!isSupabaseConfigured) {
  console.warn(
    '[nightfall] Supabase env vars missing. Copy .env.example to .env and add your project URL and anon key.',
  )
}

export const supabase = isSupabaseConfigured ? createClient(url!, anonKey!) : null
