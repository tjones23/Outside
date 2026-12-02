import { notFound } from "next/navigation";

/**
 * Unknown addresses land here rather than at the root, so the 404 page
 * (app)/not-found.tsx renders inside the app's shell for a signed-in visitor.
 */
export default function Missing() {
  notFound();
}
