import type { EditionLink, EditionView, ParticipationView, Service } from "@/lib/api";
import { centsToInput } from "@/lib/format";
import type {
  ContributionKind,
  Issuer,
  ServiceCategory,
  VatRegime,
} from "@/lib/catalog-fields";

export interface ServiceForm {
  id?: string;
  name: string;
  category: ServiceCategory;
  description: string;
}

export function emptyServiceForm(): ServiceForm {
  return { name: "", category: "event", description: "" };
}

export function serviceFormFrom(service: Service): ServiceForm {
  return {
    id: service.id,
    name: service.name,
    category: service.category,
    description: service.description ?? "",
  };
}

export interface EditionForm {
  id?: string;
  serviceId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  location: string;
  issuer: Issuer | "";
  price: string;
  notes: string;
}

export function emptyEditionForm(serviceId: string): EditionForm {
  return {
    serviceId,
    title: "",
    startsOn: "",
    endsOn: "",
    location: "",
    issuer: "",
    price: "",
    notes: "",
  };
}

export function editionFormFrom(edition: EditionView): EditionForm {
  return {
    id: edition.id,
    serviceId: edition.serviceId,
    title: edition.title ?? "",
    startsOn: edition.startsOn,
    endsOn: edition.endsOn ?? "",
    location: edition.location ?? "",
    issuer: edition.issuer ?? "",
    price: centsToInput(edition.priceCents),
    notes: edition.notes ?? "",
  };
}

export interface EditionLinkForm {
  id?: string;
  name: string;
  description: string;
  url: string;
}

export function emptyEditionLinkForm(): EditionLinkForm {
  return { name: "", description: "", url: "" };
}

export function editionLinkFormFrom(link: EditionLink): EditionLinkForm {
  return {
    id: link.id,
    name: link.name,
    description: link.description ?? "",
    url: link.url,
  };
}

export interface EnrolForm {
  memberId: string;
  kind: ContributionKind;
  amount: string;
  notes: string;
}

export function emptyEnrol(): EnrolForm {
  return { memberId: "", kind: "standard", amount: "", notes: "" };
}

export interface ParticipationForm {
  id: string;
  name: string;
  kind: ContributionKind;
  amount: string;
  notes: string;
  vatRegime: VatRegime | "";
  vatNote: string;
  basis: string | null;
  cancelled: boolean;
}

export function participationFormFrom(participation: ParticipationView): ParticipationForm {
  return {
    id: participation.id,
    name: participation.member.name,
    kind: participation.contributionKind,
    amount: centsToInput(participation.amountCents),
    notes: participation.notes ?? "",
    vatRegime: "",
    vatNote: "",
    basis: participation.vatBasis,
    cancelled: Boolean(participation.cancelledAt),
  };
}
