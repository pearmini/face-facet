// The menu, in two levels.
//
// A category is an object of name -> case. `test` is a module's exports, so adding a case
// there is still just adding an export; `looks off` builds its object at load from the reports
// table, because its cases are whatever rows exist rather than anything written down here.
//
// They are separated because they are different kinds of thing. `test` runs the real pipeline
// against a photograph: slow, needs both models, and its result is savable as a fixture.
// `looks off` replays what people have reported: fetched live, needs the network, nothing to
// save and nothing of theirs kept in the repository. Mixed into one list the second kind
// looked like broken cases of the first.
import looksOff from "./looksoff.js";
import * as test from "./portrait.js";

export const categories = {
  test,
  "looks off": looksOff,
};

/** The category a case belongs to, so `?name=` alone still finds it. */
export function categoryOf(name) {
  return Object.keys(categories).find((key) => name in categories[key]);
}
