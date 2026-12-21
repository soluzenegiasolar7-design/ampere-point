import bcrypt from 'bcryptjs'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { UserRole } from '@prisma/client'

const userSelect = {
  id: true, name: true, email: true, role: true, unit: true, phone: true,
  pis: true, cpf: true, isActive: true, hireDate: true, birthDate: true, terminationDate: true, jobTitle: true, contractHours: true, createdAt: true,
}

export async function listUsers(unit?: string, includeInactive?: boolean, includeToken?: boolean) {
  return prisma.user.findMany({
    where: { ...(includeInactive ? {} : { isActive: true }), ...(unit ? { unit } : {}) },
    select: { ...userSelect, ...(includeToken ? { gpsToken: true } : {}) },
    orderBy: { name: 'asc' },
  })
}

export async function createUser(data: {
  name: string; email: string; password: string
  role?: UserRole; unit?: string; phone?: string; cpf?: string; pis?: string
  hireDate?: string; birthDate?: string | null; jobTitle?: string | null; contractHours?: number
}) {
  const exists = await prisma.user.findUnique({ where: { email: data.email } })
  if (exists) throw new AppError('Email já cadastrado', 409)
  const passwordHash = await bcrypt.hash(data.password, 10)
  const { password, hireDate, birthDate, ...rest } = data as any
  const user = await prisma.user.create({
    data: {
      ...rest, passwordHash,
      ...(hireDate ? { hireDate: new Date(hireDate) } : {}),
      ...(birthDate ? { birthDate: new Date(birthDate) } : {}),
    },
    select: userSelect,
  })
  return user
}

export async function updateUser(id: string, data: Partial<{
  name: string; role: UserRole; unit: string; phone: string; cpf: string; pis: string
  isActive: boolean; password: string; hireDate: string; contractHours: number
  birthDate: string | null; terminationDate: string | null; jobTitle: string | null
}>) {
  const { password, hireDate, birthDate, terminationDate, ...rest } = data as any
  const update: any = { ...rest }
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
  return prisma.user.update({
    where: { id },
    data: update,
    select: userSelect,
  })
}

export async function getUser(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: userSelect,
  })
  if (!user) throw new AppError('Funcionário não encontrado', 404)
  return user
}
