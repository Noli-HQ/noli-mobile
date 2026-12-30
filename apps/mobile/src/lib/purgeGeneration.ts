import * as Atom from "effect/reactivity/Atom";

/** Counts purges of the cache directory, so what wrote a file there can write it again. */
export const purgeGenerationAtom = Atom.make(0).pipe(Atom.keepAlive);
