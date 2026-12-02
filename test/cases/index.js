// The menu, in two levels.
//
// A category answers with its cases: a plain object of name -> case. `test` has them already,
// since they are a module's exports, so adding a portrait is still just adding an export.
// `looks off` goes and asks the table, which is why a category is a function rather than an
// object — the page can then put a menu on screen before any of that has happened, and the
// cases that need no network are not waiting behind the ones that do.
//
// They are separated because they are different kinds of thing. `test` runs the real pipeline
// against a photograph: slow, needs both models, and its result is savable as a fixture.
// `looks off` replays what people have reported: fetched live, nothing to save, and nothing of
// theirs kept in the repository. Mixed into one list the second kind looked like broken cases
// of the first.
import looksOff from "./looksoff.js";
import * as test from "./portrait.js";

export const categories = {
  test: () => test,
  "looks off": looksOff,
};

/**
 * The category a case belongs to, as far as can be known without asking the network.
 *
 * `?name=` has to keep working — script/shoot.js builds that address, and so does every link
 * anybody saved — but only the synchronous categories can be searched here. A name that is
 * not among them is assumed to belong to the one that has to be fetched, and the caller finds
 * out whether it was right once the cases arrive.
 *
 * `Object.hasOwn`, not `in`: a plain object inherits `toString`, `constructor` and the rest,
 * and `?name=toString` would otherwise match a case that does not exist.
 */
export function categoryOf(name) {
  if (!name) return null;
  // `test` is the only category whose cases are known without a request. Anything else is
  // taken to be a report id, and the menu finds out whether it was right when they arrive.
  return Object.hasOwn(test, name) ? "test" : "looks off";
}
