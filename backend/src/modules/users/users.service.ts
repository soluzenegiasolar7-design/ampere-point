import { teamWhere } from '../auth/team-scope'
import bcrypt from 'bcryptjs'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { Prisma, UserRole } from '@prisma/client'

const userSelect = {
  id: true, name: true, email: true, role: true, unit: true, phone: true,
  pis: true, cpf: true, isActive: true, hireDate: true, birthDate: true, terminationDate: true, jobTitle: true, contractHours: true, workSchedule: true, registration: true, hourBankStart: true, createdAt: true,
}

// Ficha completa: só para gestores/admin (rota /users/:id/ficha)
const profileSelect = {
  ...userSelect, gender: true, isPcd: true, isApprentice: true, inProbation: true,
  rg: true, cnh: true, voterId: true, address: true, salary: true, bankInfo: true,
}

type ProfileFields = {
  registration?: string | null; gender?: string | null; isPcd?: boolean; isApprentice?: boolean; inProbation?: boolean
  rg?: string | null; cnh?: string | null; voterId?: string | null
  address?: Record<string, string | undefined> | null; salary?: number | null
  bankInfo?: Record<string, string | undefined> | null; hourBankStart?: string | null
}
const jsonOrNull = (v: unknown) => (v === null ? Prisma.DbNull : v)

export async function listUsers(unit?: string, includeInactive?: boolean, includeToken?: boolean) {
  return prisma.user.findMany({
    where: { ...(includeInactive ? {} : { isActive: true }), ...(unit ? { unit } : {}), ...(await teamWhere()) },
    select: { ...userSelect, ...(includeToken ? { gpsToken: true } : {}) },
    orderBy: { name: 'asc' },
  })
}

export async function createUser(data: {
  name: string; email: string; password: string
  role?: UserRole; unit?: string; phone?: string; cpf?: string; pis?: string
  hireDate?: string; birthDate?: string | null; jobTitle?: string | null; contractHours?: number; workSchedule?: string
} & ProfileFields & { initialBalanceMinutes?: number }, actorId?: string) {
  const exists = await prisma.user.findUnique({ where: { email: data.email } })
  if (exists) throw new AppError('Email já cadastrado', 409)
  const passwordHash = await bcrypt.hash(data.password, 10)
  const { password, hireDate, birthDate, hourBankStart, address, bankInfo, initialBalanceMinutes, ...rest } = data as any
  const user = await prisma.user.create({
    data: {
      ...rest, passwordHash,
      ...(hireDate ? { hireDate: new Date(hireDate) } : {}),
      ...(birthDate ? { birthDate: new Date(birthDate) } : {}),
      ...(hourBankStart ? { hourBankStart: new Date(hourBankStart) } : {}),
      ...(address ? { address } : {}),
      ...(bankInfo ? { bankInfo } : {}),
    },
    select: userSelect,
  })
  // saldo que a pessoa já traz (ex.: de outro sistema), lançado no início do banco de horas
  if (initialBalanceMinutes) {
    await prisma.hourBankEntry.create({
      data: {
        userId: user.id,
        type: initialBalanceMinutes > 0 ? 'MANUAL_CREDIT' : 'MANUAL_DEBIT',
        minutes: initialBalanceMinutes,
        date: new Date(hourBankStart || hireDate || Date.now()),
        reason: 'Saldo inicial do banco de horas (cadastro)',
        createdBy: actorId ?? null,
      },
    })
  }
  return user
}

export async function updateUser(id: string, data: Partial<{
  name: string; role: UserRole; unit: string; phone: string; cpf: string; pis: string
  isActive: boolean; password: string; hireDate: string; contractHours: number; workSchedule: string
  birthDate: string | null; terminationDate: string | null; jobTitle: string | null
}> & ProfileFields) {
  const { password, hireDate, birthDate, terminationDate, hourBankStart, address, bankInfo, ...rest } = data as any
  const update: any = { ...rest }
  if (hourBankStart !== undefined) update.hourBankStart = hourBankStart ? new Date(hourBankStart) : null
  if (address !== undefined) update.address = jsonOrNull(address)
  if (bankInfo !== undefined) update.bankInfo = jsonOrNull(bankInfo)
  if (password) update.passwordHash = await bcrypt.hash(password, 10)
  if (hireDate) update.hireDate = new Date(hireDate)
  if (birthDate !== undefined) update.birthDate = birthDate ? new Date(birthDate) : null
  if (terminationDate !== undefined) update.terminationDate = terminationDate ? new Date(terminationDate) : null
  // Inativar sem data informada registra o desligamento hoje (usado no turnover);
  // reativar limpa a data de desligamento.
  if (data.isActive === false && terminationDate === undefined) {
    const cur = await prisma.user.findUnique({ where: { id }, select: { terminationDate: true } })
    if (!cur?.terminationDate) update.terminationDate = new Date()
  }
  if (data.isActive === true && terminationDate === undefined) update.terminationDate = null
  // troca de jornada vale a partir de hoje: os dias anteriores continuam cobrados pela jornada antiga
  if (data.contractHours !== undefined) {
    const cur = await prisma.user.findUnique({ where: { id }, select: { contractHours: true } })
    if (cur && cur.contractHours !== data.contractHours) {
      update.previousContractHours = cur.contractHours
      update.contractHoursFrom = new Date(new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T00:00:00Z')
    }
  }
  return prisma.user.update({
    where: { id },
    data: update,
    select: userSelect,
  })
}

export async function getUserProfile(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: profileSelect })
  if (!user) throw new AppError('Funcionário não encontrado', 404)
  return user
}

export async function getUser(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: userSelect,
  })
  if (!user) throw new AppError('Funcionário não encontrado', 404)
  return user
}
