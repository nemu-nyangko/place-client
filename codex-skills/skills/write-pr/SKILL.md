---
name: write-pr
description: Generate and optionally create a GitHub pull request from local commits. Use when asked to write a PR title/body, choose labels, inspect commits since the base branch, or create a PR with gh.
---

# Write PR Workflow

## Step 1 - Gather Context

Inspect the branch, commits, and diff against the base branch:

```bash
git branch --show-current
git log origin/develop..HEAD --oneline
git diff origin/develop...HEAD --stat
git diff origin/develop...HEAD
```

If `origin/develop` is unavailable, fall back to recent local commits and explain the fallback.

Read `.github/PULL_REQUEST_TEMPLATE.md` when it exists.

## Step 2 - Determine Labels

Read `references/labels.md` and select one or more labels based on the change type. Read `references/commit-conventions.md` when scope or type is unclear.

## Step 3 - Generate PR Content

Title:

- Provide three options.
- Format as `[scope] description`.
- Keep Korean descriptions concise.
- Wrap code identifiers in backticks only when needed for clarity.

Body:

- Follow the repository PR template.
- Write in Korean unless the repository convention says otherwise.
- Keep it concise and specific.
- Wrap class names, methods, annotations, files, fields, and config keys in backticks.

## Step 4 - Preview and Confirm

Show title options, selected labels, and the body preview. Ask which title to use before creating a PR.

## Step 5 - Create PR

Use `scripts/create-pr.sh` when the user confirms creation and GitHub CLI is authenticated. After creation, display the PR URL.
