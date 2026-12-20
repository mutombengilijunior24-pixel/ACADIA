import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient, type Prisma } from "@/lib/generated/team/client";
import { TeamError } from "@/lib/team/errors";

/** Client Prisma complet (hors transaction). */
export type Db = PrismaClient;

/** Client utilisable dans une transaction interactive ou en dehors. */
export type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Schéma PostgreSQL dédié au Team OS.
 * La base Supabase est partagée avec le backend ACADIA (schéma `public`, son propre
 * historique Prisma) : Team OS vit dans un schéma isolé, avec ses propres migrations.
 */
export const TEAM_OS_SCHEMA = process.env.TEAM_OS_DB_SCHEMA || "team_os";

/**
 * Délais des transactions interactives. Les valeurs par défaut de Prisma (2 s pour obtenir
 * une connexion, 5 s d'exécution) sont trop courtes à travers le pooler Supabase depuis une
 * connexion lente : constaté en conditions réelles (« Unable to start a transaction »).
 */
export const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

const globalForPrisma = globalThis as unknown as { acadiaPrisma?: PrismaClient };

/**
 * Connexion chiffrée vers une base distante, comme le fait déjà le client principal d'ACADIA
 * (Prisma chiffre par défaut ; le pilote `pg`, non). Une base locale reste sans chiffrement,
 * et un `sslmode` strict écrit dans l'URL (verify-full…) est respecté tel quel.
 */
export function connectionOptions(connectionString: string) {
  const url = new URL(connectionString);
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return { connectionString };
  const mode = url.searchParams.get("sslmode");
  if (mode && !["prefer", "require"].includes(mode)) return { connectionString };
  url.searchParams.delete("sslmode");
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: false } };
}

/**
 * Client Prisma partagé : singleton par processus (et entre rechargements en développement).
 * DATABASE_URL : URL Postgres/Supabase (pooler « transaction » recommandé en serverless).
 */
export function getDb(): PrismaClient {
  if (globalForPrisma.acadiaPrisma) return globalForPrisma.acadiaPrisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new TeamError("NOT_CONFIGURED", "DATABASE_URL n'est pas configurée pour le Team OS.");
  }

  const client = new PrismaClient({
    // Échec rapide (10 s) plutôt qu'un blocage jusqu'au délai TCP du système en cas de réseau dégradé.
    adapter: new PrismaPg(
      // Connexions conservées 60 s : évite de renégocier TLS (~2 s via le pooler) à chaque page.
      { ...connectionOptions(connectionString), max: 5, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 60_000 },
      { schema: TEAM_OS_SCHEMA },
    ),
    transactionOptions: TRANSACTION_OPTIONS,
  });

  // Toujours réutilisé (production comprise) : un seul pool de connexions par processus.
  // Sans cela, chaque appel créait un nouveau pool et rouvrait des connexions TLS.
  globalForPrisma.acadiaPrisma = client;

  return client;
}
