# Where the test photographs come from

They are here so the pipeline can be run against a real face without a camera. None of them is
of anybody connected to this project.

One of them leaves this folder. `pair.jpg` is copied byte for byte to `app/src/assets/pair.jpg`,
where it is the first picture on the app's "How it works" page — so it is the one photograph this
project publishes, and the only one whose licence allows that. That is why the page uses it and
not a better-looking fixture: see the header of `script/make-steps.js`. Keep the two copies
identical, or re-derive the page's geometry with `npm run steps` if ever they diverge.

| file | source | licence |
|---|---|---|
| pair.jpg | [Pexels 3225723](https://www.pexels.com/photo/two-women-smiling-3225723/), cropped to head and shoulders and scaled to 900 px wide | [Pexels licence](https://www.pexels.com/license/) — free to use, no attribution required |

The rest predate this file and their provenance was not recorded.
