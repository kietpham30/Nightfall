import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export type Profile = {
  id: string
  username: string
  avatar: string
  character: string
  level: number
  xp: number
  games_played: number
  games_won: number
}

type AuthState = {
  session: Session | null
  user: User | null
  profile: Profile | null
  ready: boolean
  init: () => Promise<void>
  loadProfile: () => Promise<void>
  signOut: () => Promise<void>
}

let initialized = false

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  profile: null,
  ready: false,

  init: async () => {
    if (!supabase) {
      set({ ready: true })
      return
    }
    if (initialized) return
    initialized = true

    const { data } = await supabase.auth.getSession()
    set({ session: data.session, user: data.session?.user ?? null, ready: true })
    if (data.session) void get().loadProfile()

    supabase.auth.onAuthStateChange((_event, session) => {
      set({ session, user: session?.user ?? null })
      if (session) {
        void get().loadProfile()
      } else {
        set({ profile: null })
      }
    })
  },

  loadProfile: async () => {
    if (!supabase) return
    const userId = get().session?.user.id
    if (!userId) return
    const { data } = await supabase
      .from('profiles')
      .select('id, username, avatar, character, level, xp, games_played, games_won')
      .eq('id', userId)
      .single()
    if (data) set({ profile: data })
  },

  signOut: async () => {
    await supabase?.auth.signOut()
  },
}))
