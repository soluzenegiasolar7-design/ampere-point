import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env'
import { AppError } from '../../shared/errors/AppError'
import { runWithUser } from './team-scope'

export interface AuthRequest extends Request {
  userId: string
  userRole: string
}

function verifyToken(token: string): { userId: string; role: string } {
  return jwt.verify(token, env.JWT_SECRET) as { userId: string; role: string }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) throw new AppError('Não autorizado', 401)
  let payload: { userId: string; role: string }
  try {
    payload = verifyToken(header.slice(7))
  } catch {
    throw new AppError('Token inválido', 401)
  }
  ;(req as AuthRequest).userId = payload.userId
  ;(req as AuthRequest).userRole = payload.role
  runWithUser(payload.userId, payload.role, next)
}

export function requireAuthPhoto(req: Request, res: Response, next: NextFunction) {
  const token = (req.query.token as string) || req.headers.authorization?.replace('Bearer ', '')
  if (!token) { res.status(401).end(); return }
  try {
    const payload = verifyToken(token)
    ;(req as AuthRequest).userId = payload.userId
    ;(req as AuthRequest).userRole = payload.role
  } catch {
    res.status(401).end()
    return
  }
  runWithUser((req as AuthRequest).userId, (req as AuthRequest).userRole, next)
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const role = (req as AuthRequest).userRole
    if (!roles.includes(role)) throw new AppError('Acesso negado', 403)
    next()
  }
}
