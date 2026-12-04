import type { AppContext } from "./context.ts";
import { countBuffered, findReusableCard, getConceptState } from "./repo.ts";
import { generateAndStore, selectQueue } from "./study.ts";

export const PREFETCH_SIZE = 5;

export class PrefetchBuffer {
  private readonly inFlight = new Map<string, Promise<void>>();
  private running: Promise<void> | null = null;
  private rerun = false;
  private ctx: AppContext | null = null;

  constructor(
    private readonly enabled: boolean,
    private readonly size = PREFETCH_SIZE,
  ) {}

  attach(ctx: AppContext): void {
    this.ctx = ctx;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  pending(conceptId: string): Promise<void> | undefined {
    return this.inFlight.get(conceptId);
  }

  schedule(): void {
    if (!this.enabled || !this.ctx) {
      return;
    }
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
  }

  async idle(): Promise<void> {
    while (this.running) {
      await this.running;
    }
  }

  private async loop(): Promise<void> {
    do {
      this.rerun = false;
      try {
        await this.fill();
      } catch (error) {
        console.warn(`Prefetch failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    } while (this.rerun);
  }

  async fill(): Promise<number> {
    const ctx = this.ctx;
    if (!ctx) {
      return 0;
    }
    let created = 0;
    const queue = selectQueue(ctx).queue.slice(0, this.size);
    for (const conceptId of queue) {
      if (countBuffered(ctx.db) >= this.size) {
        break;
      }
      if (this.inFlight.has(conceptId)) {
        continue;
      }
      const stage = getConceptState(ctx.db, conceptId)?.stage ?? 1;
      if (findReusableCard(ctx.db, conceptId, stage, ["buffered", "served"])) {
        continue;
      }
      const job = generateAndStore(ctx, {
        conceptId,
        stage,
        isProveIt: false,
        isConfusionDrill: false,
        focusConceptIds: [],
        status: "buffered",
      }).then(() => {
        created += 1;
      });
      const tracked = job.finally(() => {
        this.inFlight.delete(conceptId);
      });
      this.inFlight.set(conceptId, tracked);
      await tracked;
    }
    return created;
  }
}
