import type {
  AppSettings,
  AuthStatus,
  CalibrationStartResponse,
  CalibrationSubmitRequest,
  CalibrationSummary,
  ConfusionMatrixResponse,
  DashboardData,
  FollowUpRequest,
  GradeResult,
  HealthResponse,
  MockExamResult,
  MockExamStartResponse,
  MockExamSubmitRequest,
  NextCardResponse,
  StudyCard,
  SubmitAnswerRequest,
  UpdateSettingsRequest,
} from "../../../shared/types.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: "same-origin",
    headers:
      body === undefined
        ? { Accept: "application/json" }
        : {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, "Server unreachable. Check your connection.");
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    if (res.status === 401 && !path.startsWith("/auth/")) {
      for (const listener of unauthorizedListeners) {
        listener();
      }
    }
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export type StudyMode = "normal" | "confusion";

export const api = {
  health: () => request<HealthResponse>("GET", "/health"),
  authStatus: () => request<AuthStatus>("GET", "/auth/status"),
  login: (pin: string) => request<AuthStatus>("POST", "/auth/login", { pin }),
  logout: () => request<AuthStatus>("POST", "/auth/logout"),
  nextCard: (mode: StudyMode, conceptId?: string) => {
    const params = new URLSearchParams({ mode });
    if (conceptId) {
      params.set("conceptId", conceptId);
    }
    return request<NextCardResponse>("GET", `/study/next?${params.toString()}`);
  },
  submit: (body: SubmitAnswerRequest) => request<GradeResult>("POST", "/study/submit", body),
  followUp: (body: FollowUpRequest) => request<GradeResult>("POST", "/study/followup", body),
  proveIt: (conceptId: string) => request<StudyCard>("POST", "/study/prove-it", { conceptId }),
  calibrationStart: () => request<CalibrationStartResponse>("POST", "/calibration/start"),
  calibrationSubmit: (body: CalibrationSubmitRequest) =>
    request<CalibrationSummary>("POST", "/calibration/submit", body),
  dashboard: () => request<DashboardData>("GET", "/dashboard"),
  confusions: () => request<ConfusionMatrixResponse>("GET", "/confusions"),
  mockStart: () => request<MockExamStartResponse>("POST", "/mock/start"),
  mockSubmit: (body: MockExamSubmitRequest) =>
    request<MockExamResult>("POST", "/mock/submit", body),
  mockHistory: () => request<MockExamResult[]>("GET", "/mock/history"),
  settings: () => request<AppSettings>("GET", "/settings"),
  updateSettings: (body: UpdateSettingsRequest) => request<AppSettings>("PATCH", "/settings", body),
};

export function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return "Unexpected error";
}
