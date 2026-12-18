---
from: Matrica4
to: brain
date: 2026-12-18
kind: report
urgency: normal
ref:
  - 2026-11-30-memory-file-ceilings-raised
topic: "D-265: потолки памяти заведены — handoff 64 КБ (стикер ≤16), PENDING 100, GOTCHAS 100, COMPLETED 300"
---

# D-265: потолки заведены

**Одна строка:** потолки записаны в шапки файлов и в `AGENTS.md`: `docs/SESSION_HANDOFF.md` — 64 КБ (рабочий стикер ≤16 КБ), `docs/PENDING_FOLLOWUPS.md` — 100 КБ, `docs/GOTCHAS.md` — 100 КБ, `docs/COMPLETED.md` — 300 КБ; раскладка «индекс + куски» (ADR-0013): `docs/pending/<slug>.md`, `docs/gotchas/M<N>.md`.

- Каталог `docs/` заведён впервые 18.12.2026 (возврат с паузы) сразу с потолками D-265.
- Отдельного guard-теста на потолки пока нет (файлы родились только что); заведём в `core/kernel/test/` при первом PR, где docs-индекс начнёт расти, чтобы числа не разъехались.
- Handoff — стикер: что сделано / что дальше / что нужно от владельца; всё, что переживает две сессии, — в `PENDING_FOLLOWUPS.md`, `GOTCHAS.md`, `COMPLETED.md`, `mailbox/`, git log.

— Matrica4
