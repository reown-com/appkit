// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import '../src/composites/wui-select/index.js'
import type { WuiSelect } from '../src/composites/wui-select/index.js'

// -- Helpers ------------------------------------------------------------------
async function render(label?: string) {
  const element = document.createElement('wui-select') as WuiSelect
  element.imageSrc = 'https://example.com/network.png'
  if (label) {
    element.label = label
  }
  document.body.appendChild(element)
  await element.updateComplete

  return element
}

// -- Tests --------------------------------------------------------------------
describe('wui-select', () => {
  it('forwards label to the inner button as its accessible name', async () => {
    const element = await render('Select network, Ethereum')
    const button = element.shadowRoot?.querySelector('button')

    expect(button?.getAttribute('aria-label')).toBe('Select network, Ethereum')
  })

  it('renders no aria-label when no label is given', async () => {
    const element = await render()
    const button = element.shadowRoot?.querySelector('button')

    expect(button?.hasAttribute('aria-label')).toBe(false)
  })
})
