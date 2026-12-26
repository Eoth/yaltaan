// ADR 0052 freezes shape, including readonly and optional members. Assignability alone would let an extra
// optional field through. Keep type arguments independent and arbitrary, including when a default is omitted.
import type { StandardSchemaV1 as Spec } from '@standard-schema/spec';
import type {
  ExternalIssue,
  Issue,
  IssueFormatter,
  IssueSeverity,
  StandardIssue,
  StandardPathSegment,
} from '@yaltaan/core/issue';
import type { KeySegment, Path, PathSegment } from '@yaltaan/core/path';
import type { ReadableNode } from '@yaltaan/core/reactive';
import type { Err, Ok, Result } from '@yaltaan/core/result';
import type { StandardOptions, StandardProps, StandardResult, StandardSchema, StandardTypes } from '@yaltaan/schema';
import type { Equal } from '@yaltaan/testing';

interface Failure {
  readonly code: string;
  readonly path: readonly PathSegment[];
  readonly params?: Readonly<Record<string, unknown>>;
  readonly severity?: 'error' | 'warning';
  readonly cause?: unknown;
}

interface Foreign extends Failure {
  readonly code: 'issue.external';
  readonly params: { readonly message: string };
  readonly cause: Spec.Issue;
}

interface Readable<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

type Expect<T extends true> = T;
export type WithinPath<P extends Path> = P;

export type Frozen<T, E> = [
  Expect<Equal<Ok<T>, { readonly ok: true; readonly value: T }>>,
  Expect<Equal<Err<E>, { readonly ok: false; readonly error: E }>>,
  Expect<Equal<Result<T, E>, Ok<T> | Err<E>>>,
  Expect<Equal<Issue, Failure>>,
  Expect<Equal<IssueSeverity, 'error' | 'warning'>>,
  Expect<Equal<IssueFormatter, (issue: Issue) => string>>,
  Expect<Equal<ExternalIssue, Foreign>>,
  Expect<Equal<StandardIssue, Spec.Issue>>,
  Expect<Equal<StandardPathSegment, Spec.PathSegment>>,
  Expect<Equal<KeySegment, { readonly key: unknown }>>,
  Expect<Equal<PathSegment, PropertyKey | KeySegment>>,
  Expect<Equal<Path, readonly PathSegment[]>>,
  Expect<Equal<StandardSchema<T, E>, Spec<T, E>>>,
  Expect<Equal<StandardSchema<T>, Spec<T>>>,
  Expect<Equal<StandardSchema, Spec>>,
  Expect<Equal<StandardProps<T, E>, Spec.Props<T, E>>>,
  Expect<Equal<StandardProps<T>, Spec.Props<T>>>,
  Expect<Equal<StandardProps, Spec.Props>>,
  Expect<Equal<StandardTypes<T, E>, Spec.Types<T, E>>>,
  Expect<Equal<StandardTypes<T>, Spec.Types<T>>>,
  Expect<Equal<StandardTypes, Spec.Types>>,
  Expect<Equal<StandardResult<T>, Spec.Result<T>>>,
  Expect<Equal<StandardOptions, Spec.Options>>,
  Expect<Equal<ReadableNode<T>, Readable<T>>>,
];
