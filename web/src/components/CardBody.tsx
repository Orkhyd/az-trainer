import { Check, X } from "lucide-react";
import type {
  AdversarialTrapCard,
  AnswerBreakdown,
  CardAnswer,
  ContrastDrillCard,
  ExamMcqCard,
  MentalModelCard,
  StudyCard,
  YesNoTripletCard,
} from "../../../shared/types.ts";
import { cx } from "../lib/format.ts";
import { DictationArea } from "./ui.tsx";

export type YesNo = boolean | null;

export type DraftUpdate = (update: (prev: Draft) => Draft) => void;

export interface Draft {
  text: string;
  assignments: Record<string, string>;
  selected: string[];
  yesNo: [YesNo, YesNo, YesNo];
}

export function emptyDraft(): Draft {
  return { text: "", assignments: {}, selected: [], yesNo: [null, null, null] };
}

export type ExamCard = ExamMcqCard | YesNoTripletCard;
export type ExamAnswer = Extract<CardAnswer, { format: "exam_mcq" | "yes_no_triplet" }>;

export function buildAnswer(card: StudyCard, draft: Draft): CardAnswer | null {
  switch (card.format) {
    case "mental_model":
    case "adversarial_trap": {
      const text = draft.text.trim();
      return text ? { format: card.format, text } : null;
    }
    case "contrast_drill": {
      const complete = card.items.every((item) => draft.assignments[item.id]);
      return complete ? { format: "contrast_drill", assignments: { ...draft.assignments } } : null;
    }
    case "exam_mcq":
      return draft.selected.length > 0
        ? { format: "exam_mcq", selectedOptionIds: [...draft.selected] }
        : null;
    case "yes_no_triplet": {
      const [a, b, c] = draft.yesNo;
      return a === null || b === null || c === null
        ? null
        : { format: "yes_no_triplet", answers: [a, b, c] };
    }
  }
}

export function buildExamAnswer(card: ExamCard, draft: Draft): ExamAnswer | null {
  const answer = buildAnswer(card, draft);
  return answer && (answer.format === "exam_mcq" || answer.format === "yes_no_triplet")
    ? answer
    : null;
}

export function toggleOption(card: ExamMcqCard, draft: Draft, optionId: string): Draft {
  if (!card.multiSelect) {
    return { ...draft, selected: draft.selected[0] === optionId ? [] : [optionId] };
  }
  const has = draft.selected.includes(optionId);
  return {
    ...draft,
    selected: has ? draft.selected.filter((id) => id !== optionId) : [...draft.selected, optionId],
  };
}

const LETTERS = "ABCDEFGHI";

export function optionByLetter(card: StudyCard, key: string): string | null {
  if (card.format !== "exam_mcq" || key.length !== 1) {
    return null;
  }
  return card.options[LETTERS.indexOf(key.toUpperCase())]?.id ?? null;
}

export function draftFromExamAnswer(answer: ExamAnswer | undefined): Draft {
  const draft = emptyDraft();
  if (!answer) {
    return draft;
  }
  if (answer.format === "exam_mcq") {
    return { ...draft, selected: [...answer.selectedOptionIds] };
  }
  return { ...draft, yesNo: [...answer.answers] };
}

interface BodyProps<C extends StudyCard> {
  card: C;
  draft: Draft;
  onDraft: DraftUpdate;
  disabled?: boolean;
  breakdown?: AnswerBreakdown | null;
}

function stemSize(text: string): string {
  if (text.length <= 80) {
    return "text-[clamp(28px,3.7vw,52px)] leading-[1.07]";
  }
  return text.length <= 170
    ? "text-[clamp(25px,2.8vw,40px)] leading-[1.12]"
    : "text-[clamp(22px,2vw,30px)] leading-[1.25]";
}

function Stem({ lead, text }: { lead?: string; text: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      {lead ? (
        <p className="max-w-[46em] text-[clamp(18px,1.6vw,23px)] leading-[1.4] text-pretty whitespace-pre-line text-slate-200">
          {lead}
        </p>
      ) : null}
      <h1
        className={cx(
          "max-w-[22em] font-bold tracking-[-0.03em] text-balance whitespace-pre-line",
          stemSize(text),
        )}
      >
        {text}
      </h1>
    </div>
  );
}

function MentalModelBody({ card, draft, onDraft, disabled }: BodyProps<MentalModelCard>) {
  return (
    <DictationArea
      value={draft.text}
      onValueChange={(text) => onDraft((d) => ({ ...d, text }))}
      autoFocusDesktop
      disabled={disabled}
      placeholder="What it is, why it exists, when you would use it"
      aria-label={`Your explanation. ${card.prompt}`}
    />
  );
}

function verdictTone(right: boolean, chosen: boolean): string {
  if (right) {
    return "border-emerald-400 bg-right";
  }
  return chosen ? "border-rose-400 bg-wrong" : "border-slate-800 bg-transparent";
}

function ContrastBody({ card, draft, onDraft, disabled, breakdown }: BodyProps<ContrastDrillCard>) {
  const mapping = breakdown?.format === "contrast_drill" ? breakdown.mapping : null;
  return (
    <ol className="flex flex-col gap-2.5">
      {card.items.map((item) => {
        const current = draft.assignments[item.id];
        const truth = mapping?.[item.id];
        return (
          <li
            key={item.id}
            className="grid items-center gap-x-6 gap-y-3 rounded-[14px] bg-slate-900 p-4 lg:grid-cols-[minmax(0,1fr)_auto]"
          >
            <p className="text-[18px] leading-snug text-pretty text-slate-100">{item.text}</p>
            <div className="flex flex-wrap gap-1.5 lg:max-w-[34em] lg:justify-end">
              {card.choices.map((choice) => {
                const active = current === choice.conceptId;
                const right = truth === choice.conceptId;
                return (
                  <button
                    key={choice.conceptId}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() =>
                      onDraft((d) => ({
                        ...d,
                        assignments: { ...d.assignments, [item.id]: choice.conceptId },
                      }))
                    }
                    className={cx(
                      "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border-2 px-3 text-base leading-tight font-semibold transition-colors max-lg:flex-[1_1_40%]",
                      truth
                        ? cx(verdictTone(right, active), !right && !active && "text-slate-400")
                        : active
                          ? "border-sky-400 bg-slate-800 text-slate-100"
                          : "border-transparent bg-slate-800 text-slate-300 enabled:hover:border-sky-400",
                    )}
                  >
                    {truth && right ? <Check className="h-4 w-4" aria-label="Right" /> : null}
                    {truth && active && !right ? (
                      <X className="h-4 w-4" aria-label="Wrong" />
                    ) : null}
                    {choice.label}
                  </button>
                );
              })}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function optionColumns(card: ExamMcqCard, narrow: boolean): string {
  const long = card.options.some((o) => o.text.length > 60);
  if (long || narrow) {
    return "md:grid-cols-2";
  }
  return card.options.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2 xl:grid-cols-4";
}

function McqBody({
  card,
  draft,
  onDraft,
  disabled,
  breakdown,
  onPick,
  narrow,
}: BodyProps<ExamMcqCard> & {
  onPick?: ((optionId: string) => void) | undefined;
  narrow: boolean;
}) {
  const verdicts =
    breakdown?.format === "exam_mcq" ? new Map(breakdown.options.map((o) => [o.id, o])) : null;
  const long = card.options.some((o) => o.text.length > 60);
  return (
    <div className="flex flex-col gap-3.5">
      {card.multiSelect ? (
        <p className="text-base font-semibold text-amber-300">
          Pick every right answer. One missing counts as wrong.
        </p>
      ) : null}
      <div className={cx("grid gap-2 md:gap-3.5", optionColumns(card, narrow))}>
        {card.options.map((option, idx) => {
          const active = draft.selected.includes(option.id);
          const verdict = verdicts?.get(option.id);
          const missed = card.multiSelect && verdict?.correct === true && !active;
          const why = missed ? "You missed this one." : verdict?.why;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              aria-keyshortcuts={LETTERS[idx]}
              disabled={disabled}
              onClick={() =>
                onPick ? onPick(option.id) : onDraft((d) => toggleOption(card, d, option.id))
              }
              className={cx(
                "flex min-h-16 flex-row flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border-2 p-3.5 text-left font-semibold transition-colors md:flex-col md:flex-nowrap md:items-start md:gap-3 md:p-5",
                long ? "text-[18px] leading-snug" : "text-[19px] leading-[1.2] md:text-[21px]",
                long || verdict ? null : "md:min-h-[126px] md:justify-between",
                verdict
                  ? verdictTone(verdict.correct, active)
                  : active
                    ? "border-sky-400 bg-slate-800"
                    : "border-transparent bg-slate-900 enabled:hover:border-sky-400",
              )}
            >
              <span
                aria-hidden="true"
                className={cx(
                  "grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[5px] text-sm",
                  verdict?.correct
                    ? "bg-emerald-400 text-on-sky"
                    : verdict && active
                      ? "bg-rose-400 text-on-sky"
                      : active
                        ? "bg-sky-400 text-on-sky"
                        : "bg-slate-800 text-slate-400",
                )}
              >
                {verdict?.correct || (!verdict && active) ? (
                  <Check className="h-4 w-4" strokeWidth={3} />
                ) : verdict && active ? (
                  <X className="h-4 w-4" strokeWidth={3} />
                ) : (
                  LETTERS[idx]
                )}
              </span>
              <span className="min-w-0 max-md:flex-1">
                {verdict ? (
                  <span className="sr-only">{verdict.correct ? "Right answer: " : "Wrong: "}</span>
                ) : null}
                {option.text}
              </span>
              {why ? (
                <span className="text-base leading-[1.4] font-normal max-md:basis-full text-pretty text-slate-300">
                  {why}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YesNoBody({ card, draft, onDraft, disabled, breakdown }: BodyProps<YesNoTripletCard>) {
  const verdicts = breakdown?.format === "yes_no_triplet" ? breakdown.statements : null;
  const set = (idx: number, value: boolean) => {
    onDraft((d) => {
      const next: [YesNo, YesNo, YesNo] = [...d.yesNo];
      next[idx] = value;
      return { ...d, yesNo: next };
    });
  };
  return (
    <ul className="flex flex-col gap-2.5">
      {card.statements.map((statement, idx) => {
        const value = draft.yesNo[idx];
        const verdict = verdicts?.[idx];
        return (
          <li
            key={statement.id}
            className="grid items-center gap-x-6 gap-y-3 rounded-[14px] bg-slate-900 p-4 md:grid-cols-[minmax(0,1fr)_auto]"
          >
            <div>
              <p className="text-[18px] leading-snug text-pretty">{statement.text}</p>
              {verdict?.why ? (
                <p className="mt-1.5 text-base text-pretty text-slate-300">{verdict.why}</p>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-1.5 md:w-44">
              {[true, false].map((choice) => {
                const active = value === choice;
                const right = verdict?.answer === choice;
                return (
                  <button
                    key={String(choice)}
                    type="button"
                    aria-label={`Statement ${idx + 1}: ${choice ? "Yes" : "No"}`}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => set(idx, choice)}
                    className={cx(
                      "flex min-h-12 items-center justify-center gap-1.5 rounded-lg border-2 text-base font-semibold transition-colors",
                      verdict
                        ? cx(verdictTone(right, active), !right && !active && "text-slate-400")
                        : active
                          ? "border-sky-400 bg-slate-800"
                          : "border-transparent bg-slate-800 text-slate-300 enabled:hover:border-sky-400",
                    )}
                  >
                    {verdict && right ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                    {verdict && active && !right ? (
                      <X className="h-4 w-4" aria-hidden="true" />
                    ) : null}
                    {choice ? "Yes" : "No"}
                  </button>
                );
              })}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TrapBody({ draft, onDraft, disabled }: BodyProps<AdversarialTrapCard>) {
  return (
    <DictationArea
      value={draft.text}
      onValueChange={(text) => onDraft((d) => ({ ...d, text }))}
      autoFocusDesktop
      disabled={disabled}
      placeholder="What is wrong, and what is true instead"
      aria-label="What is wrong with this claim"
    />
  );
}

export function CardStem({ card }: { card: StudyCard }) {
  switch (card.format) {
    case "exam_mcq":
    case "yes_no_triplet":
      return <Stem lead={card.scenario} text={card.prompt} />;
    case "adversarial_trap":
      return (
        <div className="flex flex-col gap-3.5">
          <p className="max-w-[46em] text-[clamp(18px,1.6vw,23px)] leading-[1.4] text-pretty text-slate-200">
            {card.prompt}
          </p>
          <blockquote
            className={cx(
              "max-w-[26em] font-bold tracking-[-0.03em] text-pretty text-rose-300",
              stemSize(card.flawedClaim),
            )}
          >
            {card.flawedClaim}
          </blockquote>
        </div>
      );
    default:
      return <Stem text={card.prompt} />;
  }
}

export function CardBody({
  card,
  draft,
  onDraft,
  disabled,
  breakdown,
  onPick,
  narrow = false,
}: {
  card: StudyCard;
  draft: Draft;
  onDraft: DraftUpdate;
  disabled?: boolean;
  breakdown?: AnswerBreakdown | null;
  onPick?: ((optionId: string) => void) | undefined;
  narrow?: boolean;
}) {
  const shared = { draft, onDraft, disabled: disabled ?? false, breakdown: breakdown ?? null };
  switch (card.format) {
    case "mental_model":
      return <MentalModelBody card={card} {...shared} />;
    case "contrast_drill":
      return <ContrastBody card={card} {...shared} />;
    case "exam_mcq":
      return <McqBody card={card} {...shared} onPick={onPick} narrow={narrow} />;
    case "yes_no_triplet":
      return <YesNoBody card={card} {...shared} />;
    case "adversarial_trap":
      return <TrapBody card={card} {...shared} />;
  }
}
