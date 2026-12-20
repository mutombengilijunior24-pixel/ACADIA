import type { Prisma } from "@/lib/generated/team/client";
import type { DbClient } from "@/lib/team/db";

/**
 * Journal d'audit, événements produit et notifications du Team OS.
 *
 * ACADIA ne possédait aucun de ces mécanismes : les tables `audit_logs`,
 * `product_events` et `notifications` sont génériques et réutilisables
 * par les autres modules.
 */

export const AuditAction = {
  TEAM_CREATED: "TEAM_CREATED",
  MEMBER_ADDED: "MEMBER_ADDED",
  MEMBER_UPDATED: "MEMBER_UPDATED",
  TASK_CREATED: "TASK_CREATED",
  TASK_COMPLETED: "TASK_COMPLETED",
  TASK_BLOCKED: "TASK_BLOCKED",
  TASK_REOPENED: "TASK_REOPENED",
  TASK_CANCELLED: "TASK_CANCELLED",
  GOAL_CREATED: "GOAL_CREATED",
  GOAL_UPDATED: "GOAL_UPDATED",
  MISSION_CREATED: "MISSION_CREATED",
  MISSION_UPDATED: "MISSION_UPDATED",
  MISSION_COMPLETED: "MISSION_COMPLETED",
  BLOCKER_CREATED: "BLOCKER_CREATED",
  BLOCKER_RESOLVED: "BLOCKER_RESOLVED",
  BLOCKER_ASSIGNED: "BLOCKER_ASSIGNED",
  EVIDENCE_ADDED: "EVIDENCE_ADDED",
  EVIDENCE_VALIDATED: "EVIDENCE_VALIDATED",
  KPI_RECORDED: "KPI_RECORDED",
  DAILY_REPORT_SUBMITTED: "DAILY_REPORT_SUBMITTED",
  WEEKLY_REVIEW_SUBMITTED: "WEEKLY_REVIEW_SUBMITTED",
  MONTHLY_REVIEW_SUBMITTED: "MONTHLY_REVIEW_SUBMITTED",
  CONFIG_UPDATED: "CONFIG_UPDATED",
} as const;
export type AuditActionValue = (typeof AuditAction)[keyof typeof AuditAction];

export const TeamEvent = {
  TASK_CREATED: "TEAM_TASK_CREATED",
  TASK_COMPLETED: "TEAM_TASK_COMPLETED",
  TASK_BLOCKED: "TEAM_TASK_BLOCKED",
  GOAL_CREATED: "TEAM_GOAL_CREATED",
  GOAL_COMPLETED: "TEAM_GOAL_COMPLETED",
  MISSION_CREATED: "TEAM_MISSION_CREATED",
  MISSION_COMPLETED: "TEAM_MISSION_COMPLETED",
  DAILY_REPORT_SUBMITTED: "TEAM_DAILY_REPORT_SUBMITTED",
  WEEKLY_REVIEW_SUBMITTED: "TEAM_WEEKLY_REVIEW_SUBMITTED",
  BLOCKER_CREATED: "TEAM_BLOCKER_CREATED",
  BLOCKER_RESOLVED: "TEAM_BLOCKER_RESOLVED",
} as const;
export type TeamEventValue = (typeof TeamEvent)[keyof typeof TeamEvent];

export type RecordInput = {
  actorId: string | null;
  action: AuditActionValue;
  entityType: string;
  entityId: string;
  metadata?: Prisma.InputJsonValue;
  event?: TeamEventValue;
  eventProperties?: Prisma.InputJsonValue;
};

/** Écrit l'entrée d'audit (et l'événement produit associé) — à appeler dans la transaction métier. */
export async function record(db: DbClient, input: RecordInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: input.metadata,
    },
  });

  if (input.event) {
    await db.productEvent.create({
      data: {
        name: input.event,
        actorId: input.actorId,
        properties: input.eventProperties ?? { entityType: input.entityType, entityId: input.entityId },
      },
    });
  }
}

export const NotificationType = {
  TASK_ASSIGNED: "TASK_ASSIGNED",
  BLOCKER_ASSIGNED: "BLOCKER_ASSIGNED",
  MISSION_BLOCKED: "MISSION_BLOCKED",
  MISSION_ASSIGNED: "MISSION_ASSIGNED",
} as const;

/** Notification simple en base. N'est pas envoyée à l'auteur de l'action. */
export async function notify(
  db: DbClient,
  input: { recipientIds: string[]; actorId: string | null; type: string; title: string; link?: string },
): Promise<void> {
  const recipients = [...new Set(input.recipientIds)].filter((recipientId) => recipientId !== input.actorId);
  if (recipients.length === 0) return;
  await db.notification.createMany({
    data: recipients.map((recipientId) => ({
      recipientId,
      type: input.type,
      title: input.title,
      link: input.link,
    })),
  });
}
