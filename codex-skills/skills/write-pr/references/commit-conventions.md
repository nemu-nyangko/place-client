# Commit & PR Conventions

## Commit Message Format

```text
type(scope): description
```

- Types: `add`, `update`, `fix`, `refactor`, `ci/cd`, `docs`, `test`, `merge`
- Scope: use a domain name, not a module name, unless the change is truly cross-cutting.
- Description: Korean, no period, subject line only. Prefer a concise noun phrase or short verb phrase.

## PR Title Format

```text
[scope] description
```

Examples:

- `[auth] API 키 생성 기능 추가`
- `[student] 학생 조회 필터 오류 수정`
- `[global] 공통 예외 처리 구조 개선`
