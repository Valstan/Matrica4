# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: write the body to a file and run `gh issue create --title "..." --body-file <file>`. Не использовать heredoc и многострочные аргументы командной строки — правило проекта D-046.
- **Read an issue**: `gh issue view <number> --comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments` with `--label` / `--state` filters as needed.
- **Comment**: write the body to a file and run `gh issue comment <number> --body-file <file>`.
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`.
- **Close**: `gh issue close <number> --comment "..."`.

`gh` infers the repo from `git remote -v` inside the clone. Репозиторий публичный: не класть в issue секреты, хосты, IP, пути и креды (см. `AGENTS.md`, D-038).

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Wayfinding operations

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body: `gh issue create --title "..." --body-file <file> --label wayfinder:map`.
- **Child ticket**: an issue linked to the map (sub-issue through the GitHub API, or a task list in the map body with `Part of #<map>` at the top of the child). Labels: `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`).
- **Blocking**: GitHub native issue dependencies where available; otherwise a `Blocked by: #<n>` line at the top of the child body.
- **Frontier query**: list open children of the map, drop those with open blockers or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`.
- **Resolve**: `gh issue comment <n> --body-file <file>`, `gh issue close <n>`, then append a context pointer to the map body.

> Проект также ведёт рабочую память в `docs/PENDING_FOLLOWUPS.md` и `docs/SESSION_HANDOFF.md`; этот файл задаёт трекер именно для навыков Matt Pocock.
