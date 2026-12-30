# Sidebars on Hover

Keep your sidebars out of the way until you need them. Move the mouse to a sidebar icon or the edge of the window and the sidebar opens, already wide enough to read. Move away and it closes.

![The left sidebar opens on hover, widens to fit long note names, and closes when the mouse leaves](images/left-sidebar.gif)

Desktop only.

## See it in action

**Right sidebar:** opens from its icon or the window edge, wide enough to show all of its top icons.

![The right sidebar opens from its icon and from the window edge, and closes when the mouse leaves](images/right-sidebar.gif)

**Pinning:** double-click either icon to keep that sidebar open, and double-click again to unpin it.

![Double-clicking a sidebar icon colors it and keeps the sidebar open after the mouse leaves](images/pin.gif)

These clips use the optional **Float over the note** setting. By default, sidebars push the note aside.

## Features

- **Hover to open** from the sidebar icons or the window edges.
- **Widths that fit.** The left sidebar opens wide enough to show the longest name in your open file tree. The right sidebar opens wide enough to show all of its top icons.
- **Pin when you want it to stay.** Double-click a sidebar icon. The icon takes on your theme's accent color while the sidebar is pinned.
- **Push or float.** Sidebars can push the note aside, or float over it so your text doesn't move.
- **Stays open while you type**, for example when searching or renaming a file.

## How to use

| Action | Result |
| --- | --- |
| Rest the mouse on a sidebar icon or the left/right window edge | Opens that sidebar |
| Move the mouse out of the sidebar | Closes it, unless it is pinned |
| Double-click a sidebar icon | Pins the sidebar; double-click again to unpin |
| Single-click a sidebar icon | Opens or closes the sidebar |
| Use Obsidian's sidebar hotkeys | Works as usual; a sidebar opened this way is pinned |

A sidebar gets wider while open if its content needs it. It shrinks to fit the next time it opens. To set the width yourself, turn off **Auto-fit** for that sidebar and drag its border.

## Settings

| Setting | Default |
| --- | --- |
| Float over the note | Off |
| Stay open while typing | On |
| Open from the icon (left and right) | On |
| Open from the window edge (left and right) | On |
| Auto-fit (left and right) | On |
| Open delay | 120 ms |
| Close delay | 250 ms |
| Edge thickness | 5 px |
| Auto-fit maximum width | 80% of the window |

## Installation

### From Obsidian

Once the plugin is listed in the community directory: open **Settings → Community plugins → Browse**, search for "Sidebars on Hover", then install and enable it.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Put them in `<your vault>/.obsidian/plugins/sidebars-on-hover/`.
3. Reload Obsidian and enable the plugin under **Settings → Community plugins**.

## Privacy

The plugin makes no network requests and does not change your notes. It stores only its own settings.

## Compatibility

Obsidian has no public API for sidebar widths, so the plugin relies on some internal behavior. If an Obsidian update or a theme breaks something, please open an issue with your Obsidian version and theme name.

## License

[MIT](LICENSE)
