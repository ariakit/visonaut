import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import { Compass } from "lucide-react";
import { listDisplayScript } from "../components/kit/list/list-display.ts";
import { EmptyState } from "../components/kit/notice.tsx";
import { AppShell, PageMain } from "../components/kit/shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { pageTitle } from "../page-title.ts";
import "../styles.css";

export const Route = createRootRoute({
  head: ({ match }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      // A URL that no route matches renders the not found page of this route.
      // The one head gives its title, so the document has one title element.
      { title: match._notFound ? pageTitle("Page not found") : "Visonaut" },
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
    // Each document has it, so the loading shape of a run is right also after
    // a click in the Queue.
    scripts: [{ children: listDisplayScript }],
  }),
  component: Root,
  notFoundComponent: NotFound,
});

/** The page of a URL that the app does not have: the shell and a way to the Queue. */
function NotFound() {
  return (
    <AppShell>
      <PageMain>
        <EmptyState
          icon={Compass}
          title="Page not found"
          action={
            <Button $layer="brand" render={<Link to="/" />}>
              Open the Queue
            </Button>
          }
        >
          Visonaut has no page at this address.
        </EmptyState>
      </PageMain>
    </AppShell>
  );
}

function Root() {
  return (
    // The script of the head sets attributes here before hydration.
    <html lang="en" className="[font-synthesis:none]" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
