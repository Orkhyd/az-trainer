export const DOMAIN_IDS = [
  "cloud-concepts",
  "architecture-services",
  "management-governance",
] as const;
export type DomainId = (typeof DOMAIN_IDS)[number];

export const MASTERY_STAGES = [1, 2, 3, 4] as const;
export type MasteryStage = (typeof MASTERY_STAGES)[number];

export const CONFIDENCE_LEVELS = ["guess", "unsure", "solid"] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const CARD_FORMATS = [
  "mental_model",
  "contrast_drill",
  "exam_mcq",
  "yes_no_triplet",
  "adversarial_trap",
] as const;
export type CardFormat = (typeof CARD_FORMATS)[number];

export type CardSource = "gemini" | "local";

export type IsoDateTime = string;

export interface SyllabusDomain {
  id: DomainId;
  title: string;
  weightMin: number;
  weightMax: number;
  objectives: string[];
}

export interface SyllabusConcept {
  id: string;
  domainId: DomainId;
  objective: string;
  title: string;
  summary: string;
  facts: string[];
  traps: string[];
  lookalikeIds: string[];
  learnUrl: string;
  keywords: string[];
}

export interface SyllabusData {
  version: string;
  examCode: "AZ-900";
  domains: SyllabusDomain[];
  concepts: SyllabusConcept[];
}

interface StudyCardBase {
  id: string;
  conceptId: string;
  stage: MasteryStage;
  isProveIt: boolean;
  isConfusionDrill: boolean;
  source: CardSource;
  prompt: string;
}

export interface MentalModelCard extends StudyCardBase {
  format: "mental_model";
  expectedKeyPoints: string[];
}

export interface ContrastDrillItem {
  id: string;
  text: string;
}

export interface ContrastDrillChoice {
  conceptId: string;
  label: string;
}

export interface ContrastDrillCard extends StudyCardBase {
  format: "contrast_drill";
  items: ContrastDrillItem[];
  choices: ContrastDrillChoice[];
}

export interface McqOption {
  id: string;
  text: string;
}

export interface ExamMcqCard extends StudyCardBase {
  format: "exam_mcq";
  scenario: string;
  options: McqOption[];
  multiSelect: boolean;
}

export interface YesNoStatement {
  id: string;
  text: string;
}

export interface YesNoTripletCard extends StudyCardBase {
  format: "yes_no_triplet";
  scenario: string;
  statements: [YesNoStatement, YesNoStatement, YesNoStatement];
}

export interface AdversarialTrapCard extends StudyCardBase {
  format: "adversarial_trap";
  flawedClaim: string;
}

export type StudyCard =
  | MentalModelCard
  | ContrastDrillCard
  | ExamMcqCard
  | YesNoTripletCard
  | AdversarialTrapCard;

export type StudyCardOf<F extends CardFormat> = Extract<StudyCard, { format: F }>;

export interface NextCardResponse {
  card: StudyCard | null;
  dueCount: number;
  newCount: number;
}

export type CardAnswer =
  | { format: "mental_model"; text: string }
  | { format: "contrast_drill"; assignments: Record<string, string> }
  | { format: "exam_mcq"; selectedOptionIds: string[] }
  | { format: "yes_no_triplet"; answers: [boolean, boolean, boolean] }
  | { format: "adversarial_trap"; text: string };

export interface SubmitAnswerRequest {
  cardId: string;
  answer: CardAnswer;
  confidence: ConfidenceLevel;
  elapsedMs: number;
}

export interface OptionVerdict {
  id: string;
  correct: boolean;
  why: string | null;
}

export interface StatementVerdict {
  id: string;
  answer: boolean;
  why: string | null;
}

export type AnswerBreakdown =
  | { format: "exam_mcq"; options: OptionVerdict[]; explanation: string | null }
  | { format: "yes_no_triplet"; statements: StatementVerdict[]; explanation: string }
  | { format: "contrast_drill"; mapping: Record<string, string>; explanation: string };

export interface GradeResult {
  cardId: string;
  conceptId: string;
  correct: boolean;
  score: number;
  feedback: string;
  needsFollowUp: boolean;
  followUpPrompt: string | null;
  misconceptionTag: string | null;
  confusedWithConceptId: string | null;
  previousStage: MasteryStage;
  newStage: MasteryStage;
  nextDueAt: IsoDateTime;
  intervalDays: number;
  conceptLearnUrl: string;
  breakdown: AnswerBreakdown | null;
}

export interface FollowUpRequest {
  cardId: string;
  text: string;
}

export interface ProveItRequest {
  conceptId: string;
}

export interface CalibrationProbe {
  id: string;
  conceptId: string;
  domainId: DomainId;
  card: ExamMcqCard | YesNoTripletCard;
}

export interface CalibrationStartResponse {
  sessionId: string;
  probes: CalibrationProbe[];
}

export interface CalibrationAnswer {
  probeId: string;
  answer: Extract<CardAnswer, { format: "exam_mcq" | "yes_no_triplet" }>;
  confidence: ConfidenceLevel;
  elapsedMs: number;
}

export interface CalibrationSubmitRequest {
  sessionId: string;
  answers: CalibrationAnswer[];
}

export interface CalibrationDomainScore {
  domainId: DomainId;
  correct: number;
  total: number;
  ratio: number;
}

export interface CalibrationSummary {
  sessionId: string;
  totalProbes: number;
  correctCount: number;
  domainScores: CalibrationDomainScore[];
  overconfidentConceptIds: string[];
  seededStages: Record<string, MasteryStage>;
  completedAt: IsoDateTime;
}

export interface ConceptProgressItem {
  conceptId: string;
  domainId: DomainId;
  objective: string;
  title: string;
  stage: MasteryStage;
  dueAt: IsoDateTime | null;
  lastReviewedAt: IsoDateTime | null;
  reviewCount: number;
  lapseCount: number;
  retrievability: number | null;
  confusedWithConceptIds: string[];
}

export interface DomainProgress {
  domainId: DomainId;
  title: string;
  weightMin: number;
  weightMax: number;
  conceptCount: number;
  stageCounts: Record<MasteryStage, number>;
  masteryRatio: number;
  dueCount: number;
}

export type PacingState = "ahead" | "on_track" | "behind" | "no_target";

export interface PacingStatus {
  state: PacingState;
  examDate: IsoDateTime | null;
  daysRemaining: number | null;
  conceptsMastered: number;
  conceptsTotal: number;
  requiredPerDay: number | null;
  actualPerDay: number;
  streakDays: number;
}

export interface DashboardData {
  domains: DomainProgress[];
  concepts: ConceptProgressItem[];
  pacing: PacingStatus;
  dueNow: number;
  reviewsToday: number;
  calibrated: boolean;
  readinessScore: number;
}

export interface ConfusionEdgeItem {
  conceptId: string;
  confusedWithConceptId: string;
  count: number;
  lastSeenAt: IsoDateTime;
  resolved: boolean;
}

export interface ConfusionMatrixResponse {
  concepts: Array<Pick<SyllabusConcept, "id" | "title" | "domainId">>;
  edges: ConfusionEdgeItem[];
}

export interface MockExamQuestion {
  id: string;
  conceptId: string;
  domainId: DomainId;
  card: ExamMcqCard | YesNoTripletCard;
}

export interface MockExamStartResponse {
  examId: string;
  questions: MockExamQuestion[];
  durationMinutes: number;
  startedAt: IsoDateTime;
}

export interface MockExamAnswer {
  questionId: string;
  answer: Extract<CardAnswer, { format: "exam_mcq" | "yes_no_triplet" }>;
  flagged: boolean;
}

export interface MockExamSubmitRequest {
  examId: string;
  answers: MockExamAnswer[];
}

export interface MockExamQuestionResult {
  questionId: string;
  conceptId: string;
  correct: boolean;
  explanation: string;
  conceptLearnUrl: string;
}

export interface MockExamResult {
  examId: string;
  scaledScore: number;
  passed: boolean;
  correctCount: number;
  totalCount: number;
  domainScores: CalibrationDomainScore[];
  questions: MockExamQuestionResult[];
  submittedAt: IsoDateTime;
}

export interface AppSettings {
  examDate: IsoDateTime | null;
  dailyNewConcepts: number;
  dailyReviewLimit: number;
  desiredRetention: number;
  geminiModel: string;
  geminiConfigured: boolean;
  locale: "fr" | "en";
}

export type UpdateSettingsRequest = Partial<Omit<AppSettings, "geminiConfigured">>;

export interface AuthStatus {
  pinRequired: boolean;
  authenticated: boolean;
}

export interface HealthResponse {
  status: "ok";
  version: string;
  uptimeSeconds: number;
  dbOk: boolean;
  geminiConfigured: boolean;
}
