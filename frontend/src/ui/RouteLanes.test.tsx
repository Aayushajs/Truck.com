import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createCheckpointRequests } from '../core/checkpointRequests'
import { makeCheckpoint, makePlan, makeRoute } from '../testing/samples'
import { RouteLanes } from './RouteLanes'

function lanes(routes: ReturnType<typeof makeRoute>[], pinned: string | null = null) {
  const p = makePlan(routes)
  const onPin = vi.fn()
  const onPoint = vi.fn()
  const asked = vi.fn()
  const requests = createCheckpointRequests()
  requests.subscribe(asked)
  render(
    <RouteLanes plan={p} spotlight={pinned ?? p.recommendation.route_id} pinned={pinned} hour={null} requests={requests} onPoint={onPoint} onPin={onPin} />,
  )
  const buttons = screen.getAllByRole('button')
  return { onPin, onPoint, asked, buttons, rows: buttons.map(button => button.closest('li')!) }
}

const two = () => [makeRoute('B', { rank: 1 }), makeRoute('A', { rank: 2, average: 0.1 })]

