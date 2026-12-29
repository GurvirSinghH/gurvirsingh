import { useEffect, useState, type ComponentType } from "react";
import PageHeader from "../components/PageHeader";

/**
 * The /admin route. The prerendered page is only this shell; the Write page itself
 * (src/pages/Admin.tsx, with its Markdown preview) is downloaded when someone opens
 * /admin, so it adds nothing to the rest of the site.
 */
export default function AdminRoute() {
  const [Page, setPage] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    import("./Admin").then(
      (module) => active && setPage(() => module.default),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, []);

  if (Page) return <Page />;

  return (
    <PageHeader title="Write" eyebrow="Private">
      <p>{failed ? "The page didn't load. Check your connection and reload." : "Loading…"}</p>
    </PageHeader>
  );
}
