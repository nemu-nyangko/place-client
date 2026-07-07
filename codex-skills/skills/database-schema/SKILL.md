---
name: database-schema
description: Design relational database schemas and JPA mappings. Use when creating or reviewing tables, columns, indexes, constraints, migration scripts, and entity mappings.
---

# Database Schema Design Guide

First determine the migration tooling from project files or the user's context: Flyway, Liquibase, or no migration tool. If it cannot be inferred and the migration format matters, ask one concise question before writing scripts.

## Naming Conventions

- Tables: `snake_case`, plural (`users`, `api_keys`)
- Columns: `snake_case` (`created_at`, `is_active`)
- FK columns: `{referenced_table_singular}_id` (`user_id`, `club_id`)
- Index names: `idx_{table}_{columns}` (`idx_users_email`)
- Unique constraint names: `uq_{table}_{columns}` (`uq_users_email`)

## Standard Columns

Include in every entity table:

```sql
id         BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
```

## Index Strategy

- Add a simple index for single columns used frequently in `WHERE`.
- Use a composite index for common `WHERE` plus `ORDER BY` combinations, with filter columns first.
- Avoid indexing low-cardinality columns such as `is_active` or small enums unless combined with selective columns.

```sql
CREATE INDEX idx_posts_user_created ON posts (user_id, created_at DESC);
```

## Migration - Flyway

File naming: `V{version}__{description}.sql`

```text
db/migration/
  V1__create_users.sql
  V2__add_api_keys.sql
  V3__add_index_users_email.sql
```

## Migration - Liquibase

File naming: `db/changelog/{version}-{description}.yaml`

```yaml
databaseChangeLog:
  - changeSet:
      id: 002-add-api-keys
      author: dev
      changes:
        - createTable:
            tableName: api_keys
```

## JPA Entity Mapping

```kotlin
@Entity
@Table(name = "api_keys")
class ApiKey(
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    val user: User,

    @Column(name = "key_value", nullable = false, unique = true, length = 64)
    val keyValue: String,
) : BaseEntity()
```
