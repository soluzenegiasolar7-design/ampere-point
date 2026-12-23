import { AsyncLocalStorage } from 'async_hooks'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'

// Gestores com equipe definida pela função: só enxergam os funcionários dessas funções
// (além da própria unidade, que continua valendo). Ex.: o gerente de projetos vê técnicos,
// assistentes administrativos, ajudantes de eletricista e estagiários; o gerente comercial,
// agentes de vendas e vendedores.
export const TEAM_BY_JOB: Record<string, string[]> = {
  'Gerente de projetos': ['Técnico em eletrotécnica', 'Assistente administrativo', 'Ajudante de eletricista', 'Estagiário'],
  'Gerente comercial': ['Agente de vendas e serviços', 'Vendedor Júnior', 'Vendedor Pleno'],
}

type Ctx = { userId: string; role: string; jobs?: string[] | null }
const als = new AsyncLocalStorage<Ctx>()

// chamado pelo requireAuth: guarda quem está fazendo a requisição
export function runWithUser(userId: string, role: string, next: () => void) {
  als.run({ userId, role }, next)
}

// funções que o gestor logado pode ver (null = sem limite por função)
export async function teamJobs(): Promise<string[] | null> {
  const ctx = als.getStore()
  if (!ctx || ctx.role !== 'MANAGER') return null
  if (ctx.jobs === undefined) {
    const me = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { jobTitle: true } })
    ctx.jobs = (me?.jobTitle && TEAM_BY_JOB[me.jobTitle]) || null
  }
  return ctx.jobs
}

// filtro extra para consultas de funcionários
export async function teamWhere(): Promise<Prisma.UserWhereInput> {
  const jobs = await teamJobs()
  return jobs ? { jobTitle: { in: jobs } } : {}
}
