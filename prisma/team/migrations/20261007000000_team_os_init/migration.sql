-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "TeamRole" AS ENUM ('CEO', 'BRAND_CREATOR', 'BUSINESS_DEVELOPMENT', 'CTO', 'HR', 'MANAGER', 'MEMBER');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('P1_CRITICAL', 'P2_HIGH', 'P3_NORMAL');

-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('CHECK', 'COUNTER');

-- CreateEnum
CREATE TYPE "Recurrence" AS ENUM ('ONCE', 'DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "GoalScope" AS ENUM ('COMPANY', 'TEAM', 'ROLE', 'INDIVIDUAL', 'CAMPAIGN', 'MISSION');

-- CreateEnum
CREATE TYPE "GoalPeriod" AS ENUM ('YEAR', 'QUARTER', 'MONTH', 'WEEK', 'DAY');

-- CreateEnum
CREATE TYPE "GoalStatus" AS ENUM ('ACTIVE', 'AT_RISK', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GoalDirection" AS ENUM ('AT_LEAST', 'AT_MOST');

-- CreateEnum
CREATE TYPE "MissionStatus" AS ENUM ('PLANNED', 'ACTIVE', 'AT_RISK', 'BLOCKED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BlockerPriority" AS ENUM ('CRITICAL', 'HIGH', 'NORMAL');

-- CreateEnum
CREATE TYPE "BlockerStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('LINK', 'FILE', 'IMAGE', 'NOTE', 'CRM_RECORD', 'PRODUCT_RECORD', 'ANALYTICS_RECORD');

-- CreateEnum
CREATE TYPE "KpiCategory" AS ENUM ('BUSINESS', 'MARKETING', 'PARTNERSHIPS', 'PRODUCT', 'TEAM');

-- CreateEnum
CREATE TYPE "KpiAggregation" AS ENUM ('SUM', 'LAST');

-- CreateEnum
CREATE TYPE "KpiScope" AS ENUM ('COMPANY', 'TEAM', 'INDIVIDUAL', 'CAMPAIGN');

-- CreateEnum
CREATE TYPE "KpiSource" AS ENUM ('MANUAL', 'SYSTEM');

-- CreateTable
CREATE TABLE "team_org_settings" (
    "id" TEXT NOT NULL DEFAULT 'acadia',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Lubumbashi',
    "weeklyReviewDay" INTEGER NOT NULL DEFAULT 5,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_org_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "TeamRole" NOT NULL DEFAULT 'MEMBER',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_teams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_team_members" (
    "teamId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "isLead" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_team_members_pkey" PRIMARY KEY ("teamId","memberId")
);

-- CreateTable
CREATE TABLE "team_task_templates" (
    "id" TEXT NOT NULL,
    "role" "TeamRole" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "frequency" "Recurrence" NOT NULL DEFAULT 'DAILY',
    "target" INTEGER NOT NULL DEFAULT 1,
    "metricKey" TEXT,
    "priority" "TaskPriority" NOT NULL DEFAULT 'P3_NORMAL',
    "required" BOOLEAN NOT NULL DEFAULT true,
    "evidenceRequired" BOOLEAN NOT NULL DEFAULT false,
    "expectedOutput" TEXT,
    "expectedOutcome" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_task_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_tasks" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "TaskKind" NOT NULL DEFAULT 'CHECK',
    "target" INTEGER NOT NULL DEFAULT 1,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "metricKey" TEXT,
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "priority" "TaskPriority" NOT NULL DEFAULT 'P3_NORMAL',
    "recurrence" "Recurrence" NOT NULL DEFAULT 'ONCE',
    "periodKey" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "evidenceRequired" BOOLEAN NOT NULL DEFAULT false,
    "essentialOp" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3),
    "expectedOutput" TEXT,
    "actualOutput" TEXT,
    "outputAchieved" BOOLEAN,
    "expectedOutcome" TEXT,
    "actualOutcome" TEXT,
    "outcomeAchieved" BOOLEAN,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "assigneeId" TEXT NOT NULL,
    "createdById" TEXT,
    "teamId" TEXT,
    "templateId" TEXT,
    "goalId" TEXT,
    "missionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_evidence" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "type" "EvidenceType" NOT NULL,
    "url" TEXT,
    "note" TEXT,
    "addedById" TEXT NOT NULL,
    "validatedById" TEXT,
    "validatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_goals" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scope" "GoalScope" NOT NULL,
    "period" "GoalPeriod" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "metricKey" TEXT,
    "target" DOUBLE PRECISION NOT NULL,
    "current" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" TEXT,
    "direction" "GoalDirection" NOT NULL DEFAULT 'AT_LEAST',
    "status" "GoalStatus" NOT NULL DEFAULT 'ACTIVE',
    "segment" TEXT,
    "role" "TeamRole",
    "parentId" TEXT,
    "teamId" TEXT,
    "ownerId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_missions" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "objective" TEXT NOT NULL,
    "status" "MissionStatus" NOT NULL DEFAULT 'PLANNED',
    "startDate" DATE,
    "deadline" DATE,
    "metricKey" TEXT,
    "targetValue" DOUBLE PRECISION,
    "currentValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "result" TEXT,
    "ownerId" TEXT NOT NULL,
    "goalId" TEXT,
    "createdById" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_missions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_mission_members" (
    "missionId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "contribution" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_mission_members_pkey" PRIMARY KEY ("missionId","memberId")
);

-- CreateTable
CREATE TABLE "team_mission_milestones" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" DATE,
    "doneAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "team_mission_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_blockers" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" "BlockerPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "BlockerStatus" NOT NULL DEFAULT 'OPEN',
    "deadline" DATE,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "reporterId" TEXT NOT NULL,
    "responsibleId" TEXT,
    "missionId" TEXT,
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_blockers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_kpis" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "KpiCategory" NOT NULL,
    "unit" TEXT,
    "aggregation" "KpiAggregation" NOT NULL DEFAULT 'SUM',
    "lowerIsBetter" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "team_kpis_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "team_kpi_values" (
    "id" TEXT NOT NULL,
    "kpiKey" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "scope" "KpiScope" NOT NULL DEFAULT 'COMPANY',
    "teamId" TEXT,
    "memberId" TEXT,
    "segment" TEXT,
    "role" "TeamRole",
    "source" "KpiSource" NOT NULL DEFAULT 'MANUAL',
    "bucketKey" TEXT,
    "note" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_kpi_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_daily_reports" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "yesterdayResult" TEXT,
    "todayPriority" TEXT,
    "activities" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "blocker" TEXT,
    "tomorrowPriority" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_daily_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_weekly_reviews" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "wins" TEXT,
    "blockers" TEXT,
    "learning" TEXT,
    "nextWeek" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_weekly_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_monthly_reviews" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "whatWorked" TEXT NOT NULL,
    "whatFailed" TEXT NOT NULL,
    "learned" TEXT NOT NULL,
    "changesNext" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_monthly_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_events" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "actorId" TEXT,
    "properties" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "team_members_authUserId_key" ON "team_members"("authUserId");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_email_key" ON "team_members"("email");

-- CreateIndex
CREATE INDEX "team_members_role_idx" ON "team_members"("role");

-- CreateIndex
CREATE UNIQUE INDEX "team_teams_name_key" ON "team_teams"("name");

-- CreateIndex
CREATE INDEX "team_team_members_memberId_idx" ON "team_team_members"("memberId");

-- CreateIndex
CREATE INDEX "team_task_templates_role_enabled_idx" ON "team_task_templates"("role", "enabled");

-- CreateIndex
CREATE INDEX "team_tasks_assigneeId_periodKey_idx" ON "team_tasks"("assigneeId", "periodKey");

-- CreateIndex
CREATE INDEX "team_tasks_assigneeId_status_idx" ON "team_tasks"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "team_tasks_status_dueAt_idx" ON "team_tasks"("status", "dueAt");

-- CreateIndex
CREATE INDEX "team_tasks_missionId_idx" ON "team_tasks"("missionId");

-- CreateIndex
CREATE INDEX "team_tasks_goalId_idx" ON "team_tasks"("goalId");

-- CreateIndex
CREATE INDEX "team_tasks_metricKey_completedAt_idx" ON "team_tasks"("metricKey", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "team_tasks_assigneeId_templateId_periodKey_key" ON "team_tasks"("assigneeId", "templateId", "periodKey");

-- CreateIndex
CREATE INDEX "team_evidence_taskId_idx" ON "team_evidence"("taskId");

-- CreateIndex
CREATE INDEX "team_goals_scope_period_endDate_idx" ON "team_goals"("scope", "period", "endDate");

-- CreateIndex
CREATE INDEX "team_goals_ownerId_idx" ON "team_goals"("ownerId");

-- CreateIndex
CREATE INDEX "team_goals_teamId_idx" ON "team_goals"("teamId");

-- CreateIndex
CREATE INDEX "team_missions_status_idx" ON "team_missions"("status");

-- CreateIndex
CREATE INDEX "team_missions_ownerId_idx" ON "team_missions"("ownerId");

-- CreateIndex
CREATE INDEX "team_mission_members_memberId_idx" ON "team_mission_members"("memberId");

-- CreateIndex
CREATE INDEX "team_mission_milestones_missionId_idx" ON "team_mission_milestones"("missionId");

-- CreateIndex
CREATE INDEX "team_blockers_status_priority_idx" ON "team_blockers"("status", "priority");

-- CreateIndex
CREATE INDEX "team_blockers_reporterId_idx" ON "team_blockers"("reporterId");

-- CreateIndex
CREATE INDEX "team_blockers_responsibleId_idx" ON "team_blockers"("responsibleId");

-- CreateIndex
CREATE UNIQUE INDEX "team_kpi_values_bucketKey_key" ON "team_kpi_values"("bucketKey");

-- CreateIndex
CREATE INDEX "team_kpi_values_kpiKey_date_idx" ON "team_kpi_values"("kpiKey", "date");

-- CreateIndex
CREATE INDEX "team_kpi_values_scope_date_idx" ON "team_kpi_values"("scope", "date");

-- CreateIndex
CREATE INDEX "team_kpi_values_memberId_date_idx" ON "team_kpi_values"("memberId", "date");

-- CreateIndex
CREATE INDEX "team_daily_reports_date_idx" ON "team_daily_reports"("date");

-- CreateIndex
CREATE UNIQUE INDEX "team_daily_reports_memberId_date_key" ON "team_daily_reports"("memberId", "date");

-- CreateIndex
CREATE INDEX "team_weekly_reviews_weekKey_idx" ON "team_weekly_reviews"("weekKey");

-- CreateIndex
CREATE UNIQUE INDEX "team_weekly_reviews_scopeKey_weekKey_key" ON "team_weekly_reviews"("scopeKey", "weekKey");

-- CreateIndex
CREATE INDEX "team_monthly_reviews_monthKey_idx" ON "team_monthly_reviews"("monthKey");

-- CreateIndex
CREATE UNIQUE INDEX "team_monthly_reviews_scopeKey_monthKey_key" ON "team_monthly_reviews"("scopeKey", "monthKey");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "product_events_name_createdAt_idx" ON "product_events"("name", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_recipientId_readAt_idx" ON "notifications"("recipientId", "readAt");

-- AddForeignKey
ALTER TABLE "team_team_members" ADD CONSTRAINT "team_team_members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "team_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_team_members" ADD CONSTRAINT "team_team_members_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "team_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "team_teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "team_task_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "team_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "team_missions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_evidence" ADD CONSTRAINT "team_evidence_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "team_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_evidence" ADD CONSTRAINT "team_evidence_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "team_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "team_teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "team_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_missions" ADD CONSTRAINT "team_missions_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "team_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_missions" ADD CONSTRAINT "team_missions_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "team_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_mission_members" ADD CONSTRAINT "team_mission_members_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "team_missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_mission_members" ADD CONSTRAINT "team_mission_members_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_mission_milestones" ADD CONSTRAINT "team_mission_milestones_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "team_missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_blockers" ADD CONSTRAINT "team_blockers_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_blockers" ADD CONSTRAINT "team_blockers_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "team_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_blockers" ADD CONSTRAINT "team_blockers_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "team_missions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_blockers" ADD CONSTRAINT "team_blockers_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "team_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_kpi_values" ADD CONSTRAINT "team_kpi_values_kpiKey_fkey" FOREIGN KEY ("kpiKey") REFERENCES "team_kpis"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_daily_reports" ADD CONSTRAINT "team_daily_reports_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================
-- Intégrité des données (non exprimable dans le schéma Prisma)
-- ============================================================
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_target_check" CHECK ("target" >= 1);
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_progress_check" CHECK ("progress" >= 0);
ALTER TABLE "team_task_templates" ADD CONSTRAINT "team_task_templates_target_check" CHECK ("target" >= 1);
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_target_check" CHECK ("target" >= 0);
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_current_check" CHECK ("current" >= 0);
ALTER TABLE "team_goals" ADD CONSTRAINT "team_goals_dates_check" CHECK ("endDate" >= "startDate");
ALTER TABLE "team_missions" ADD CONSTRAINT "team_missions_target_check" CHECK ("targetValue" IS NULL OR "targetValue" >= 0);
ALTER TABLE "team_missions" ADD CONSTRAINT "team_missions_current_check" CHECK ("currentValue" >= 0);
ALTER TABLE "team_org_settings" ADD CONSTRAINT "team_org_settings_review_day_check" CHECK ("weeklyReviewDay" BETWEEN 1 AND 7);

-- ============================================================
-- Sécurité Supabase : le schéma public est exposé via PostgREST.
-- RLS activé sans aucune policy => aucun accès via les clés anon/authenticated.
-- Prisma se connecte avec le rôle propriétaire et n'est pas affecté.
-- ============================================================
ALTER TABLE "team_org_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_teams" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_team_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_task_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_evidence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_goals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_missions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_mission_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_mission_milestones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_blockers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_kpis" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_kpi_values" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_daily_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_weekly_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_monthly_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;

-- Table d'historique créée par Prisma Migrate dans le schéma Team OS : même protection.
DO $$
BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE _prisma_migrations ENABLE ROW LEVEL SECURITY';
  END IF;
END $$;
