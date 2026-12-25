import type { IControl } from 'maplibre-gl'

/** The map button that switches between the flat map and the 3D view, under the zoom buttons. */
export class ViewControl implements IControl {
  private readonly element = document.createElement('div')
  private readonly button = document.createElement('button')

  constructor(onClick: () => void) {
    this.element.className = 'maplibregl-ctrl maplibregl-ctrl-group view-control'
    this.button.type = 'button'
    this.button.textContent = '3D'
    this.button.addEventListener('click', onClick)
    this.element.append(this.button)
    this.show(false, false)
  }

  /** `available`: whether the plan has a forecast to stand up; `tilted`: whether the map shows it so. */
  show(available: boolean, tilted: boolean): void {
    this.element.hidden = !available
    this.button.setAttribute('aria-pressed', String(tilted))
    this.button.setAttribute('aria-label', '3D view')
    this.button.title = tilted ? 'Back to the flat map' : 'Show the risk in 3D'
  }

  onAdd(): HTMLElement {
    return this.element
  }

  onRemove(): void {
    this.element.remove()
  }
}

const CORNERS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>'

/** The map button that brings every route back into view. */
export class FitControl implements IControl {
  private readonly element = document.createElement('div')

  constructor(onClick: () => void) {
    this.element.className = 'maplibregl-ctrl maplibregl-ctrl-group fit-control'
    const button = document.createElement('button')
    button.type = 'button'
    button.title = 'Show the whole trip'
    button.setAttribute('aria-label', 'Show the whole trip')
    button.innerHTML = CORNERS
    button.addEventListener('click', onClick)
    this.element.append(button)
    this.show(false)
  }

  show(available: boolean): void {
    this.element.hidden = !available
  }

  onAdd(): HTMLElement {
    return this.element
  }

  onRemove(): void {
    this.element.remove()
  }
}
