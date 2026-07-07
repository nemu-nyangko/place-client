# Commit & PR Conventions

## Commit Message Format

```text
type(scope): description
```

- Types: `add`, `update`, `fix`, `refactor`, `ci/cd`, `docs`, `test`, `merge`
- Scope: use a domain name, not a module name, unless the change is truly cross-cutting.
- Description: Korean, no period, subject line only. Prefer a concise noun phrase or short verb phrase.
- Avoid formal sentence endings such as `~합니다`, `~했습니다`, and `~하기`.

Good examples:

- `add(auth): API 키 생성 기능 추가`
- `fix(student): 학생 조회 필터 오류 수정`
- `refactor(global): 공통 예외 처리 구조 개선`

## Scope Rules

Use domain scopes for feature-specific changes:

```text
fix(auth): OAuth 토큰 발급 로직 수정
update(student): 학생 조회 필터 추가
```

Use cross-cutting scopes only for broad changes:

```text
refactor(global): 공통 예외 처리 구조 개선
update(ci/cd): GitHub Actions 워크플로우 수정
```
