// `face-facet/watercolor` — one function, and this file is the whole of what is published.
//
// Not an index of `shared/`, despite the name: `shared/reports.js` is app plumbing and does not
// ship at all. This is the index of the one module here that does.
//
// A barrel rather than pointing `exports` straight at the implementation, for the same reason
// `src/index.js` is one. Everything lives in `watercolor.js` beside it, and that is a working
// file: the app and the dev page import it directly, by relative path, and it exports a dozen
// other things to them — the filter stacks as markup, the palette, the shape-to-SVG ladder —
// because six callers in this repository assemble the washes six different ways. None of that
// is a published promise. What is public is the line below, and adding to it is deliberate.
//
// The library itself does not import any of this, and the main entry does not re-export it:
// `face-facet` returns geometry and draws nothing, as it always has. This is opt-in, and it is
// here because the look is the part nobody can rediscover from `pieces` alone.
export {watercolor} from "./watercolor.js";
