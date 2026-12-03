# Community Media Packs

Share curated, public-stream **Media Packs** (playlists, favorites, category
chips, custom station names, and redistributable station artwork) so other
**Open Media Explorer** users can install them in one click without overwriting
their existing setup.

Submitting a pack via Pull Request adds you to the repository's **Contributors**
list once merged!

## 1. Export your pack from Open Media Explorer (v0.2.3+)

1. Open **Settings -> Data -> Media Packs** and click **Export Media Pack**.
2. Select the playlists, favorites, and station pictures you want to share.
   - Public streams (including safe query parameters like `?format=aac` and
     `?channel=123`) are kept automatically.
   - Private/local network addresses and credential tokens are scrubbed
     automatically.
3. Unzip the exported `.zip` file locally. You should see:
   ```text
   pack.json
   playlists/
     *.m3u8
   images/           (optional - only include artwork you have rights to share)
     *.png / *.jpg / *.webp / *.gif
   ```
4. Pick a short lowercase folder slug for your pack, e.g. `packs/my-radio-pack/`.
   Add a short `README.md` inside your pack folder describing what's included
   (stream types, genres, and any artwork credits).

## 2. Open a Pull Request (No Git Required - Web Browser Method)

1. Click **Fork** at the top-right of
   [aivrar/Open-Media-Explorer](https://github.com/aivrar/Open-Media-Explorer)
   to create your own copy on GitHub.
2. In your fork, open the `packs/` folder.
3. Click **Add file -> Upload files** (or **Create new file** to type
   `my-pack-name/README.md` first, which creates the folder).
4. Drag and drop your unpacked `pack.json`, `playlists/` folder, and optional
   `images/` folder into `packs/<your-pack-name>/`.
5. Scroll down, enter a commit message like `Add <pack-name> media pack`, and
   click **Commit changes**.
6. Click **Contribute -> Open pull request** at the top of your fork and submit!

## 2b. Alternative: Open a Pull Request via Git CLI

```powershell
git clone https://github.com/<your-username>/Open-Media-Explorer.git
cd Open-Media-Explorer
git checkout -b pack/<your-pack-name>
# Copy your unpacked pack files into packs/<your-pack-name>/
git add packs/<your-pack-name>
git commit -m "Add <your-pack-name> media pack"
git push -u origin pack/<your-pack-name>
```

Then open the Pull Request link printed by GitHub.

## Pack Guidelines

- **Public streams only:** No paid IPTV logins, private tokens, or local-network
  addresses.
- **Unpacked files in PRs:** Commit the unzipped `pack.json`, `playlists/*.m3u8`,
  and optional `images/*` directly under `packs/<pack-name>/` (rather than a
  nested `.zip`) so reviewers can inspect diffs cleanly.
- **Artwork rights:** Only include images you created, own, or are licensed to
  redistribute (public domain / CC0 / permissive license); otherwise omit
  `images/` and users will still get the full playlist + favorites cleanly.
- **Installing a pack:** Zip the contents of any `packs/<pack-name>/` folder
  (with `pack.json` at the zip root) and import it via **Settings -> Data ->
  Media Packs -> Import Media Pack** — imports are strictly additive and never
  overwrite or delete existing playlists, favorites, categories, names, or
  station images.
