---
name: docker
description: Author and review Dockerfiles and docker-compose files. Use for multi-stage builds, layer caching, runtime image hardening, .dockerignore files, and service wiring.
---

# Docker Guide

## Dockerfile

Use multi-stage builds for compiled applications:

```dockerfile
FROM eclipse-temurin:21-jdk AS builder
WORKDIR /app
COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY gradle gradle
RUN ./gradlew dependencies --no-daemon
COPY src src
RUN ./gradlew bootJar --no-daemon

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=builder /app/build/libs/*.jar app.jar
ENTRYPOINT ["java", "-jar", "app.jar"]
```

## Layer Caching

- Copy dependency manifests first, install dependencies, then copy source.
- Avoid invalidating dependency layers for source-only changes.
- Keep build-only tools out of the runtime image.

## Security

- Prefer specific version tags or digests over `latest`.
- Run as a non-root user.
- Do not copy secrets into the image.

## docker-compose.yml

```yaml
services:
  app:
    build: .
    ports:
      - "8080:8080"
    environment:
      SPRING_DATASOURCE_URL: jdbc:mysql://db:3306/mydb
    depends_on:
      db:
        condition: service_healthy

  db:
    image: mysql:8.0
    environment:
      MYSQL_ROOT_PASSWORD: root
      MYSQL_DATABASE: mydb
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]
      interval: 10s
      retries: 5
```

## .dockerignore

```text
.git
build/
.gradle/
*.log
```
