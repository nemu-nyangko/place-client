---
name: test
description: Run and analyze tests. Use when asked to test changes, choose an appropriate test scope, inspect coverage, or diagnose failing unit/integration tests.
---

# Test Workflow

## Determine Test Scope

Choose the smallest scope that proves the change:

| Scope | Gradle command |
| --- | --- |
| Specific test class | `./gradlew test --tests "fully.qualified.ClassName"` |
| Specific module | `./gradlew :<module>:test` |
| All modules | `./gradlew test` |

Discover modules from `settings.gradle.kts`, `pom.xml`, `package.json`, or the project structure.

## Run Tests

Run the selected command. Add `--info` only when failures need more detail.

```bash
./gradlew <scope>
```

## Analyze Results

Report:

- Total passed, failed, and skipped tests when available.
- Execution time when available.
- For each failure: class, test name, failure message, root cause, and relevant stack trace lines.

If tests fail, read the relevant source and test files before suggesting a fix.
