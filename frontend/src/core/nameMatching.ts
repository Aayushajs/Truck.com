import type { PlaceOption } from '../services/placeSearch'

/* The server's rule, word for word (backend/weather_routing/places/city_suggestions.py, name_starts_with), so the
   list narrows between two answers exactly as the next answer will. */

/** Abbreviations read as their words in a city's own name (not after its comma, where MT is Montana). */
const SHORT_FORMS: Record<string, string> = { st: 'saint', ste: 'sainte', ft: 'fort', mt: 'mount' }
const QUOTE_MARKS = /['’‘ʼʻ`]/g // dropped, so "O'Fallon", "O’Fallon" and "OFallon" compare equal

const unabbreviate = (words: string[]) => words.map(word => SHORT_FORMS[word] ?? word)

/** Lower-case words without accents, apostrophes or other punctuation; "d.c." is "dc". */
function wordList(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(QUOTE_MARKS, '')
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** Whether what was typed is the start of the place's name, or of another way to write it. */
export function matchesInput(place: PlaceOption, typed: string): boolean {
  return [place.name, ...place.also].some(name => beginsWithInput(name, typed))
}

/** Whether a place name starts with what was typed, ignoring case, accents and punctuation ("D.C."
 * is "DC"; an apostrophe may be left out or typed as a space), and reading "St.", "Ste.", "Ft." and
 * "Mt." in the city's name as words. The last typed word may be unfinished, so it also counts as typed
 * ("St" may become "Sterling"). A typed comma ends a part of the name: "Denver, C" is Denver in a
 * state starting with C, so not Denver City, TX; without a comma, "Chicago IL" works too. */
export function beginsWithInput(name: string, typed: string): boolean {
  const spaced = name.replace(QUOTE_MARKS, ' ')
  return nameBegins(name, typed) || (spaced !== name && nameBegins(spaced, typed))
}

function nameBegins(name: string, typed: string): boolean {
  const [city, ...rest] = name.split(',').map(wordList)
  const parts = [unabbreviate(city), ...rest]
  if (!typed.includes(',')) return beginsWith(parts.flat().join(' '), wordList(typed), true)
  const [first, ...done] = typed.split(',').map(wordList)
  const last = done.pop()!
  if (1 + done.length >= parts.length || unabbreviate(first).join(' ') !== parts[0].join(' ')) return false
  if (done.some((part, i) => part.join(' ') !== parts[1 + i].join(' '))) return false
  return last.length === 0 || beginsWith(parts[1 + done.length].join(' '), last, false)
}

function beginsWith(full: string, typed: string[], expandTyped: boolean): boolean {
  if (typed.length === 0) return false
  if (!expandTyped) return full.startsWith(typed.join(' '))
  const expanded = unabbreviate(typed).join(' ')
  const typedText = [...unabbreviate(typed.slice(0, -1)), typed[typed.length - 1]].join(' ')
  return full.startsWith(expanded) || full.startsWith(typedText)
}
