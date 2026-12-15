// Formas de los datos de Revisión de Fotos (ver PhotoReviewPanel.jsx).
// Funciones puras para poder probarlas solas. Solo nombres de Líder y
// Coordinador — nunca su teléfono/dirección/email: este panel lo usa también
// el rol Revisor, que no tiene por qué ver el directorio de la organización.
import type { Affiliate } from './affiliate.entity.js';

export function toReviewRow(a: Affiliate) {
  return {
    personCedula: a.personCedula,
    person: { firstName: a.person.firstName, lastName: a.person.lastName, phone: a.person.phone, address: a.person.address },
    photoPath: a.photoPath,
    photoStatus: a.photoStatus,
    votingPlace: a.votingPlace,
    votingTable: a.votingTable,
    reviewedAt: a.reviewedAt,
    reviewedByPerson: a.reviewedByPerson ? { firstName: a.reviewedByPerson.firstName, lastName: a.reviewedByPerson.lastName } : null,
    leader: a.leader
      ? {
          personCedula: a.leader.personCedula,
          person: { firstName: a.leader.person.firstName, lastName: a.leader.person.lastName },
          coordinator: a.leader.coordinator
            ? {
                personCedula: a.leader.coordinator.personCedula,
                person: { firstName: a.leader.coordinator.person.firstName, lastName: a.leader.coordinator.person.lastName },
              }
            : null,
        }
      : null,
  };
}

export interface ReviewSummaryRow {
  leaderCedula: string;
  leaderName: string;
  coordinatorCedula: string | null;
  coordinatorName: string;
  total: number;
  approved: number;
  rejected: number;
  uploaded: number;
  noPhoto: number;
}

const n = (v: string | number | null | undefined) => Number(v ?? 0) || 0;

// Mismos textos que usaba la pantalla para los que no tienen líder/coordinador.
export function toReviewSummaryRow(r: Record<string, string | number | null>): ReviewSummaryRow {
  return {
    leaderCedula: String(r.leaderCedula),
    leaderName: r.leaderFirstName ? `${r.leaderFirstName} ${r.leaderLastName ?? ''}`.trim() : 'Sin líder',
    coordinatorCedula: r.coordinatorFirstName ? String(r.coordinatorCedula) : null,
    coordinatorName: r.coordinatorFirstName ? `${r.coordinatorFirstName} ${r.coordinatorLastName ?? ''}`.trim() : 'Sin coordinador',
    total: n(r.total),
    approved: n(r.approved),
    rejected: n(r.rejected),
    uploaded: n(r.uploaded),
    noPhoto: n(r.noPhoto),
  };
}

// Lo que vuelve al decidir una foto (aprobar, rechazar o volver a «por validar»): solo lo que pinta la
// pantalla (PhotoReviewPanel.jsx), nunca la ficha. Antes volvía el afiliado con su persona entera
// (correo, nacimiento, otro celular, ubicación, quién lo digitó…) también al Revisor (hallazgo n.º 106).
export interface ReviewDecisionView {
  personCedula: string;
  photoStatus: Affiliate['photoStatus'];
  reviewedAt: Date | null;
  reviewedByPerson: { firstName: string; lastName: string } | null;
}

export function toReviewDecision(a: Affiliate | null): ReviewDecisionView | null {
  if (!a) return null;
  return {
    personCedula: a.personCedula,
    photoStatus: a.photoStatus,
    reviewedAt: a.reviewedAt ?? null,
    reviewedByPerson: a.reviewedByPerson ? { firstName: a.reviewedByPerson.firstName, lastName: a.reviewedByPerson.lastName } : null,
  };
}
