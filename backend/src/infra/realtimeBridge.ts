import type { SocketEvent, SocketPayloads } from '../shared/types.js'

export interface RealtimeBridge {
  publish<K extends SocketEvent>(event: K, data: SocketPayloads[K]): void
}

export const silentBridge: RealtimeBridge = { publish() {} }
