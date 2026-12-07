// `face-facet/watercolor`, and this one line is the whole of it.
//
// Not an index of `shared/` despite the name — `shared/reports.js` is app plumbing and does not
// ship. A barrel rather than pointing `exports` at `watercolor.js` directly, because that file
// exports a dozen other things to the app and the dev page, which import it by relative path,
// and none of that should become published API by accident. Adding to this list is deliberate.
export {watercolor} from "./watercolor.js";
