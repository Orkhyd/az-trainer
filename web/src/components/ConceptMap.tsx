import type { ConceptProgressItem, DomainId } from "../../../shared/types.ts";
import { DOMAIN_IDS } from "../../../shared/types.ts";
import { cx, DOMAIN_META, isDue, isSolid, STAGE_META } from "../lib/format.ts";

const COLUMNS: Record<DomainId, [string, string]> = {
  "cloud-concepts": ["Cloud", " concepts"],
  "architecture-services": ["Architecture", ""],
  "management-governance": ["Governance", ""],
};

function cellTone(concept: ConceptProgressItem, now: number): string {
  if (isDue(concept, now)) {
    return "bg-amber-300";
  }
  return concept.reviewCount === 0 ? "bg-slate-800" : STAGE_META[concept.stage].map;
}

export function ConceptMap({
  concepts,
  currentId,
  hideCurrentTitle,
}: {
  concepts: ConceptProgressItem[];
  currentId: string | null;
  hideCurrentTitle: boolean;
}) {
  const now = Date.now();
  const groups = DOMAIN_IDS.map((id) => ({
    id,
    items: concepts.filter((c) => c.domainId === id),
  })).filter((group) => group.items.length > 0);
  return (
    <section
      aria-label="Where you are"
      className="mx-auto grid w-full max-w-[1240px] gap-2.5 md:gap-5"
      style={{ gridTemplateColumns: groups.map((g) => `${g.items.length}fr`).join(" ") }}
    >
      {groups.map(({ id, items }) => (
        <a
          key={id}
          href="#/dashboard"
          className="group block min-w-0 rounded-md"
          aria-label={`${DOMAIN_META[id].short}: ${items.filter(isSolid).length} of ${items.length} solid. Open progress`}
        >
          <span className="mb-1.5 flex flex-wrap justify-between gap-x-2 text-xs font-semibold text-slate-400 group-hover:text-slate-100 md:text-[15px]">
            <span className="truncate">
              {COLUMNS[id][0]}
              <span className="max-md:hidden">{COLUMNS[id][1]}</span>
            </span>
            <span className="whitespace-nowrap text-slate-100 tabular-nums">
              {items.filter(isSolid).length} of {items.length}
              <span className="max-md:hidden"> solid</span>
            </span>
          </span>
          <span className="flex flex-wrap gap-0.5 md:gap-[3px]" aria-hidden="true">
            {items.map((c) => {
              const current = c.conceptId === currentId;
              return (
                <span
                  key={c.conceptId}
                  title={current && hideCurrentTitle ? "This question" : c.title}
                  className={cx(
                    "h-3 max-w-[26px] flex-[1_0_7px] rounded-[3px] md:h-[26px] md:flex-[1_0_9px]",
                    cellTone(c, now),
                    current && "outline-2 outline-offset-1 outline-white md:outline-3",
                  )}
                />
              );
            })}
          </span>
        </a>
      ))}
    </section>
  );
}
