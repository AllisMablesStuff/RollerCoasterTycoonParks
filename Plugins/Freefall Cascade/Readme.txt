FREEFALL CASCADE 1.0.10
======================
Single-player OpenRCT2 JavaScript plugin

Creates waves of colourful launched freefalls!


INSTALL
-------
1. Close OpenRCT2.
2. Install FreefallCascade-1.0.10.js in your plugin directory.
   On Windows, this is most likely My Documents\OpenRCT2\plugin.
3. Restart OpenRCT2.


USE
---
Select "Freefall Cascade 1.0.10" from the map icon dropdown menu.

1. Set the parameters to configure your pattern.
2. Press "Choose placement" and find clear, owned land away from
   paths, rides, and park boundaries.
3. Middle-click to rotate the pattern.
4. Left-click to build. Press Escape to cancel.

The game may briefly appear unresponsive during construction.


NOTES
-----
- Construction flattens land and removes scenery and water.
- The plugin cannot remove arrays or restore the landscape.
- Each array can contain up to 240 rides. Be mindful of park limits
  and performance.
- Guests and mechanics cannot access the freefalls.
- Launched Freefall must be available in the scenario's research
  options.
- Back up important parks before using the plugin.

Use "Collapse help" or "Expand help" on the button row to hide or
show the instructions below the controls.

The "Disable breakdowns" button enables the park-wide cheat
"Disable all breakdowns" on demand. It applies to the entire park.
To clear it, use the game's cheat menu.


GRID AND COLOURS
----------------
- 1 to 48 columns and 1 to 48 rows, capped at 240 rides per placement.
  Square grids are capped at 15 x 15 (225 rides).
- Use 1-6 active colour slots. Colours repeat in the selected order.
  Small grids may use only part of the palette.
- Choose colours using the native OpenRCT2 colour picker or one of
  the 20 presets.
- A two-tile margin surrounds the bases and hidden access buildings.
  The plot measures (columns + 8) x (rows + 6) tiles, with dimensions
  swapped when rotated.


INVALID PLACEMENT
-----------------
Clicking an invalid placement location displays a native red
"Cannot place" dialog with the applicable causes, such as unowned
land, paths, rides, entrances, guests or staff, invalid terrain,
map boundaries, and scenario restrictions.

