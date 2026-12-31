// The few style constants that more than one page uses.

/** Portals leave the shell, so a popup needs the text size of the shell again. */
export const overlayText = "text-sm";

/** The bars at the top of the list and of the stage have one height. */
export const panelHeader = "min-h-16";

/**
 * How much of its color a tinted surface has, in percent. Chrome 159 and some
 * older versions drop the hue of a mix with an OKLCH chroma of 0.02 or less, so
 * a paler yellow surface is pink there.
 */
export const surfaceMix = 15;

/** The stroke of each icon that is not a status mark. */
export const iconStroke = 1.75;

/** The stroke of a status mark, so that it reads at 12 px. */
export const markStroke = 2.25;

/** An image fades in over 80 ms after a selection. */
export const imageMotion =
  "motion-safe:starting:opacity-0 motion-safe:transition-opacity motion-safe:duration-80";
