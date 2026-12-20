export type TeamErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "NOT_CONFIGURED";

const STATUS: Record<TeamErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  CONFLICT: 409,
  NOT_CONFIGURED: 503,
};

export class TeamError extends Error {
  readonly code: TeamErrorCode;
  readonly status: number;

  constructor(code: TeamErrorCode, message: string) {
    super(message);
    this.name = "TeamError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export const unauthorized = (message = "Connexion requise.") => new TeamError("UNAUTHORIZED", message);
export const forbidden = (message = "Action non autorisée.") => new TeamError("FORBIDDEN", message);
/** Utilisé aussi pour les ressources non visibles : ne révèle pas leur existence. */
export const notFound = (message = "Ressource introuvable.") => new TeamError("NOT_FOUND", message);
export const invalid = (message: string) => new TeamError("VALIDATION", message);
export const conflict = (message: string) => new TeamError("CONFLICT", message);
