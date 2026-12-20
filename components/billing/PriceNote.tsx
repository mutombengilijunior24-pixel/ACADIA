import type { AccessState } from "@/lib/core/billing/access";

/** Annonce du prix avant l'étape payante : l'étudiant le connaît avant d'y arriver. Rien si l'accès est ouvert. */
export function PriceNote({ state }: { state: AccessState | null }) {
  if (!state?.offer) return null;
  const waiting = state.offer.declaration?.status === "a_verifier";
  return (
    <p className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3 text-sm text-indigo-950" role="note">
      {state.key === "INTERPRETATION" ? "Tout ce qui précède est gratuit. " : "La préparation est gratuite. "}
      {waiting ? (
        "Votre paiement est en vérification."
      ) : (
        <>
          {state.key === "INTERPRETATION" ? "Voir vos résultats et télécharger votre chapitre" : "Publier et recevoir les réponses"} : <span className="font-bold">{state.offer.due}</span> pour ce sujet, par Mobile Money.
        </>
      )}
    </p>
  );
}
