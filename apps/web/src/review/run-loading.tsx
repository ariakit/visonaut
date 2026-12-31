import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { SessionMenu } from "../components/kit/shell.tsx";
import { Button, ButtonSlot } from "../components/ui/button.tsx";
import { Layer } from "../components/ui/layer.tsx";
import {
  Shell,
  ShellEnd,
  ShellFull,
  ShellHeader,
  ShellMain,
  ShellMainBody,
  ShellStart,
} from "../components/ui/shell.tsx";
import { Skeleton, SkeletonBox, SkeletonLine } from "../components/ui/skeleton.tsx";

const rows = [0, 1, 2, 3];

/**
 * The rows of each style of the list. The server does not know the style, so
 * it sends all of them, and the `rows-*` variants show one before the first
 * paint.
 */
function RowShapes() {
  return (
    <>
      <div className="grid gap-4 p-4 rows-gallery:hidden rows-names:hidden">
        {rows.map((row) => (
          <div key={row} className="flex items-center gap-3">
            <SkeletonBox className="aspect-3/2 w-20 rounded-md" />
            <div className="grid flex-1 gap-1">
              <SkeletonLine className="w-3/4" />
              <SkeletonLine className="w-1/2" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden gap-6 overflow-clip p-4 rows-gallery:grid">
        {rows.map((row) => (
          <div key={row} className="grid gap-2">
            <SkeletonBox className="aspect-3/2 w-full rounded-md" />
            <SkeletonLine className="w-1/2" />
          </div>
        ))}
      </div>
      <div className="hidden gap-4 p-4 rows-names:grid">
        {[...rows, 4, 5, 6].map((row) => (
          <SkeletonLine key={row} className="w-2/3" />
        ))}
      </div>
    </>
  );
}

/** The shape of the review page before the run loads. */
export function RunLoading() {
  return (
    <Shell>
      <ShellHeader $p={2}>
        <ShellStart $shrink>
          <Button aria-label="Queue" render={<Link to="/" />}>
            <ButtonSlot>
              <ArrowLeft />
            </ButtonSlot>
          </Button>
          <SkeletonLine className="w-64" />
        </ShellStart>
        <ShellEnd>
          <SessionMenu />
        </ShellEnd>
      </ShellHeader>
      <ShellMain $size="auto" $p="none" $py="none" $maxWidth="100%" aria-busy="true">
        <ShellMainBody>
          <ShellFull>
            <h1 className="sr-only">Loading the run</h1>
            {/* The size of the review page, with its 1px for the line of the
                header, so the page has no scrollbar before the run loads. */}
            <Skeleton className="flex h-[calc(100dvh-var(--shell-header-height)-1px)]">
              <div className="flex w-88 flex-none flex-col border-e border-(--ak-edge) list-closed:hidden max-lg:hidden">
                <div className="flex min-h-16 items-center border-b border-(--ak-edge) px-2">
                  <SkeletonBox className="h-9 w-full rounded-lg" />
                </div>
                <RowShapes />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex min-h-16 flex-none items-center gap-4 border-b border-(--ak-edge) px-4 max-lg:min-h-26">
                  <SkeletonLine className="w-40" />
                  <SkeletonBox className="ms-auto h-8 w-80 max-w-1/2 rounded-lg" />
                </div>
                <Layer $darken={1.5} className="flex-1" />
                {/* A narrow page has the pictures under the stage, and more
                    rows in its bar. */}
                <div className="h-33 flex-none border-t border-(--ak-edge) lg:hidden" />
                <div className="flex h-14 flex-none items-center justify-between border-t border-(--ak-edge) px-4 max-lg:h-26 max-sm:h-34">
                  <SkeletonBox className="h-8 w-64 rounded-lg" />
                  <SkeletonBox className="h-8 w-44 rounded-lg" />
                </div>
              </div>
            </Skeleton>
          </ShellFull>
        </ShellMainBody>
      </ShellMain>
    </Shell>
  );
}
