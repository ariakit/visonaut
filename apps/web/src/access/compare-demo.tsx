import { cx } from "clava";
import { Bell, ChevronsLeftRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Frame } from "../components/ui/frame.tsx";
import { Layer } from "../components/ui/layer.tsx";
import { Text } from "../components/ui/text.tsx";

/** A small component as a capture shows it, before or after a change. */
function DemoCapture({ changed }: { changed?: boolean }) {
  return (
    <Frame
      $layer="canvas"
      $border
      $rounded={changed ? "2xl" : "md"}
      $forceRounded
      $p={5}
      className={cx("grid h-full content-between gap-6", changed && "shadow-lg")}
    >
      <div className="flex items-start gap-3">
        <Frame
          $layer="brand"
          $mix={changed ? 15 : undefined}
          $rounded={changed ? "full" : "md"}
          $forceRounded
          $p={2.5}
        >
          <Bell className="size-5" />
        </Frame>
        <div className="grid flex-1 gap-1">
          <p className="font-semibold">New comment</p>
          <Text $ink={70} render={<p />}>
            Hana replied to your review.
          </Text>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Frame
          $lightnessOffset
          $rounded={changed ? "full" : "md"}
          $forceRounded
          $p={2}
          className="px-4!"
        >
          Later
        </Frame>
        <Frame
          $layer="brand"
          $rounded={changed ? "full" : "md"}
          $forceRounded
          $p={2}
          className="px-4!"
        >
          Open
        </Frame>
      </div>
    </Frame>
  );
}

/**
 * What the app does, as a picture: one component before and after a change,
 * with a line between them that follows the pointer.
 */
export function CompareDemo() {
  const [position, setPosition] = useState(50);
  return (
    <div
      aria-hidden
      className="relative h-52 w-full max-w-md touch-none select-none"
      onPointerMove={(event) => {
        const { left, width } = event.currentTarget.getBoundingClientRect();
        const share = ((event.clientX - left) / width) * 100;
        setPosition(Math.min(96, Math.max(4, share)));
      }}
    >
      <Badge className="absolute -top-9 left-0">Baseline</Badge>
      <Badge $layer="brand" className="absolute -top-9 right-0">
        Current
      </Badge>
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(-2rem ${100 - position}% -2rem -2rem)` }}
      >
        <DemoCapture />
      </div>
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(-2rem -2rem -2rem ${position}%)` }}
      >
        <DemoCapture changed />
      </div>
      <div className="absolute -inset-y-3 w-0" style={{ left: `${position}%` }}>
        <Layer $layer="brand" className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full" />
        <Layer
          $layer="brand"
          className="absolute top-1/2 grid size-7 -translate-1/2 place-items-center rounded-full shadow"
        >
          <ChevronsLeftRight className="size-4" />
        </Layer>
      </div>
    </div>
  );
}
