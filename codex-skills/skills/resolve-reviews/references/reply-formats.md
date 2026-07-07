# GitHub Reply Formats

Use these templates when posting inline replies. Write replies in Korean and cite the rule or evidence used for the decision.

## VALID - Fix Succeeded

```text
<commit>에서 반영했습니다. 근거: <source>
```

## VALID - Fix Failed

```text
지적 방향은 타당하지만 현재 컨텍스트에서 자동 수정에 실패했습니다. 별도 수정이 필요합니다. 근거: <source>
```

## INVALID

```text
해당 지적은 현재 프로젝트 규칙과 맞지 않아 반영하지 않았습니다.
근거: <source> - <rule summary>
현재 코드는 위 기준을 충족합니다.
```

## PARTIAL - Accepted

```text
일부 취지를 반영하는 방향으로 <commit>에서 수정했습니다. 근거: <source>
```

## PARTIAL - Rejected

```text
검토 결과 현재 변경 범위에는 적용하지 않는 것으로 정리했습니다. 근거: <source>
```

## PARTIAL - Pending

```text
검토 중입니다. 적용 범위 확인 후 후속 처리하겠습니다.
```
