import { testGeminiKey, translateCropVision as geminiVision, translateText as geminiText } from './gemini'
import { testCompatibleKey, translateCropVisionCompatible, translateTextCompatible } from './openaiCompatible'

export const PROVIDERS = [
  { value: 'gemini', label: 'Gemini', model: 'gemini-3.1-flash-lite', baseUrl: '', keyUrl: 'https://aistudio.google.com/app/apikey' },
  { value: 'openai', label: 'OpenAI', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys' },
  { value: 'custom', label: 'Custom (OpenAI-compatible)', model: '', baseUrl: '', keyUrl: '' },
]

export function normalizeConfig(config = {}) {
  const provider = PROVIDERS.find((item) => item.value === config.provider) || PROVIDERS[0]
  return {
    provider: provider.value,
    apiKey: String(config.apiKey || '').trim(),
    model: String(config.model || '').trim() || provider.model,
    baseUrl: String(config.baseUrl || '').trim().replace(/\/+$/, '') || provider.baseUrl,
  }
}

// Pesan kesalahan konfigurasi per provider; string kosong = siap dipakai.
export function apiConfigError(config = {}) {
  const provider = config.provider || 'gemini'
  if (provider === 'gemini') return config.apiKey?.trim() ? '' : 'API key Gemini belum diatur di Settings > API.'
  if (provider === 'openai') return config.apiKey?.trim() ? '' : 'API key OpenAI belum diatur di Settings > API.'
  if (!String(config.baseUrl || '').trim()) return 'Base URL provider custom belum diisi di Settings > API.'
  if (!String(config.model || '').trim()) return 'Model provider custom belum diisi di Settings > API.'
  return ''
}

function ensureConfig(config) {
  const error = apiConfigError(config)
  if (error) throw new Error(error)
  return normalizeConfig(config)
}

export function translateText(config, text, prompt = '', onStatus = () => {}) {
  const cfg = ensureConfig(config)
  return cfg.provider === 'gemini'
    ? geminiText(text, cfg.apiKey, prompt, onStatus)
    : translateTextCompatible(cfg, text, prompt, onStatus)
}

export function translateCropVision(config, cropDataUrl, prompt = '', onStatus = () => {}) {
  const cfg = ensureConfig(config)
  return cfg.provider === 'gemini'
    ? geminiVision(cropDataUrl, cfg.apiKey, prompt, onStatus)
    : translateCropVisionCompatible(cfg, cropDataUrl, prompt, onStatus)
}

export function testProvider(config) {
  const cfg = ensureConfig(config)
  return cfg.provider === 'gemini' ? testGeminiKey(cfg.apiKey) : testCompatibleKey(cfg, () => {})
}
