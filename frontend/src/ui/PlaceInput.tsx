import { type ChangeEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { type PlaceOption, searchPlaces } from '../services/placeSearch'
import { matchesInput } from '../core/nameMatching'

export const SEARCH_DELAY_MS = 350 // a pause in typing this long asks for suggestions
export const SEARCH_AFTER_CHARS = 3

interface Props {
  id: string
  name: string
  className: string
  placeholder: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  value: string
  onChange: (value: string) => void
}

