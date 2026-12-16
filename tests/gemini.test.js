import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchWithTimeout } from '../src/services/gemini'

afterEach(() => vi.unstubAllGlobals())

describe('TC-31 timeout permintaan Gemini', () => {
  it('mengirim signal dan mengembalikan response bila berhasil', async () => {
    const response = { ok: true }
    const fetchMock = vi.fn().mockResolvedValue(response)
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchWithTimeout('https://example.test', { method: 'POST' }, 1000)).resolves.toBe(response)
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('melempar error timeout saat permintaan menggantung', async () => {
    vi.stubGlobal('fetch', (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    await expect(fetchWithTimeout('https://example.test', {}, 20)).rejects.toMatchObject({ code: 'timeout' })
  })
})
