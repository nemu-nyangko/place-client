---
name: systematic-debugging
description: Investigate bugs, test failures, build failures, and unexpected behavior before proposing fixes. Use whenever root cause is unclear or previous fixes failed.
---

# Systematic Debugging

Core rule: find the root cause before implementing fixes. Do not stack speculative changes.

## Phase 1 - Root Cause Investigation

1. Read error messages, logs, and stack traces carefully.
2. Reproduce the issue consistently or document why reproduction is not possible.
3. Check recent changes with `git diff`, recent commits, dependency changes, and environment differences.
4. Trace data flow across component boundaries with targeted diagnostics.
5. For deep call stacks, use `references/root-cause-tracing.md`.

## Phase 2 - Pattern Analysis

1. Find similar working code in the same codebase.
2. Compare the working and broken paths.
3. Identify every meaningful difference.
4. Confirm assumptions about configuration, state, and dependencies.

## Phase 3 - Hypothesis Testing

1. State one specific hypothesis.
2. Test the smallest possible change or diagnostic.
3. If it fails, form a new hypothesis from the new evidence.
4. Do not bundle unrelated fixes.

## Phase 4 - Implementation

1. Add or identify a failing test when practical.
2. Implement one fix that addresses the root cause.
3. Run focused validation, then broader validation if the risk justifies it.
4. If three fixes fail, stop and reassess the architecture or assumptions with the user.

## Supporting References

Load these only when relevant:

- `references/root-cause-tracing.md`: trace a bad value backward through callers.
- `references/defense-in-depth.md`: add validation after the root cause is known.
- `references/condition-based-waiting.md`: replace arbitrary sleeps with condition polling.
