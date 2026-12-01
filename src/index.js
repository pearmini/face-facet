export {facet} from "./facet.js";

// Below the models. `faceShapes` takes what `traceRegions` produced — plain numbers, no masks,
// no photograph — and draws the same picture from it anywhere, which is what makes a saved
// portrait replayable and the geometry testable without a browser or a face.
export {DEFAULTS, faceShapes, withDefaults} from "./shapes.js";
export {traceRegions} from "./trace.js";

// Fetching the models before anything needs them. There is no way to do this through `facet`:
// see the note in warmup.js.
export {warmUp} from "./warmup.js";
