# Open Media Explorer v0.2.49

Release focused on two **Discussion #9** Computer folder tree upgrades: a true blank left indentation gutter with accent-highlighted expanded folder headers, and a global **Always expand subfolders** toggle moved to the Computer toolbar with an expanded-tree bars icon.

## Highlights

### Computer -- Folder Tree Indentation and Accent Headers (Discussion #9)
- **Nested rows shift inward:** Expanded subfolder tracks and nested child subfolders now shift their entire row contents (star, track number, title, and icons) inward by a clear blank left gutter (32 px per level up to 96 px, adapting gracefully on narrow panels) with a subtle 1 px vertical guide line, keeping Length columns aligned and 36 px virtualized row height crisp.
- **Expanded headers use the theme accent:** Expanded subfolder header rows now inherit the active theme's accent highlight (for example yellow/amber background with dark text in Studio Amber & Teal, teal with dark text in Dark, deep teal with white text in Light) across folder label, icon, chevron, song count, hover, and keyboard focus rings, while collapsed subfolder rows stay neutral.

### Computer -- Always Expand Subfolders Toolbar Toggle (Discussion #9)
- **Moved to the Computer toolbar:** The global **Always expand subfolders** toggle left the per-folder right-hand panel header and now sits in the top Computer toolbar right beside **Shuffle all** (shown in Music -> Folders view only), leaving only the per-folder **Expand all / Collapse all** chevron beside **Rescan** and **Close** inside the panel.
- **Expanded-tree bars icon:** The padlock icon is replaced with a pixel-crisp five-bar expanded-tree icon (full bar on top and bottom with three shorter indented bars inside), lighting up in the active theme accent when enabled and preserving the same `settings.computerFoldersExpandLock` setting and profile backup compatibility.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.49-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
