// A line that anyone may leave from where they stand, in the time of one step: a circle of places, closed by one that
// nobody waits in, so that no place is without a neighbour. A `Set` would do, but for its first element: V8 finds it by
// walking the holes of all those removed before it.

/** A place of a line, between the one before it and the one after it. */
export interface Place<P> {
  before: P;
  after: P;
}

/**
 * `place` tied to no other one: the place that closes a line, still empty, or one that nobody is to hold others by. A
 * place that points to those after it would keep them as long as it is kept.
 */
export function apart<P extends Place<P>>(place: P): P {
  place.before = place;
  place.after = place;
  return place;
}

/** Has `place`, which is in no line, take the end of the line that `end` closes. */
export function enter<P extends Place<P>>(end: P, place: P): void {
  place.before = end.before;
  place.after = end;
  end.before.after = place;
  end.before = place;
}

/** Takes `place` out of its line, whose neighbours are then side by side, and gives it back. */
export function leave<P extends Place<P>>(place: P): P {
  place.before.after = place.after;
  place.after.before = place.before;
  return apart(place);
}
