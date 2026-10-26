import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { normalizeLegacyAddress } from "./lib/legacyPath";
import { adminRoutes } from "./routes";

// Old /admin/… addresses open their page at the domain root. Before the
// router is created: it reads the location once, when it is made.
normalizeLegacyAddress();

const router = createBrowserRouter(adminRoutes);

export function AdminApp() {
  return <RouterProvider router={router} />;
}
