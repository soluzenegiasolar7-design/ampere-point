import { Request } from 'express'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { AuthRequest } from './auth.middleware'
import { teamJobs, teamWhere } from './team-scope'

// Escopo por unidade: ADMIN vê todas as unidades; MANAGER só a própria.
// Gestor sem unidade cadastrada continua vendo tudo (não trancar contas antigas).
export type Scope = { all: true } | { all: false; unit: string }

const CACHE = Symbol('scope')

export async function getScope(req: Request): Promise<Scope> {
  const r = req as AuthRequest & { [CACHE]?: Scope }
  if (r[CACHE]) return r[CACHE]!
  let scope: Scope = { all: true }
  if (r.userRole === 'MANAGER') {
    const me = await prisma.user.findUnique({ where: { id: r.userId }, select: { unit: true } })
    if (me?.unit) scope = { all: false, unit: me.unit }
  }
  r[CACHE] = scope
  return scope
}

// unidade a forçar em consultas (undefined = todas)
export async function scopeUnit(req: Request) {
  const s = await getScope(req)
  return s.all ? undefined : s.unit
}

const DENIED = 'Funcionário de outra unidade: acesso negado'

export async function assertUserInScope(req: Request, userId: string | null | undefined) {
  const s = await getScope(req)
  const jobs = await teamJobs()
  if ((s.all && !jobs) || !userId) return
  // o próprio gestor sempre pode ver/agir sobre si mesmo
  if (userId === (req as AuthRequest).userId) return
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { unit: true, jobTitle: true } })
  if (!u) return // o próprio serviço responde 404
  if (!s.all && u.unit !== s.unit) throw new AppError(DENIED, 403)
  if (jobs && !jobs.includes(u.jobTitle ?? '')) throw new AppError('Funcionário fora da sua equipe: acesso negado', 403)
}

// ids de quem o gestor pode ver (null = todos)
export async function allowedUserIds(req: Request): Promise<Set<string> | null> {
  const s = await getScope(req)
  const team = await teamWhere()
  if (s.all && !team.jobTitle) return null
  const users = await prisma.user.findMany({ where: { ...(s.all ? {} : { unit: s.unit }), ...team }, select: { id: true } })
  const ids = new Set(users.map(u => u.id))
  ids.add((req as AuthRequest).userId)
  return ids
}

type Owned = { userId: string } | { user: { id: string } }
const ownerOf = (r: Owned) => ('userId' in r ? r.userId : r.user.id)

export async function filterRowsByScope<T extends Owned>(req: Request, rows: T[]): Promise<T[]> {
  const ids = await allowedUserIds(req)
  return ids ? rows.filter(r => ids.has(ownerOf(r))) : rows
}

// para rotas /:id — confere o dono do registro antes de agir
export async function assertOwnerInScope(req: Request, find: () => Promise<{ userId: string } | null>) {
  const s = await getScope(req)
  if (s.all && !(await teamJobs())) return
  const row = await find()
  if (row) await assertUserInScope(req, row.userId)
}
