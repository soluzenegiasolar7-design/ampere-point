-- CreateTable
CREATE TABLE "activity_logs" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "targetUserId" TEXT,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_logs_createdAt_idx" ON "activity_logs"("createdAt");

-- CreateIndex
CREATE INDEX "activity_logs_actorId_createdAt_idx" ON "activity_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "activity_logs_targetUserId_createdAt_idx" ON "activity_logs"("targetUserId", "createdAt");

-- ───────────── Histórico recuperado do que o banco já registrava ─────────────
-- Datas "somente dia" são meia-noite UTC; instantes são convertidos para o horário de Recife.

-- Ajustes de ponto: pedido (funcionário) e resposta (gestor)
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, a."createdAt", a."userId", a."userId", 'SOLICITACOES', 'AJUSTE_SOLICITADO', a."id",
  'Solicitou ajuste: ' ||
  CASE a."punchType" WHEN 'ENTRADA' THEN 'Entrada' WHEN 'SAIDA_ALMOCO' THEN 'Saída p/ almoço' WHEN 'RETORNO_ALMOCO' THEN 'Retorno do almoço' ELSE 'Saída' END ||
  ' às ' || to_char((a."requestedTime" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Recife', 'HH24:MI') ||
  ' em ' || to_char(a."date", 'DD/MM/YYYY') || ' — motivo: "' || a."reason" || '"'
FROM "time_adjustments" a;

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, a."reviewedAt", a."reviewedBy", a."userId", 'SOLICITACOES',
  CASE a."status" WHEN 'APPROVED' THEN 'AJUSTE_APROVADO' ELSE 'AJUSTE_RECUSADO' END, a."id",
  CASE a."status" WHEN 'APPROVED' THEN 'Aprovou' ELSE 'Recusou' END || ' ajuste: ' ||
  CASE a."punchType" WHEN 'ENTRADA' THEN 'Entrada' WHEN 'SAIDA_ALMOCO' THEN 'Saída p/ almoço' WHEN 'RETORNO_ALMOCO' THEN 'Retorno do almoço' ELSE 'Saída' END ||
  ' às ' || to_char((a."requestedTime" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Recife', 'HH24:MI') ||
  ' em ' || to_char(a."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(a."reviewNote", '') <> '' THEN ' — obs.: "' || a."reviewNote" || '"' ELSE '' END
FROM "time_adjustments" a
WHERE a."reviewedAt" IS NOT NULL AND a."status" <> 'PENDING';

-- Ausências: com anexo = atestado enviado pelo funcionário; sem anexo = lançada pelo gestor (autor não registrado)
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, b."createdAt",
  CASE WHEN b."attachmentData" IS NOT NULL THEN b."userId" ELSE NULL END,
  b."userId", 'SOLICITACOES',
  CASE WHEN b."attachmentData" IS NOT NULL THEN 'ATESTADO_ENVIADO' ELSE 'AUSENCIA_LANCADA' END, b."id",
  CASE WHEN b."attachmentData" IS NOT NULL THEN 'Enviou atestado de '
       ELSE 'Lançou ' || CASE b."type" WHEN 'FALTA' THEN 'falta' WHEN 'ATESTADO' THEN 'atestado' ELSE 'falta abonada' END || ' em ' END ||
  to_char(b."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(b."reason", '') <> '' THEN ' — motivo: "' || b."reason" || '"' ELSE '' END
FROM "absences" b;

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, b."reviewedAt", b."reviewedBy", b."userId", 'SOLICITACOES',
  CASE b."status" WHEN 'APPROVED' THEN 'AUSENCIA_APROVADA' ELSE 'AUSENCIA_RECUSADA' END, b."id",
  CASE b."status" WHEN 'APPROVED' THEN 'Aprovou ' ELSE 'Recusou ' END ||
  CASE b."type" WHEN 'FALTA' THEN 'falta' WHEN 'ATESTADO' THEN 'atestado' ELSE 'falta abonada' END ||
  ' de ' || to_char(b."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(b."reviewNote", '') <> '' THEN ' — obs.: "' || b."reviewNote" || '"' ELSE '' END
FROM "absences" b
WHERE b."reviewedAt" IS NOT NULL AND b."status" <> 'PENDING';

-- Férias: lançadas pelo gestor (autor não registrado) e a resposta
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, v."createdAt", NULL, v."userId", 'SOLICITACOES', 'FERIAS_LANCADAS', v."id",
  'Lançou férias de ' || to_char(v."startDate", 'DD/MM/YYYY') || ' a ' || to_char(v."endDate", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(v."notes", '') <> '' THEN ' — obs.: "' || v."notes" || '"' ELSE '' END
FROM "vacations" v;

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, v."reviewedAt", v."reviewedBy", v."userId", 'SOLICITACOES',
  CASE v."status" WHEN 'APPROVED' THEN 'FERIAS_APROVADAS' ELSE 'FERIAS_RECUSADAS' END, v."id",
  CASE v."status" WHEN 'APPROVED' THEN 'Aprovou' ELSE 'Recusou' END || ' férias de ' ||
  to_char(v."startDate", 'DD/MM/YYYY') || ' a ' || to_char(v."endDate", 'DD/MM/YYYY')
FROM "vacations" v
WHERE v."reviewedAt" IS NOT NULL AND v."status" <> 'PENDING';

-- Folgas: lançada pelo gestor já aprovada (revisão no mesmo instante da criação) ou pedida e respondida depois
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, d."createdAt", d."reviewedBy", d."userId", 'SOLICITACOES', 'FOLGA_LANCADA', d."id",
  'Lançou folga em ' || to_char(d."date", 'DD/MM/YYYY') || ' (já aprovada, debitada do banco de horas)' ||
  CASE WHEN coalesce(d."reason", '') <> '' THEN ' — motivo: "' || d."reason" || '"' ELSE '' END
FROM "day_offs" d
WHERE d."status" = 'APPROVED' AND d."reviewedAt" IS NOT NULL AND d."reviewedAt" - d."createdAt" < interval '10 seconds';

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, d."createdAt", d."userId", d."userId", 'SOLICITACOES', 'FOLGA_SOLICITADA', d."id",
  'Solicitou folga em ' || to_char(d."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(d."reason", '') <> '' THEN ' — motivo: "' || d."reason" || '"' ELSE '' END
FROM "day_offs" d
WHERE NOT (d."status" = 'APPROVED' AND d."reviewedAt" IS NOT NULL AND d."reviewedAt" - d."createdAt" < interval '10 seconds');

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, d."reviewedAt", d."reviewedBy", d."userId", 'SOLICITACOES',
  CASE d."status" WHEN 'APPROVED' THEN 'FOLGA_APROVADA' ELSE 'FOLGA_RECUSADA' END, d."id",
  CASE d."status" WHEN 'APPROVED' THEN 'Aprovou folga em ' ELSE 'Recusou folga em ' END || to_char(d."date", 'DD/MM/YYYY')
FROM "day_offs" d
WHERE d."reviewedAt" IS NOT NULL AND d."status" <> 'PENDING'
  AND NOT (d."status" = 'APPROVED' AND d."reviewedAt" - d."createdAt" < interval '10 seconds');

-- Lançamentos manuais no banco de horas
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, h."createdAt", h."createdBy", h."userId", 'BANCO', 'BANCO_LANCAMENTO', h."id",
  'Lançou ' || CASE WHEN h."minutes" >= 0 THEN '+' ELSE '−' END ||
  (abs(h."minutes") / 60)::text || 'h' || lpad((abs(h."minutes") % 60)::text, 2, '0') ||
  ' no banco de horas em ' || to_char(h."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(h."reason", '') <> '' THEN ' — motivo: "' || h."reason" || '"' ELSE '' END
FROM "hour_bank_entries" h
WHERE h."type" IN ('MANUAL_CREDIT', 'MANUAL_DEBIT');

-- Holerites
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, p."createdAt", p."uploadedBy", p."userId", 'HOLERITE', 'HOLERITE_ENVIADO', p."id",
  'Enviou holerite de ' || lpad(p."month"::text, 2, '0') || '/' || p."year"::text
FROM "payslips" p;

-- Auditorias: abertura, classificação dos itens e conclusão
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, a."createdAt", a."openedBy", a."userId", 'AUDITORIA', 'AUDITORIA_ABERTA', a."id",
  'Abriu auditoria de ponto de ' || to_char(a."periodStart", 'DD/MM/YYYY') || ' a ' || to_char(a."periodEnd", 'DD/MM/YYYY')
FROM "punch_audits" a;

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, f."reviewedAt", f."reviewedBy", a."userId", 'AUDITORIA', 'AUDITORIA_ITEM_CLASSIFICADO', a."id",
  'Marcou como ' || CASE f."status" WHEN 'JUSTIFIED' THEN 'Justificado' ELSE 'Irregular' END || ' na auditoria: ' ||
  CASE f."type"
    WHEN 'DIA_SEM_PONTO' THEN 'dia sem ponto' WHEN 'BATIDAS_INCOMPLETAS' THEN 'batidas incompletas'
    WHEN 'ORDEM_INVALIDA' THEN 'batidas fora de ordem' WHEN 'SEM_SELFIE' THEN 'ponto sem selfie'
    WHEN 'SEM_GPS' THEN 'ponto sem GPS' WHEN 'GPS_IMPRECISO' THEN 'GPS impreciso'
    WHEN 'PONTO_MANUAL' THEN 'ponto manual' WHEN 'AJUSTE_APROVADO' THEN 'ajuste aprovado'
    WHEN 'ALMOCO_CURTO' THEN 'almoço curto' WHEN 'ALMOCO_LONGO' THEN 'almoço longo'
    WHEN 'INTERJORNADA' THEN 'descanso menor que 11h' WHEN 'HORA_EXTRA_EXCESSIVA' THEN 'hora extra acima de 2h'
    WHEN 'TRABALHO_FERIADO' THEN 'trabalho em feriado' WHEN 'FACULTATIVO_SEM_PONTO' THEN 'ponto facultativo sem ponto'
    ELSE f."type" END ||
  ' de ' || to_char(f."date", 'DD/MM/YYYY') ||
  CASE WHEN coalesce(f."note", '') <> '' THEN ' — obs.: "' || f."note" || '"' ELSE '' END
FROM "punch_audit_findings" f
JOIN "punch_audits" a ON a."id" = f."auditId"
WHERE f."reviewedAt" IS NOT NULL AND f."status" <> 'PENDING';

INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, a."closedAt", a."closedBy", a."userId", 'AUDITORIA', 'AUDITORIA_CONCLUIDA', a."id",
  'Concluiu auditoria de ponto de ' || to_char(a."periodStart", 'DD/MM/YYYY') || ' a ' || to_char(a."periodEnd", 'DD/MM/YYYY')
FROM "punch_audits" a
WHERE a."closedAt" IS NOT NULL;

-- Feriados cadastrados pela tela
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, h."createdAt", h."createdBy", NULL, 'FERIADO', 'FERIADO_CADASTRADO', h."id",
  'Cadastrou ' || CASE h."type" WHEN 'FERIADO' THEN 'feriado' ELSE 'ponto facultativo' END || ' ' ||
  to_char(h."date", 'DD/MM/YYYY') || ' — ' || h."name" || ' (' || coalesce('só ' || h."unit", 'todas as unidades') || ')'
FROM "holidays" h
WHERE h."createdBy" IS NOT NULL;

-- Cadastros de funcionários (autor não registrado)
INSERT INTO "activity_logs" ("id", "createdAt", "actorId", "targetUserId", "category", "action", "entityId", "summary")
SELECT gen_random_uuid()::text, u."createdAt", NULL, u."id", 'CADASTRO', 'FUNCIONARIO_CADASTRADO', u."id",
  'Cadastro criado (' || CASE u."role" WHEN 'ADMIN' THEN 'administrador' WHEN 'MANAGER' THEN 'gestor' ELSE 'funcionário' END ||
  coalesce(', ' || u."unit", '') || ')'
FROM "users" u;
