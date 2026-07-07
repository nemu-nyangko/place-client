---
name: git-commit
description: Create Git commits by splitting changes into logical units following project conventions. Use when asked to commit changes, infer commit scope/type, or create a feature branch from develop.
---

# Git Commit Workflow

## Branch Check

Check the current branch first:

```bash
git branch --show-current
```

If the current branch is `develop`, create a feature branch before committing:

1. Analyze changes with `git status` and `git diff`.
2. Infer a branch name from the planned commit.
3. Use `<type>/<kebab-case-description>`, with `cicd/` for `ci/cd` changes.
4. Create the branch with `git checkout -b <branch>`.

If the current branch is not `develop`, commit on the current branch unless the user asks otherwise.

## Commit Message Rules

Format:

```text
type(scope): description
```

- Types: `add`, `update`, `fix`, `refactor`, `ci/cd`, `docs`, `test`, `merge`
- Scope: infer the domain from changed paths. Read `references/scope-guide.md` and `references/commit-conventions.md` when scope or type is unclear.
- Description: Korean, concise, no period. Avoid formal sentence endings such as `~합니다`, `~했습니다`, and `~하기`.

Good descriptions:

- `엔티티 필드 추가`
- `트랜잭션 롤백 방지`
- `로직 개선`

## Commit Flow

1. Inspect changes with `git status` and `git diff`.
2. Categorize changes into logical units.
3. Stage only files relevant to one unit.
4. Commit each unit with a matching message.
5. Verify with `git log --oneline -n <count>`.
