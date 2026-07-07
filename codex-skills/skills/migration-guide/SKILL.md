---
name: migration-guide
description: Plan and implement DB schema and JPA entity changes. Use for impact analysis, migration order, DTO/repository/service/test updates, JPA DDL strategy, and two-phase column deletion.
---

# DB Migration Guide

## Entity Change Checklist

- Analyze impact on existing data.
- Determine whether a migration script is required.
- Prepare or identify test data.
- Plan rollback or recovery for production changes.

## Change Order

1. Modify entity classes.
2. Modify request/response DTOs.
3. Modify repositories and QueryDSL queries.
4. Modify services and business rules.
5. Update entity, repository, service, and API tests.

## Important Notes

- Use JPA DDL auto as `validate` or `none` outside local development.
- Production schema changes should use explicit migration scripts.
- For column deletion, prefer a two-phase deployment: stop using the column first, delete it later.
- Preserve backward compatibility when multiple app versions may run during deployment.
