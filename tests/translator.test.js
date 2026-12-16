import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiConfigError, normalizeConfig, translateCropVision, translateText } from '../src/services/translator'

afterEach(() => vi.unstubAllGlobals())

describe('TC-32 provider terjemahan', () => {
  it('memvalidasi konfigurasi tiap provider', () => {
    expect(apiConfigError({ provider: 'gemini', apiKey: '' })).toMatch(/Gemini/)
    expect(apiConfigError({ provider: 'openai', apiKey: '' })).toMatch(/OpenAI/)
    expect(apiConfigError({ provider: 'custom', baseUrl: '', model: 'model' })).toMatch(/Base URL/)
    expect(apiConfigError({ provider: 'custom', baseUrl: 'http://localhost:1234/v1', model: '' })).toMatch(/Model/)
    expect(apiConfigError({ provider: 'custom', baseUrl: 'http://localhost:1234/v1', model: 'model' })).toBe('')
  })

  it('mengisi default model dan base URL bawaan', () => {
    expect(normalizeConfig({ provider: 'openai', apiKey: 'k' })).toMatchObject({
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    })
    expect(normalizeConfig({ provider: 'custom', baseUrl: 'http://localhost:1234/v1/', model: 'llava' })).toMatchObject({
      baseUrl: 'http://localhost:1234/v1',
      model: 'llava',
    })
  })

  it('mengirim chat completions ke provider custom tanpa API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'HALO' } }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await translateText({ provider: 'custom', baseUrl: 'http://localhost:1234/v1', model: 'llava', apiKey: '' }, 'halo', 'Terjemahkan')
    expect(result).toBe('HALO')
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:1234/v1/chat/completions')
    expect(options.headers.Authorization).toBeUndefined()
    expect(JSON.parse(options.body).model).toBe('llava')
  })

  it('membaca JSON terjemahan dari respons vision OpenAI-compatible', async () => {
    const content = JSON.stringify({ original: 'こんにちは', translated: 'Halo' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    }))
    const result = await translateCropVision({ provider: 'openai', apiKey: 'k' }, 'data:image/jpeg;base64,AAA', 'Terjemahkan')
    expect(result).toEqual({ original: 'こんにちは', translated: 'Halo' })
  })
})
