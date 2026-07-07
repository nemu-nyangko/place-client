# Commit Scope Selection Guide

## Priority Rule

Use domain name over module name. Fall back to a module name only when the change genuinely affects multiple domains or the whole module.

## Discover Scope at Runtime

Determine scope from:

1. `git diff --name-only`
2. Changed file paths and directory names
3. Project-specific conventions in `CLAUDE.md`, `.codex/`, `.claude/rules/`, or `CONTRIBUTING.md`

## Cross-Cutting Names

| Scope | When to use |
| --- | --- |
| `global` | Affects multiple modules or the whole project |
| `ci/cd` | Build or deployment pipelines |
| module name | One module changed across multiple domains |

## Examples

| Wrong | Correct | Reason |
| --- | --- | --- |
| `fix(module): 로그인 버그 수정` | `fix(auth): 로그인 버그 수정` | Auth is the domain |
| `update(common): 엔티티 수정` | `update(user): 엔티티 필드 추가` | User owns the entity |
| `add(module): 결제 필터 추가` | `add(payment): 결제 필터 추가` | Payment is the feature domain |
