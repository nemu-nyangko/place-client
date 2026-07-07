---
name: security-checklist
description: Review code for security risks. Use before merging auth, API, persistence, or configuration changes to check secrets, SQL injection, JWT validation, API key masking, sensitive logging, and authorization.
---

# Security Checklist

## Verification Items

### Hardcoded Secrets

- Search for API keys, secrets, passwords, JWTs, and long encoded strings.
- Verify secrets are loaded from environment variables or managed secret stores.
- Check configuration files as well as source files.

### SQL Injection

- Prefer JPA, QueryDSL, prepared statements, or parameter binding.
- Do not concatenate user input into SQL or JPQL strings.

### JWT Verification

- Verify signature, expiration, issuer/audience when relevant, and required claims.
- Reject expired or malformed tokens before business logic runs.

### API Key Security

- Mask API keys in API responses and logs.
- Store hashes or encrypted values when possible.
- Support revocation and rotation when API keys are long-lived.

### Logging

- Do not log passwords, tokens, API keys, personal identifiers, or raw authorization headers.
- Keep error logs useful without exposing request secrets.

### Authorization

- Verify authenticated endpoints enforce ownership or role checks.
- Prefer centralized authorization filters or annotations where the project already uses them.

## Useful Searches

Use `rg` first when available:

```bash
rg -n "password|secret|apiKey|api_key|token|Authorization" .
rg -n "createQuery|nativeQuery|SELECT|UPDATE|DELETE" .
```

Then inspect the security package and auth services in source directories, excluding build output.
