// Login por aba: cada aba guarda o próprio token (sessionStorage), então entrar
// com outra conta numa aba não troca a conta das abas já abertas.
// O localStorage guarda só o último login, para uma aba nova já abrir logada.
const KEY = 'ap_token'

let tabToken: string | null = sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY)
if (tabToken) sessionStorage.setItem(KEY, tabToken)

export function getToken() {
  return tabToken
}

export function setToken(token: string) {
  tabToken = token
  sessionStorage.setItem(KEY, token)
  localStorage.setItem(KEY, token)
}

export function clearToken() {
  // só apaga o "último login" se for o desta aba, para não deslogar as outras
  if (localStorage.getItem(KEY) === tabToken) localStorage.removeItem(KEY)
  tabToken = null
  sessionStorage.removeItem(KEY)
}
