import type { DomainId, SyllabusConcept, SyllabusData, SyllabusDomain } from "../shared/types.ts";
import { HttpError } from "./util.ts";

export interface Catalog {
  data: SyllabusData;
  concepts: SyllabusConcept[];
  byId: Map<string, SyllabusConcept>;
  domains: SyllabusDomain[];
  domainById: Map<DomainId, SyllabusDomain>;
}

export function buildCatalog(data: SyllabusData): Catalog {
  return {
    data,
    concepts: data.concepts,
    byId: new Map(data.concepts.map((c) => [c.id, c])),
    domains: data.domains,
    domainById: new Map(data.domains.map((d) => [d.id, d])),
  };
}

export function requireConcept(catalog: Catalog, conceptId: string): SyllabusConcept {
  const concept = catalog.byId.get(conceptId);
  if (!concept) {
    throw new HttpError(404, `Unknown concept: ${conceptId}`);
  }
  return concept;
}

export function domainWeight(domain: SyllabusDomain): number {
  return (domain.weightMin + domain.weightMax) / 2;
}

export function relatedConcepts(
  catalog: Catalog,
  concept: SyllabusConcept,
  count: number,
  focusIds: readonly string[] = [],
): SyllabusConcept[] {
  const out: SyllabusConcept[] = [];
  const seen = new Set<string>([concept.id]);
  const push = (c: SyllabusConcept | undefined) => {
    if (c && !seen.has(c.id) && out.length < count) {
      seen.add(c.id);
      out.push(c);
    }
  };
  for (const id of focusIds) {
    push(catalog.byId.get(id));
  }
  for (const id of concept.lookalikeIds) {
    push(catalog.byId.get(id));
  }
  for (const c of catalog.concepts) {
    if (c.lookalikeIds.includes(concept.id)) {
      push(c);
    }
  }
  for (const c of catalog.concepts) {
    if (c.domainId === concept.domainId) {
      push(c);
    }
  }
  for (const c of catalog.concepts) {
    push(c);
  }
  return out;
}

export function allocateByWeight(
  catalog: Catalog,
  total: number,
  available: Map<DomainId, number>,
): Map<DomainId, number> {
  const result = new Map<DomainId, number>(catalog.domains.map((d) => [d.id, 0]));
  const capacity = [...available.values()].reduce((a, b) => a + b, 0);
  let remaining = Math.min(total, capacity);
  while (remaining > 0) {
    const open = catalog.domains.filter(
      (d) => (result.get(d.id) ?? 0) < (available.get(d.id) ?? 0),
    );
    if (open.length === 0) {
      break;
    }
    const weightSum = open.reduce((s, d) => s + domainWeight(d), 0);
    const shares = open.map((d) => {
      const exact = (remaining * domainWeight(d)) / weightSum;
      const room = (available.get(d.id) ?? 0) - (result.get(d.id) ?? 0);
      return { d, exact, base: Math.min(room, Math.floor(exact)), room };
    });
    let assigned = 0;
    for (const s of shares) {
      result.set(s.d.id, (result.get(s.d.id) ?? 0) + s.base);
      assigned += s.base;
    }
    let left = remaining - assigned;
    const byRemainder = [...shares].sort((a, b) => b.exact - b.base - (a.exact - a.base));
    for (const s of byRemainder) {
      if (left <= 0) {
        break;
      }
      if ((result.get(s.d.id) ?? 0) < (available.get(s.d.id) ?? 0)) {
        result.set(s.d.id, (result.get(s.d.id) ?? 0) + 1);
        left -= 1;
        assigned += 1;
      }
    }
    if (assigned === 0) {
      break;
    }
    remaining -= assigned;
  }
  return result;
}
