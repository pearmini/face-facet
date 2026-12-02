import {recordColumns} from "./record.js";
import {getSupabase} from "./supabase.js";

// "Looks off?" — a write-only drop box.
//
// Separate from the gallery because the two asks are different. Adding a portrait publishes it;
// reporting a bad one does not, and someone who thinks the picture is wrong is the last person
// who should have it put on a public page. So `reports` has an insert policy and no select
// policy at all: not readable by anyone through this key, including whoever sent it.
//
// Nothing here identifies a device. No `browser_id`, deliberately — it would let reports be
// joined to gallery entries and to each other, and it buys only the ability to retract one.
// The trade is the other way round from the gallery's: there is nothing to tie to a person, so
// there is nothing to retract.
//
// The photograph is not sent. The outlines are, because reproducing the fault is the entire
// point and `faceShapes` replays them exactly.

const NOTE_LIMIT = 500;

export async function addReport(record, note) {
  const supabase = getSupabase();
  if (!supabase) throw new Error("reporting is not configured");
  const {error} = await supabase
    .from("reports")
    .insert({...recordColumns(record), note: note ? note.slice(0, NOTE_LIMIT) : null});
  if (error) throw error;
}

export {NOTE_LIMIT};
