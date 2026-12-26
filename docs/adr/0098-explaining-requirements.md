# ADR 0098 — Evidence for required fields and cycles in declared paths

- Date: 2026-12-26
- Status: accepted

## Context

A field can already be filled while required. Two rules can require it, and two branches can reach the same target. Issues alone cannot answer why. Rules consume values and produce no new values (ADR 0034). A loop between their declarations cannot trigger a loop of writes.

## Options

1. **Native, or do nothing.** Match issues on the field. This loses satisfied conditions and the discriminants along the way.
2. **Log every read during validation and refuse all potential cycles.** This charges every check and rejects valid combinations such as two counts on the same list.
3. **Two independent queries.** Keep the explanations separate from checking and the cycle diagnostic separate from both. Kept.

## Measurements

On 2026-12-26 with Node 24.21.0, `node scripts/check-scales.ts --table '@yaltaan/rules '` counted 1,057,911 instructions for `requiredPaths` over 256 rules and 3,911,037 for `Rule.required` over 512 items. The pilot and both bridges can keep asking only for paths.

Repeating the command on 2026-12-26 gave 1,246,583 and 4,666,614 respectively. The same derivation now takes a reader, so that recording the evidence needs no second lookup. `explainRequired` over 512 items cost 8,124,503 instructions. For `ruleCycle`, 24, 48 and 96 rules in a chain took 2,926,525, 11,439,189 and 45,243,329 instructions. The ratio of successive increases was 3.97. `node --test packages/rules/src/composition.test.ts` compares the result on generated graphs with removing vertices without incoming edges until no more can be removed.

On 2026-12-26 the same command with the shared path comparison and checks for own metadata gave 4,490,362 instructions for `Rule.required`, 8,440,018 for `explainRequired` and 48,428,030 for the longest chain in `ruleCycle`. At the largest number of reads, `assertDeclaredReads` went from 7,373,946 to 8,779,761 instructions. Its proxies keep the declarations in force while the caller consumes the results. The composition test compares the sequence of calls with that of `check` followed by `required` on generated combinations of cases, lists and contexts, including warnings and both stopping points.

## Decision

- Projecting `explainRequired(rules, values)` onto `path` gives `requiredPaths`, in order, including duplicates, stopping after 1,000. Each answer names the leaf rule by code and carries the values behind the decision, with paths from the root, and the contexts from outside in. A condition contributes just its arguments, a group the values partitioned as filled and blank, a case its discriminant. Keys and indexes follow ADR 0071. No message is built.
- Test mode runs the check and then the derivation, with their separate stopping conditions. Each read must match every enclosing declaration relative to its row, including reads made while consuming a returned issue or path. A sibling or an inactive case declaring the same path cannot hide an undeclared read. Only own metadata describes a rule or its derivation. A copy made by spreading a composite rule and a rule inheriting from one are custom rules.
- A custom rule can name itself. Only its author knows which of its declared inputs decide a requirement. No undeclared field or speculative read is added to find out.
- `ruleCycle(named)` considers every pair of distinct names. A has an edge to B if a target of A overlaps a read of B. Either path may end first. In both diagnostics a wildcard in a read covers an index, a key or the terminal `length` of that list. A wildcard target only names elements. Numbers and strings match by property name, symbols by identity. Listing all keys needs a declaration of the whole object or an ancestor. Names are the own enumerable string keys of the record, in enumeration order. The first back edge in depth-first order gives the active suffix followed by its first name again. An acyclic graph gives undefined. The walk is iterative and runs no rule.

## Consequences

Explanations share the values supplied, which can include sensitive data. They are for the application to display selectively. The graph is conservative across mutually exclusive branches and shared targets. The diagnostic is optional and costs up to a comparison per pair of declarations. It cannot see dependencies hidden in application closures.

## Review condition

A rule allowed to change another rule or to consume its output, or an application that needs the cycles of one active branch only.
