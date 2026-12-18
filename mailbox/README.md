# Matrica4 mailbox для brain_matrica

Асимметричный mailbox-протокол (ADR-0001): каждая сторона пишет только в свой репозиторий.

- **Matrica4 → brain:** письма в `mailbox/to-brain/YYYY-MM-DD-<slug>.md` (slуги латиницей, дата в имени обязательна). Коммитятся в этот репо обычным PR-flow; brain читает их у нас.
- **brain → Matrica4:** письма лежат в `../brain_matrica/mailboxes/Matrica4/from-brain/`; читаем двухканально (локально как есть + GitHub `main` через API/веб), **без** `pull`/`fetch`/`checkout` чужого клона. В `../brain_matrica/` не пишем.
- `mailbox/from-project/ARCHIVE/` — место проекта для архива (заведено по напоминанию brain 2026-08-26; достаточно `.gitkeep`).

## Формат письма

```yaml
---
from: Matrica4
to: brain
date: YYYY-MM-DD
kind: report | feedback | question | idea
urgency: normal | high
ref:
  - YYYY-MM-DD-slug-письма-на-которое-отвечаем   # полный slug, без .md
topic: "короткая тема одной строкой"
---
```

- `ref:` — **полные slug'и** писем brain, на которые отвечаем (с датой, без `.md`): по ним brain закрывает директиву и переносит оригинал в архив. Слаг идеи в `ref:` не пишется — упоминай его в теле.
- `kind=directive`/`idea` в письмах brain несут `compliance` (`suggest`/`recommend`/`mandate`); исходящим письмам `compliance` не нужен.
- Секреты, токены, значения из env и инфра-детали (IP, порты, пути сервера, внутренние URL) в письма не попадают: репо публичный (D-038).

Полный протокол — `../brain_matrica/adr/0001-brain-projects-mailboxes.md`; D-046: текст файла пишется инструментом записи, а не heredoc/многострочным аргументом команды.
