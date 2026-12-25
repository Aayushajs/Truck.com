/** Requests to open a checkpoint's card on the map, from the strips and the checkpoint table. Kept
 * outside React state, like the slider's hour: asking twice for the same checkpoint must open it twice. */
export interface CheckpointRequest {
  route: number // index in the plan
  index: number // the checkpoint's index on the route
  from: HTMLElement | null // where focus returns when the card closes
}

export interface CheckpointRequests {
  ask: (request: CheckpointRequest) => void
  subscribe: (listener: (request: CheckpointRequest) => void) => () => void
}

export function createCheckpointRequests(): CheckpointRequests {
  const listeners = new Set<(request: CheckpointRequest) => void>()
  return {
    ask: request => {
      for (const listener of listeners) listener(request)
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
