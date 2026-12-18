// 统一的请求层：自动带 token、401 时用 refreshToken 换新并重试一次、刷新失败踢回登录
import type { AuthEnvelope, AuthTokens, Item, ItemListResponse } from './types'

const TOKEN_KEY = 'admin_tokens'

export function loadTokens(): AuthTokens | null {
  const raw = localStorage.getItem(TOKEN_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as AuthTokens
  } catch {
    return null
  }
}

export function saveTokens(tokens: AuthTokens): void {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens))
}

export function clearTokens(): void {
  localStorage.removeItem(TOKEN_KEY)
}

let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn
}

async function rawRequest(
  path: string,
  options: RequestInit,
  accessToken: string | null
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  }
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`
  return fetch(path, { ...options, headers })
}

/** 带自动续期的主请求函数 */
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const tokens = loadTokens()
  const res = await rawRequest(path, options, tokens?.accessToken ?? null)

  if (res.status !== 401) {
    return handleResponse<T>(res)
  }

  // 401：先尝试用 refreshToken 换新 accessToken，成功则重试原请求
  if (!tokens?.refreshToken) {
    forceLogout()
  }
  const refreshRes = await rawRequest(
    '/api/auth/refresh',
    { method: 'POST', body: JSON.stringify({ refreshToken: tokens.refreshToken }) },
    null
  )
  if (!refreshRes.ok) {
    forceLogout() // refreshToken 也过期了
  }
  const refreshed = (await refreshRes.json()) as AuthEnvelope
  if (refreshed.code !== 0 || !refreshed.data?.accessToken) {
    forceLogout()
  }
  const newTokens: AuthTokens = {
    accessToken: refreshed.data.accessToken,
    refreshToken: tokens.refreshToken,
  }
  saveTokens(newTokens)
  const retry = await rawRequest(path, options, newTokens.accessToken)
  return handleResponse<T>(retry)
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { code?: number; msg?: string }
    const err = new Error(body.msg || `请求失败（HTTP ${res.status}）`)
    throw err
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

function forceLogout(): never {
  clearTokens()
  onUnauthorized?.()
  throw new Error('登录已过期，请重新登录')
}

// ---------- 业务 API ----------

export async function apiLogin(username: string, password: string): Promise<AuthTokens> {
  const res = await rawRequest(
    '/api/auth/login',
    { method: 'POST', body: JSON.stringify({ username, password }) },
    null
  )
  const body = (await res.json()) as AuthEnvelope
  if (body.code !== 0 || !body.data?.accessToken || !body.data.refreshToken) {
    throw new Error(body.msg || '登录失败')
  }
  const tokens: AuthTokens = {
    accessToken: body.data.accessToken,
    refreshToken: body.data.refreshToken,
  }
  saveTokens(tokens)
  return tokens
}

export async function apiRegister(username: string, password: string): Promise<string> {
  const res = await rawRequest(
    '/api/auth/register',
    { method: 'POST', body: JSON.stringify({ username, password }) },
    null
  )
  const body = (await res.json()) as AuthEnvelope
  if (!res.ok || body.code !== 0) {
    throw new Error(body.msg || '注册失败')
  }
  return body.data?.username ?? username
}

/** 分页列表：搜索在服务端做（q 走 ILIKE），前端不再全量拉 */
export async function apiListItems(page: number, q: string): Promise<ItemListResponse> {
  const params = new URLSearchParams({ page: String(page), pageSize: '20' })
  if (q) params.set('q', q)
  return request<ItemListResponse>(`/api/items?${params.toString()}`)
}

export async function apiCreateItem(name: string, code: string): Promise<Item> {
  return request<Item>('/api/items', {
    method: 'POST',
    body: JSON.stringify({ name, code }),
  })
}

export async function apiUpdateItem(id: string, name: string, code: string): Promise<Item> {
  return request<Item>(`/api/items/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ name, code }),
  })
}

export async function apiDeleteItem(id: string): Promise<void> {
  return request<void>(`/api/items/${id}`, { method: 'DELETE' })
}
