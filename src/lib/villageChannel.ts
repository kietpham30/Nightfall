import { supabase } from './supabase'

export type VillagePositionMessage = {
  user_id: string
  x: number
  z: number
  yaw: number
}

export function openVillageChannel(
  roomCode: string,
  userId: string,
  onPosition: (message: VillagePositionMessage) => void,
) {
  if (!supabase) return null
  const channel = supabase.channel(`village:${roomCode}`, {
    config: { broadcast: { self: false } },
  })

  channel.on('broadcast', { event: 'pos' }, (message) => {
    const payload = message.payload as Partial<VillagePositionMessage> | null
    if (!payload || typeof payload.user_id !== 'string') return
    if (
      ![payload.x, payload.z, payload.yaw].every(
        (value) => typeof value === 'number' && Number.isFinite(value),
      )
    ) {
      return
    }
    onPosition({
      user_id: payload.user_id,
      x: payload.x as number,
      z: payload.z as number,
      yaw: payload.yaw as number,
    })
  })

  channel.subscribe()

  return {
    send(x: number, z: number, yaw: number) {
      void channel.send({
        type: 'broadcast',
        event: 'pos',
        payload: { user_id: userId, x, z, yaw },
      })
    },
    close() {
      void supabase?.removeChannel(channel)
    },
  }
}