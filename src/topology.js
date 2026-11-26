import {feature} from "topojson-client";
import {topology} from "topojson-server";
import {simplify} from "./simplify.js";

function closeRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring : [...ring, ring[0]];
}

function openRing(ring) {
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring.slice(0, -1) : ring;
}

function ringsOf(topo, object) {
  const geometry = feature(topo, object).geometry;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => openRing(polygon[0])).filter((ring) => ring.length >= 3);
}

// Simplifies every region against one shared topology rather than each on its own.
//
// Where two regions meet, the border belongs to both. Traced and simplified separately it lands
// in two places, and they overlap or leave a gap between them. Extracted as one arc and
// simplified once, both regions are rebuilt from the same points, so the border is identical by
// construction — they cannot overlap however hard it is simplified. One weight across every arc
// also means detail is spent evenly, instead of whichever region had the awkward neighbour
// ending up the most detailed.
//
// tolerance is how far, in pixels, an outline may stray from the boundary it was traced from.
// The same value is used for every arc, so no part of any border is described more loosely than
// another, and each region keeps however many vertices its own shape needs to meet it — a plain
// collar settles at four, a head of hair takes more. Budgeting a vertex count instead couples
// the regions: whichever one is most intricate drives the others down to triangles.
//
// adjust, if given, moves each point of the simplified arcs; applied there rather than to the
// rebuilt rings so a border shared by two regions still moves as one.
export function simplifyTogether(regionRings, {tolerance = 0, adjust} = {}) {
  const names = Object.keys(regionRings).filter((name) => regionRings[name].length);
  if (!names.length) return {};

  const objects = {};
  for (const name of names) {
    const rings = regionRings[name].map(closeRing);
    objects[name] =
      rings.length === 1
        ? {type: "Polygon", coordinates: [rings[0]]}
        : {type: "MultiPolygon", coordinates: rings.map((ring) => [ring])};
  }

  const topo = topology(objects);
  let arcs = topo.arcs.map((arc) => simplify(arc, tolerance));
  if (adjust) arcs = arcs.map((arc) => arc.map((point) => adjust(point)));
  const simplified = {...topo, arcs};

  const out = {};
  for (const name of names) out[name] = ringsOf(simplified, simplified.objects[name]);
  return out;
}
