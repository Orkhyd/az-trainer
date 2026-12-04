import { Check, ShieldAlert, X } from "lucide-react";
import type {
  AdversarialTrapCard,
  CardAnswer,
  ContrastDrillCard,
  ExamMcqCard,
  MentalModelCard,
  StudyCard,
  YesNoTripletCard,
} from "../../../shared/types.ts";
import { cx } from "../lib/format.ts";
import { DictationArea, Kbd } from "./ui.tsx";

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

export function optionByDigit(card: StudyCard, digit: number): string | null {
  if (card.format !== "exam_mcq") {
    return null;
  }
  return card.options[digit - 1]?.id ?? null;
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
}

function Scenario({ text }: { text: string }) {
  return (
    <p className="max-w-[72ch] text-[15px] leading-relaxed text-pretty whitespace-pre-line text-slate-300">
      {text}
    </p>
  );
}

function Prompt({ text }: { text: string }) {
  return (
    <p className="max-w-[68ch] text-base leading-relaxed font-medium text-pretty whitespace-pre-line text-slate-50 md:text-lg">
      {text}
    </p>
  );
}

function MentalModelBody({ card, draft, onDraft, disabled }: BodyProps<MentalModelCard>) {
  return (
    <div className="flex flex-col gap-4">
      <Prompt text={card.prompt} />
      <DictationArea
        value={draft.text}
        onValueChange={(text) => onDraft((d) => ({ ...d, text }))}
        autoFocusDesktop
        disabled={disabled}
        placeholder="Explain it in your own words: what it is, why it exists, when you would use it…"
        aria-label="Your explanation"
      />
    </div>
  );
}

function ContrastBody({ card, draft, onDraft, disabled }: BodyProps<ContrastDrillCard>) {
  const assigned = card.items.filter((i) => draft.assignments[i.id]).length;
  return (
    <div className="flex flex-col gap-4">
      <Prompt text={card.prompt} />
      <p className="text-xs text-slate-400 tabular-nums" aria-live="polite">
        Assign each statement to a concept · {assigned}/{card.items.length} assigned
      </p>
      <ol className="flex flex-col divide-y divide-slate-800 border-y border-slate-800">
        {card.items.map((item, idx) => {
          const current = draft.assignments[item.id];
          return (
            <li key={item.id} className="py-3">
              <p
                className={cx(
                  "mb-3 flex gap-2 text-[15px] leading-relaxed transition-colors",
                  current ? "text-slate-400" : "text-slate-100",
                )}
              >
                <span className="w-4 shrink-0 pt-px text-xs text-faint tabular-nums">
                  {idx + 1}.
                </span>
                {item.text}
              </p>
              <div className="flex flex-wrap gap-2 pl-6">
                {card.choices.map((choice) => {
                  const active = current === choice.conceptId;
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
                        "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors md:min-h-9",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                        active
                          ? "border-sky-400 bg-sky-500/20 text-sky-100"
                          : "border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800",
                      )}
                    >
                      {choice.label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function McqBody({
  card,
  draft,
  onDraft,
  disabled,
  showKeys,
}: BodyProps<ExamMcqCard> & { showKeys: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <Scenario text={card.scenario} />
      <Prompt text={card.prompt} />
      {card.multiSelect ? (
        <p className="text-xs font-medium text-amber-300">
          Select all that apply · each correct selection is required
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        {card.options.map((option, idx) => {
          const active = draft.selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onDraft((d) => toggleOption(card, d, option.id))}
              className={cx(
                "flex min-h-12 items-start gap-3 rounded-lg border px-3 py-3 text-left text-[15px] leading-snug transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                active
                  ? "border-sky-400 bg-sky-500/15 text-slate-50"
                  : "border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-600 hover:bg-slate-800/70",
              )}
            >
              <span
                className={cx(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border text-xs font-semibold",
                  card.multiSelect ? "rounded-md" : "rounded-full",
                  active
                    ? "border-sky-400 bg-sky-400 text-slate-950"
                    : "border-slate-600 text-slate-400",
                )}
              >
                {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
              </span>
              <span className="flex-1">{option.text}</span>
              {showKeys && idx < 9 ? (
                <span className="hidden md:inline">
                  <Kbd>{idx + 1}</Kbd>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YesNoBody({ card, draft, onDraft, disabled }: BodyProps<YesNoTripletCard>) {
  const set = (idx: number, value: boolean) => {
    onDraft((d) => {
      const next: [YesNo, YesNo, YesNo] = [...d.yesNo];
      next[idx] = value;
      return { ...d, yesNo: next };
    });
  };
  return (
    <div className="flex flex-col gap-4">
      <Scenario text={card.scenario} />
      <Prompt text={card.prompt} />
      <p className="flex items-center gap-2 text-xs font-medium text-amber-300">
        <ShieldAlert className="h-4 w-4" aria-hidden="true" />0 partial credit (AZ-900 rule): all
        three must be right
      </p>
      <ul className="flex flex-col divide-y divide-slate-800 border-y border-slate-800">
        {card.statements.map((statement, idx) => {
          const value = draft.yesNo[idx];
          return (
            <li
              key={statement.id}
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:gap-4"
            >
              <p className="flex-1 text-[15px] leading-relaxed text-slate-200">{statement.text}</p>
              <div className="grid grid-cols-2 gap-2 sm:w-44">
                <button
                  type="button"
                  aria-label={`Statement ${idx + 1}: Yes`}
                  aria-pressed={value === true}
                  disabled={disabled}
                  onClick={() => set(idx, true)}
                  className={cx(
                    "flex min-h-11 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors md:min-h-9",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                    value === true
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800",
                  )}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Yes
                </button>
                <button
                  type="button"
                  aria-label={`Statement ${idx + 1}: No`}
                  aria-pressed={value === false}
                  disabled={disabled}
                  onClick={() => set(idx, false)}
                  className={cx(
                    "flex min-h-11 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors md:min-h-9",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                    value === false
                      ? "border-rose-400 bg-rose-500/20 text-rose-200"
                      : "border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800",
                  )}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  No
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TrapBody({ card, draft, onDraft, disabled }: BodyProps<AdversarialTrapCard>) {
  return (
    <div className="flex flex-col gap-4">
      <figure className="rounded-lg bg-rose-500/10 p-4">
        <figcaption className="mb-2 flex items-center gap-2 text-sm font-semibold text-rose-300">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          Spot the lie
        </figcaption>
        <blockquote className="max-w-[68ch] text-base leading-relaxed text-pretty text-rose-50 md:text-lg">
          {card.flawedClaim}
        </blockquote>
      </figure>
      <Prompt text={card.prompt} />
      <DictationArea
        value={draft.text}
        onValueChange={(text) => onDraft((d) => ({ ...d, text }))}
        autoFocusDesktop
        disabled={disabled}
        placeholder="What exactly is wrong, and what is actually true?"
        aria-label="Your rebuttal"
      />
    </div>
  );
}

export function CardBody({
  card,
  draft,
  onDraft,
  disabled,
  showKeys = true,
}: {
  card: StudyCard;
  draft: Draft;
  onDraft: DraftUpdate;
  disabled?: boolean;
  showKeys?: boolean;
}) {
  switch (card.format) {
    case "mental_model":
      return <MentalModelBody card={card} draft={draft} onDraft={onDraft} disabled={disabled} />;
    case "contrast_drill":
      return <ContrastBody card={card} draft={draft} onDraft={onDraft} disabled={disabled} />;
    case "exam_mcq":
      return (
        <McqBody
          card={card}
          draft={draft}
          onDraft={onDraft}
          disabled={disabled}
          showKeys={showKeys}
        />
      );
    case "yes_no_triplet":
      return <YesNoBody card={card} draft={draft} onDraft={onDraft} disabled={disabled} />;
    case "adversarial_trap":
      return <TrapBody card={card} draft={draft} onDraft={onDraft} disabled={disabled} />;
  }
}

export const FORMAT_LABEL: Record<StudyCard["format"], string> = {
  mental_model: "Mental model",
  contrast_drill: "Contrast drill",
  exam_mcq: "Exam question",
  yes_no_triplet: "Yes / No triplet",
  adversarial_trap: "Adversarial trap",
};
