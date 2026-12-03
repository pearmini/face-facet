// Two halves, and the line between them is the point of the library.
//
// `traceFace` runs the models. It needs a canvas and a browser, it fetches tens of megabytes of
// weights, and it does not promise the same answer twice on two different machines. What it
// returns is `outlines` — plain geometry, no masks, no photograph.
//
// `facePieces` takes that and draws from it. It is arithmetic on plain numbers: same input, same
// output, on any machine, in Node, with no model and no face anywhere in sight.
//
// Which is why they are two functions rather than one. Store the `outlines` and you can replay
// the exact picture later, test the geometry without a browser, or accept a bug report that
// carries shapes instead of somebody's photograph. Behind a single call none of that is visible,
// and a caller has no reason to think the second half is worth keeping.
export {traceFace} from "./traceFace.js";
export {facePieces} from "./shapes.js";

// Fetching the models before anything needs them. There is no way to do this through
// `traceFace`: see the note in warmup.js.
export {warmUp} from "./warmup.js";
