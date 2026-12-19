# Canvas Area Selection (Duplicate & Delete)

The right-side rail (`#rail`) includes a **Select** icon button (`#selbtn`) below the
`+` (`#zin`) and `-` (`#zout`) zoom controls. Clicking it turns on marquee selection mode
so you can drag a rectangle around blocks on the canvas (like selecting a region of an
image) and act on them with icon-only **Duplicate** and **Delete** buttons.

## How to use

1. Click the **Select** button (dashed-corner marquee icon) on the right rail. It turns
   blue (`aria-pressed="true"`) and the canvas cursor becomes a crosshair.
2. Drag a rectangle over any blocks (mouse or touch), or tap a single block.
   - Selected blocks highlight in blue (`.blk.selected`), including any attached socketed
     input blocks.
   - For a `RepeatBlock` arch, hit-testing uses the arch's top bar, left pillar, and
     right cap rather than its hollow cavity: dragging strictly inside the cavity selects
     only the child blocks touched, while crossing the arch frame selects the whole loop
     together with its children.
   - Tapping blank canvas clears the current selection.
3. A floating icon-only action toolbar (`#selbar`) appears above the selection (or below
   if near the top edge) with two icon buttons:
   - **Duplicate** (`#seldup`, overlapping-squares icon): deep-clones each contiguous
     selected run into a new stack offset below the original, preserving `hub` slot when
     duplicating from a stack's Start block.
   - **Delete** (`#seldel`, trash-can icon): stops any affected running stack, removes the
     selected blocks (and any now-empty stacks), and drops a stale `hub` slot if the Start
     block is removed.
4. Click the **Select** button again or press `Escape` to exit selection mode and clear
   the selection. Pressing `Delete` or `Backspace` while blocks are selected (and no input
   or dialog is open) deletes them directly. Starting a drag from the bottom tray exits
   selection mode automatically.

## Implementation notes & tradeoffs

- Hit-boxes are recorded in `itemBoxes` during `buildSeq()`/`render()`, keeping selection
  accurate at every zoom level (`--cu`) and after scrolling/resizing.
- Running a `duplicateSelected()` or `deleteSelected()` exits selection mode and re-renders,
  which triggers `persistProgram()` autosave.
- Two-finger pinch-to-zoom still works in selection mode (it cancels the active marquee).
- **Manual verification needed:** jsdom does not perform real layout or touch input, so
  the visual positioning of `#selbar`, the `#rail` spacing on short viewports (`<=660px`),
  and real touch-device marquee dragging should be checked in a real browser.
