import {createClient} from "@supabase/supabase-js";
import {getBrowserId} from "./browserId.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Everything to do with the gallery is optional. Without the two variables the app still takes
// a photograph and draws it; the two save buttons are simply not offered — the Gallery link
// stays, because the examples ship with the app. A clone with no Supabase project should work
// on the first `npm run dev`, not throw.
export function isGalleryConfigured() {
  return Boolean(url && anonKey);
}

let client = null;

export function getSupabase() {
  if (!isGalleryConfigured()) return null;
  if (!client) {
    client = createClient(url, anonKey, {
      // Sent on every request so the delete policy can compare it with the row's browser_id.
      global: {headers: {"x-browser-id": getBrowserId()}},
    });
  }
  return client;
}
