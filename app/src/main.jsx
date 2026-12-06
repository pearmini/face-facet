import {StrictMode, Suspense, lazy} from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter, Navigate, Route, Routes} from "react-router-dom";
import {Analytics} from "@vercel/analytics/react";
import App from "./App.jsx";
import GalleryPage from "./GalleryPage.jsx";
import FacetPage from "./FacetPage.jsx";
import "./index.css";

// The explainer, split out of the entry chunk.
//
// It carries `steps.json` — every stage of one portrait's geometry, 14.7 KB of it — and someone
// who opens the camera never looks at it. Imported statically that file sat in the bundle every
// visitor downloads before the camera could start, which is the opposite of the reason the
// geometry is baked at build time at all.
const AboutPage = lazy(() => import("./AboutPage.jsx"));

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route
          path="/about"
          element={
            // No fallback to speak of: the chunk is small and on a fast connection a spinner
            // would flash rather than inform. The blank is the bar's own background, so the
            // page does not jump when it arrives.
            <Suspense fallback={<div className="app app--scroll" />}>
              <AboutPage />
            </Suspense>
          }
        />
        {/* The page was /archive until the name changed, and it was live at that address.
            A link someone saved should land somewhere rather than on a blank page. */}
        <Route path="/archive" element={<Navigate to="/gallery" replace />} />
        <Route path="/facet/:id" element={<FacetPage />} />
      </Routes>
    </BrowserRouter>
    <Analytics />
  </StrictMode>,
);
