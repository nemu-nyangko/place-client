---
name: api-design
description: Design REST APIs for Spring/Kotlin services. Use when adding or reviewing endpoints, URL structure, query parameter binding, OpenAPI annotations, and CommonApiResponse usage.
---

# REST API Design Guide

## URL Design

- Use resource-oriented paths such as `/v1/auth/api-keys`.
- Use plural nouns: `/students`, `/clubs`.
- Express hierarchy explicitly: `/students/{id}/projects`.

## Query Parameters

- Filtering: `?status=active`
- Pagination: `?page=0&size=20`
- Sorting: `?sort=createdAt,desc`
- Prefer `@ModelAttribute` for grouped query DTOs and `@RequestParam` for one-off scalar parameters.

## OpenAPI Documentation

```kotlin
@Operation(summary = "Create API key", description = "...")
@ApiResponse(responseCode = "200", description = "Success")
@PostMapping("/api-keys")
fun create(@Valid @RequestBody reqDto: CreateApiKeyReqDto): CommonApiResponse<ApiKeyResDto>
```

## Response Format

- Success: return `CommonApiResponse(data = ...)`.
- Error: throw `ExpectedException` and let the global exception handler format the response.
