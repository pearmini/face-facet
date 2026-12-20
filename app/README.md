# face-facet — the app

Point a camera at a face, or drop in a photo, and watch it fall into shapes.

A showcase for the `face-facet` library in the folder above. The library turns a photograph into
twelve to thirty non-overlapping polygons; this gives them somewhere to arrive.

```bash
npm install            # from the repo root — this is a workspace
npm run dev:app        # http://localhost:5173
npm run build:app
```

The gallery is optional. Without `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` the app still
takes a photograph and draws it; the Gallery link and the two save buttons are simply not shown.

## The front page: Start · Take a portrait · Upload a portrait

Three ways in, and the order is the argument. **Start** is first and the dark one because it
asks nothing of you: stand there and the drawing follows you, frame after frame. The other two
want something first — a face held in a square and a deliberate shutter press, or a file you
already have. The live path was given the dark button for a kiosk with a queue behind it, and
it turned out to be the right first button anywhere: the first thing on a page about faces
should be the thing that starts drawing yours.

The labels say what happens, not which mode you are in. **Go live** named a mode and asked you
to know what the modes were; **Start** asks nothing. **Take a portrait** and **Upload a
portrait** are deliberately a pair — the same thing arriving two ways, one through the camera
and one off the disk.

A show reorders nothing. It only drops the file picker and shortens the camera's label; see
Show mode below.

## What it does with your photograph

Nothing is uploaded. Both models run in this browser, the camera frame is drawn to a canvas,
measured, and discarded, and the stream stops the instant the frame is taken — the camera light
goes out while the picture is being worked out.

Nothing is stored unless a button is pressed, and there are two different buttons for two
different asks:

|                    | what it sends                     | who can read it          |
| ------------------ | --------------------------------- | ------------------------ |
| **Add to gallery** | the drawn pieces and the outlines | anyone                   |
| **Looks off?**     | the outlines and an optional note | nobody, through this key |

Neither sends the photograph, and neither uploads a file: each is one database row. "Looks off?"
carries nothing identifying the device — no browser id — so a report cannot be joined to an
gallery entry or to another report.

There is no telemetry. Nothing at all is collected from somebody who presses neither button.

## How the reveal works

Every piece starts off the edge of the frame, on the ray from the middle of the picture through
the place it belongs, and travels in. Near the middle lands first. About two seconds all in.

The pieces are **bitmaps, not live SVG**, and that is the one non-obvious decision in here.
Each shape wears two filters — a paper grain and a five-stage wash with four-octave turbulence —
so animating them live would re-run the whole stack every frame. Worse, `feTurbulence` is
evaluated in _user space_: move a filtered element and it samples a different part of the noise
field, so the paint crawls over the shape as it travels.

So each piece is painted once at the position it will end up at, and the bitmap is flown. The
texture is fixed at the moment of baking, which means it holds still in flight and — the point of
the exercise — the picture once everything lands is exactly the picture the library's own
renderer draws. `npm run sprites` measures that on all ten fixtures.

Two things that look like details and are not:

- The bake rectangle is **snapped out to whole device pixels**. Without it the sprites are
  visibly right and measurably wrong, because a fractional rectangle both rasterizes on a grid
  offset from the page's and gets resampled by `drawImage`.
- Pieces are pushed out along their ray until the **whole sprite clears an edge**, solved per
  edge. Pushing out by a fixed half-diagonal clears the frame only when the ray is perpendicular
  to the edge it exits; on a diagonal the piece starts tangent, which reads as waiting rather
  than arriving.

## Files

|                            |                                                                          |
| -------------------------- | ------------------------------------------------------------------------ |
| `src/App.jsx`              | one `phase` string; warm-up, capture, progress, the two save buttons     |
| `src/capture.js`           | camera and file into a canvas at one working size; EXIF; camera errors   |
| `src/watercolorSprites.js` | paints each piece once and rasterizes it                                 |
| `src/revealAnimation.js`   | `planReveal` / `drawReveal`, and `startFacetReveal` around them          |
| `src/Reveal.jsx`           | owns the sprites and the canvas together, so both are released together  |
| `src/liveFacets.js`        | the live loop: grab, trace, draw, and only then grab again               |
| `src/LiveView.jsx`         | the live screen — the camera, the picture beside it, and two buttons     |
| `src/hooks/useShowMode.js` | reads `?show=true`, and keeps it on every in-app link                    |
| `src/ScanToSave.jsx`       | the QR a phone takes the picture away with, in show mode                 |
| `src/lib/imageUpload.js`   | the only thing in the app that sends a picture anywhere                  |
| `src/lib/record.js`        | what a portrait becomes when it is written down                          |
| `src/lib/thumbnail.js`     | the card's picture, painted once at save time instead of on every visit  |
| `src/lib/galleryApi.js`    | the gallery: one request a section, never selecting `outlines`           |
| `supabase/*.sql`           | the two tables and the two buckets, their policies and their size limits |

The look itself lives in `../shared/watercolor.js`, which the library's dev page imports too, so
the washes here and the washes there cannot drift apart.

## Gallery thumbnails

A card used to be an `<svg>` painted from the row's `pieces`: a paper filter and a four-octave
turbulence wash **per piece**, and a portrait averages seventeen. Measured on the live gallery
once the show section filled up — **93 cards, 1,742 `feTurbulence` filters, 13,968 DOM nodes**,
all of it rebuilt in every visitor's browser on every visit, to arrive at pictures that had not
changed since the rows were written. Only 201 KB crossed the network; this was never a bandwidth
problem.

So `facets.thumb_url` holds a 480px WebP, about 11 KB, painted by `src/lib/thumbnail.js` using
the same `watercolor()` the SVG download calls — a thumbnail painted by a second renderer is one
that can disagree with the portrait it stands for.

Three things about it are load-bearing:

- **The upload happens before the insert.** `facets` has deliberately no update policy, so an
  anonymous visitor gets exactly one write and the URL has to be in hand when it happens.
- **It is allowed to fail.** A thumbnail that cannot be made or uploaded is logged and the row
  is written with `thumb_url` null. `Watercolor.jsx` still paints those, along with the bundled
  examples and every row written before the column existed.
- **`pad: 0`.** `watercolor()` pads by 24 for the download, where a wash past the frame would be
  cut. A padded thumbnail sits smaller inside its square than the card it replaces.

## No paging, and pictures that arrive with the viewport

The community grid used to page on scroll: a sentinel at the foot of it, an
`IntersectionObserver`, a keyset cursor on `(created_at, id)`, and a spinner for the next
screenful. All of that existed for one reason — every card carried its own `pieces`, so a long
gallery could not arrive at once.

With the picture stored, `pieces` is only needed for a card that has no thumbnail. Dropping it
from the list query took the same 94 rows from **184 KB to 32 KB**: less than one page used to
cost. So each section is one request now, and what replaces "load as you scroll" is the part
that was always the browser's own job:

- `loading="lazy"` on the image, so a picture is fetched as it comes within reach of the
  viewport. Measured on a phone viewport: **0 thumbnails on open** — the first screen is all
  examples — then 10, 20, 30 as you scroll, and only the 36 you actually passed if you jump.
- `content-visibility: auto` on the card, so one that nobody has scrolled to is not laid out.
- `aspect-ratio: 1` on the card, so a skipped one still reserves the right height.

The rare row with no thumbnail gets its geometry from a second, tiny query rather than a fatter
first one — so the SVG fallback survives without every visitor paying for it. Today no row needs
it and that query never fires.

`npm run thumbs` paints what is missing (add `--write`); `npm run thumbs:gc` deletes images no
row points at. Orphans exist on purpose: removing a portrait deletes the row and leaves the
image, because a storage delete policy loose enough to let you remove your own card would let
anybody remove anybody's.

Honest about what this did not fix: the scroll stutter on a long gallery is the cost of laying
out ninety cards, not of the filters. Measured at 6× CPU throttle, worst frame was 37.9 ms
as-is and 39.1 ms with the filters removed — removing them changes nothing a thumb can feel.

`content-visibility: auto` on `.card` has been there since the gallery had two sections, so the
browser was already skipping the cards nobody had scrolled to. What it could not do was give a
skipped card the right HEIGHT: a skipped card's size comes from `contain-intrinsic-size`, which
was a flat 260px guess against a card as wide as the column, so the page grew as you scrolled —
26,063px to 30,767px over one pass of a 93-card gallery, dragging the scrollbar and your place
in it the whole way. `aspect-ratio: 1` on the card answers for every card, skipped or drawn, and
the guess is gone with it. Measured after: 34,393px at every scroll position.

## Show mode

`?show=true` reads the same app as a kiosk. It is for a machine standing unattended in a room —
the NYU ITP Winter Show, to begin with — and it changes five things:

- **Upload a portrait is gone.** It opens the host laptop's file picker in front of a queue of
  strangers, which shows them a folder that is none of their business and offers them nothing
  they could have brought with them.
- **The camera button says Photo**, not **Take a portrait**. Short enough to take in sideways,
  and it names the single way it differs from the button beside it.
- **The GitHub link becomes a fullscreen button**, which disappears once the page is full screen.
  Nothing else in the corner leads away from the piece.
- **Download PNG and Download SVG become Scan to save.** A file saved here lands on the host's
  disk, which is the one computer in the room that does not want it. Pressing Scan uploads the
  rendered PNG to [litterbox](https://litterbox.catbox.moe/) for 24 hours and draws the address
  as a QR code. Nothing is uploaded unless that button is pressed — see the Privacy section of
  the root README, which this changes.
- **Three hosts, in order** (`src/lib/imageUpload.js`): litterbox, then
  [catbox](https://catbox.moe/) — the same operator's permanent half — then a public `portraits`
  bucket in this project's own Supabase. Least-cost-first, not most-reliable-first: litterbox is
  asked first because its files die in a day, and our own storage last because it spends our free
  tier rather than because it is worse. Each host gets 20 seconds.

  Litterbox spent 19 December 2026 returning 500 to every file over about 64 KB while its own
  site was up, and 403 after a few retries from one address — at a show, that is the kiosk
  blocking itself while a visitor presses Scan again. Almost nothing else free is usable from a
  browser: 0x0.st has uploads disabled, x0.at is down, uguu.se and bashupload.com no longer
  resolve, tmpfiles.org serves an advertising page instead of the image, and the pomf family
  (pomf.lain.la, qu.ax) upload fine but send no `access-control-allow-origin`, so the page cannot
  read the address back out.

  The bucket needs `supabase/storage.sql` run once — it is public, PNG only, capped at 5 MB, and
  anonymous visitors may insert and nothing else.

- **Looks off? is gone.** It is a line to the author, not to the audience.

The flag rides on every in-app link, so one tap on Gallery cannot walk the kiosk back onto the
ordinary site. That is `to()` in `src/hooks/useShowMode.js`; a `<Link>` that does not go through
it is a way out of show mode.

A portrait added from the kiosk is written with `show_tag = 'itp-winter-2026'` (`src/lib/show.js`,
one constant for the tag and its heading). The gallery gives those a section of their own, which
sits above the community in show mode and below it everywhere else — and the community section
asks only for untagged rows, so nothing appears twice.

## The gallery page

It always works. The ten fixtures ship with the app as `examples.json` — 16KB of geometry, baked
by `npm run examples` — so the page has faces in it before anyone has added one, and with no
backend at all. Portraits people add appear in a second section below them, and
portraits made at a show in a third — see Show mode above.

The Gallery link is always in the corner. Add to gallery and Looks off? are the only parts that
need Supabase, and they are hidden rather than shown-and-broken when it is not configured. To turn them on:

1. Run `supabase/facets.sql`, `supabase/reports.sql`, `supabase/storage.sql` and
   `supabase/thumbs.sql` in the Supabase SQL editor. Re-run
   `facets.sql` whenever it changes and **before deploying the change**: every list query names
   its columns, so a frontend asking for a column the table does not have fails the whole
   gallery, not only the feature that added it. The file is written to be re-runnable.
2. Put the URL and anon key in `.env.local`, and in the Vercel project.

No storage bucket: there are no files, only rows.

Deploy is Vercel from the **repository root**, not from `app/`: this is an npm workspace, so the
install has to run at the root for the app's `face-facet: file:..` to resolve. The root
`vercel.json` therefore carries the build command (`npm run build:app`), the output directory
(`app/dist`) and the SPA rewrite — a project rooted at `app/` would not see it. Install runs with
`--ignore-scripts`, because `onnxruntime-node` (a hard dependency of Transformers.js) fetches a
CUDA binary on postinstall that 404s on the builder; the browser build resolves `onnxruntime-web`
and never reaches it.

Worth knowing before relying on it: `browser_id` is a random value this browser made up and sends
in a header, and it is readable through the public select — so "delete your own" is a
convenience, not a protection, and the rate-limit trigger is advisory for the same reason. Fine
for an gallery of drawings; it would not be for anything that mattered. Making it real means a
server holding the service key, which is the one piece of backend this design would be worth
adding.
