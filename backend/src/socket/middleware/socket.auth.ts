import { Socket } from 'socket.io'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env'
import { prisma } from '../../config/database'

export function socketAuth(socket: Socket, next: (err?: Error) => void) {
  const token = (socket.handshake.auth?.token as string)?.replace('Bearer ', '')
  if (!token) return next(new Error('Não autorizado'))
  let payload: { userId: string; role: string }
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as { userId: string; role: string }
    socket.data.userId = payload.userId
    socket.data.role = payload.role
  } catch {
    return next(new Error('Token inválido'))
  }
  // unidade do gestor define a sala de rastreamento que ele pode ouvir
  if (payload.role !== 'MANAGER') return next()
  prisma.user.findUnique({ where: { id: payload.userId }, select: { unit: true } })
    .then(u => { socket.data.unit = u?.unit ?? null; next() })
    .catch(() => next(new Error('Falha ao carregar usuário')))
}
