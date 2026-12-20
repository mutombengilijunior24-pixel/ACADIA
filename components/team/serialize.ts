import type { TaskListItem } from "@/lib/team/services/tasks";
import { formatShortDateFr } from "@/lib/team/dates";

import type { TaskDTO } from "./TaskItem";

/** Convertit une tâche serveur en DTO minimal pour les composants client. */
export function toTaskDTO(task: TaskListItem, now: Date, timezone: string): TaskDTO {
  const closed = task.status === "COMPLETED" || task.status === "CANCELLED";
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    kind: task.kind,
    target: task.target,
    progress: task.progress,
    status: task.status,
    priority: task.priority,
    recurrence: task.recurrence,
    required: task.required,
    evidenceRequired: task.evidenceRequired,
    evidenceCount: task._count.evidence,
    expectedOutput: task.expectedOutput,
    actualOutput: task.actualOutput,
    outputAchieved: task.outputAchieved,
    expectedOutcome: task.expectedOutcome,
    actualOutcome: task.actualOutcome,
    outcomeAchieved: task.outcomeAchieved,
    // Les tâches récurrentes ont une échéance implicite (fin de période) : inutile de l'afficher.
    dueLabel: task.recurrence === "ONCE" && task.dueAt ? formatShortDateFr(task.dueAt, timezone) : null,
    overdue: !closed && !!task.dueAt && task.dueAt < now,
    goal: task.goal,
    mission: task.mission,
    orphan: !task.goalId && !task.missionId && !task.essentialOp,
  };
}
