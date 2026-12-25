import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type HourSignal, makeHourSignal } from '../core/hourSignal'
import { makeGrid } from '../testing/samples'
import { ForecastScrubber, PLAY_STEP_MS, RIDE_STEP_MS } from './ForecastScrubber'

const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast hour' })
const shown = (selector: string) => document.querySelector(selector)?.textContent

