---
name: resolve-reviews
description: Resolve GitHub PR review comments. Use when asked to collect review comments, judge them against project conventions, apply valid fixes, reply to invalid comments, and summarize outcomes.
---

# Resolve Reviews Workflow

## Step 1 - Collect PR Data

Use `scripts/get-pr-data.sh` when GitHub CLI is available. It writes:

- `.pr-tmp/pr_comments.json`
- `.pr-tmp/pr_changed_files.txt`
- `.pr-tmp/pr_commits.txt`
- `.pr-tmp/pr_diff.txt`

Also collect repository and PR metadata with `gh repo view` and `gh pr view`.

## Step 2 - Load Rules

Discover and read project convention files before judging comments:

```bash
find .claude/rules -name "*.md" 2>/dev/null
```

Rule priority:

1. `CLAUDE.md`
2. `.claude/rules/**`
3. `.gemini/styleguide.md`
4. `CONTRIBUTING.md`
5. Language and framework best practices

## Step 3 - Judge Each Comment

Use these verdicts:

- `VALID`: reviewer is correct. Apply the code fix.
- `INVALID`: reviewer is wrong. Do not modify code; prepare a concise refutation.
- `PARTIAL`: intent is reasonable but scope or method is ambiguous. Ask the user before changing code.

Always cite a specific project rule or technical source in the rationale.

## Step 4 - Act

- For `VALID`, edit the target file, run focused validation, and commit only if the user asked for commits.
- For `INVALID`, leave code unchanged and draft a reply.
- For `PARTIAL`, ask the user for a decision.

## Step 5 - Report and Reply

Print a table with reviewer, file, verdict, rationale, and action. Read `references/reply-formats.md` before posting replies.

Clean up `.pr-tmp` after the workflow completes.
