import axios from 'axios'
import { getToken, clearToken } from './session'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3002'

export const api = axios.create({ baseURL: API_URL })

api.interceptors.request.use((config) => {
  const token = getToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      clearToken()
      window.location.href = '/ampere-point/#/login'
    }
    return Promise.reject(err)
  }
)

export function photoUrl(path: string): string {
  const token = getToken()
  return `${import.meta.env.VITE_API_URL || 'http://localhost:3002'}${path}${token ? `?token=${encodeURIComponent(token)}` : ''}`
}
