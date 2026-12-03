import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter, Navigate, Route, Routes} from "react-router-dom";
import App from "./App.jsx";
import AboutPage from "./AboutPage.jsx";
import GalleryPage from "./GalleryPage.jsx";
import FacetPage from "./FacetPage.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/about" element={<AboutPage />} />
        {/* The page was /archive until the name changed, and it was live at that address.
            A link someone saved should land somewhere rather than on a blank page. */}
        <Route path="/archive" element={<Navigate to="/gallery" replace />} />
        <Route path="/facet/:id" element={<FacetPage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
