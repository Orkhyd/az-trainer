# AZ-900 Adaptive Trainer

Adaptive practice for the Microsoft AZ-900 (Azure Fundamentals) exam. Live demo: https://az-trainer-demo.orkhyd.com

## What it does

- Covers the 3 exam domains with a syllabus of 96 concepts, each with facts, common traps and look-alike concepts.
- Five card formats, unlocked by mastery stage: mental model (free text), contrast drill, exam-style multiple choice, yes/no triplet, adversarial trap (spot the flaw in a claim).
- Spaced repetition scheduled with FSRS (`ts-fsrs`), driven by correctness and your stated confidence (guessing, fairly sure, certain).
- Mock exams of 40 questions.
- Dashboard with per-domain progress, due reviews, readiness score and pacing against an exam date.
- Confidence calibration view and a confusion matrix of concepts you mix up.

## How the demo works

The whole backend runs in your browser on SQLite WASM. Cards are generated locally from the syllabus. There is no account and nothing is sent anywhere: your progress stays on this device. The Reset button in the banner wipes it.

## Run locally

```
bun install
cd web && bun install && cd ..
bun run demo:build     # static site in web/dist-demo/
```

Serve `web/dist-demo/` with any static server. For the full server and web app, run `bun run dev`.

## License

MIT, see `LICENSE`.
