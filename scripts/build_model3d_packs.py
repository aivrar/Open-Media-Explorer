"""Build and optionally upload downloadable 3D model packs for Open Media Explorer.

Reads category groupings from MODEL_DIRECTORY.md and metadata from manifest.json,
packages animated .glb models into deterministic ZIP_STORED bundles, generates a
packs.json index with SHA-256 checksums, and can publish them to a non-latest
GitHub asset release.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile


DEFAULT_DIRECTORY = Path(r"D:\forma\MODEL_DIRECTORY.md")
DEFAULT_MANIFEST = Path(r"D:\forma\pack\manifest.json")
DEFAULT_MODELS_DIR = Path(r"E:\WorldMediaWindows\WorldMediaWindows-data\models3d")
DEFAULT_FALLBACK_MODELS_DIR = Path(r"D:\forma\pack")
DEFAULT_REPO = "aivrar/Open-Media-Explorer"
DEFAULT_TAG = "models3d-packs"
RELEASE_TITLE = "3D Model Packs (Downloadable Bundles)"
FIXED_ZIP_DATE = (2025, 1, 1, 0, 0, 0)
CHUNK_SIZE = 1024 * 1024

# Limits the app enforces on the index and on each pack it installs.
PACK_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}$")
PACK_FOLDER_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,60}$")
MAX_ZIP_ENTRIES = 1000
MAX_ZIP_BYTES = 1024 ** 3
MAX_UNPACKED_BYTES = int(1.2 * 1024 ** 3)
MAX_INDEX_BYTES = 512 * 1024
# Leaves room under the 61-character id limit for a "-NN" de-duplication suffix.
MAX_AUTO_SLUG = 55

# A category under a "###" heading is named "<## heading> > <### heading>".
CATEGORY_SEPARATOR = " > "
AAA = "AAA Sculpted Showcase (Nano Banana + Hunyuan3D-2)" + CATEGORY_SEPARATOR
TOON = "Toon Kit Characters (detailed, fully articulated)" + CATEGORY_SEPARATOR
CREATURE = (
    "Creature Kit (sculpted animals & fantasy creatures, fully articulated)"
    + CATEGORY_SEPARATOR
)
TOON_PEOPLE = TOON + "Toon People (dancers, musicians, jobs, sports, kids)"
BEASTS = CREATURE + "Four-Legged Beasts, Pets & Dragons"

# "part": (index, total) keeps one near-equal run of the sorted category files.
PACK_SPECS = [
    {
        "id": "aaa-showcase",
        "folder": "aaa_showcase",
        "title": "AAA Talking Heads & Heroes",
        "description": (
            "20 flagship high-detail sculpted giant talking heads (live jaw, eyes, "
            "lids, brows, tongue) and AAA anime heroes & heroines."
        ),
        "categories": [
            AAA + "AAA Giant Talking Heads & Busts",
            AAA + "AAA Heroes & Heroines",
        ],
    },
    {
        "id": "aaa-wildlife-sealife",
        "folder": "aaa_wildlife_sealife",
        "title": "AAA Wildlife, Sea Life & Birds",
        "description": (
            "36 flagship sculpted walking beasts, crawling creatures, sea life, "
            "and winged birds."
        ),
        "categories": [
            AAA + "AAA Walking Beasts",
            AAA + "AAA Crawling Creatures",
            AAA + "AAA Sea Life",
            AAA + "AAA Birds & Winged Creatures",
        ],
    },
    {
        "id": "aaa-aircraft",
        "folder": "aaa_aircraft",
        "title": "AAA Aircraft",
        "description": (
            "36 flagship sculpted jets, prop planes, helicopters, and sci-fi aircraft."
        ),
        "categories": [
            AAA + "AAA Aircraft",
        ],
    },
    {
        "id": "anime-club-dancers",
        "folder": "anime_club_dancers",
        "title": "Anime & Club Dancers",
        "description": (
            "Glam anime club idols and street/rave anime dancers with flowing hair, "
            "wings, and tails."
        ),
        "categories": [
            "Glam Anime Girls & Club Idols",
            "Anime Boys & Street/Club Dancers",
        ],
    },
    {
        "id": "classic-glam-stage",
        "folder": "classic_glam_stage",
        "title": "Classic Heroes, Glam & Stage Performers",
        "description": (
            "Vintage glam stars, classic uniforms, action heroes, world warriors, "
            "athletes, and stage performers."
        ),
        "categories": [
            "Vintage Glam, Uniform & Action Women",
            "Classic Heroes, Uniforms & Action Men",
            "World Warriors, Stage Performers & Athletes",
        ],
    },
    {
        "id": "fantasy-dragons-beasts",
        "folder": "fantasy_dragons_beasts",
        "title": "Fantasy, Dragons & Mythic Beasts",
        "description": (
            "Elves, demons, angels, paladins, wizards, western & eastern dragons, "
            "phoenix, griffin, and mecha kaiju."
        ),
        "categories": [
            "Fantasy Heroes, Villains & Mythic Figures",
            "Dragons & Mythic Beasts",
        ],
    },
    {
        "id": "aliens-robots-scifi",
        "folder": "aliens_robots_scifi",
        "title": "Aliens, Robots & Elementals",
        "description": (
            "Extraterrestrials, sci-fi droids, boombox/TV/vinyl-head bots, mechs, "
            "and crystal/lava golems."
        ),
        "categories": [
            "Aliens & Sci-Fi Extraterrestrials",
            "Robots, Object-Heads & Elementals",
        ],
    },
    {
        "id": "dancing-animals",
        "folder": "dancing_animals",
        "title": "Dancing Animals",
        "description": (
            "24 stylized dancing animals with live tails, wings, jaws, tentacles, "
            "and bunny ears."
        ),
        "categories": [
            "Dancing Animals",
        ],
    },
    {
        "id": "monsters-skeletons",
        "folder": "monsters_skeletons",
        "title": "Monsters, Cryptids & Skeletons",
        "description": (
            "Classic horror monsters, cryptids (Bigfoot, Mothman, Yeti), undead "
            "ravers, and the floating synth skull."
        ),
        "categories": [
            "Classic Monsters & Cryptids",
            "Skeletons & Undead Ravers",
        ],
    },
    {
        "id": "dance-duos-trios",
        "folder": "dance_duos_trios",
        "title": "Face-to-Face Duos & Trios",
        "description": (
            "63 synchronized 2-dancer duos and 3 choreographed dance trios where "
            "each performer dances independently."
        ),
        "categories": [
            "Face-to-Face Dance Duos (Double)",
            "Choreographed Dance Trios (Trio)",
        ],
    },
    {
        "id": "toon-people-1",
        "folder": "toon_people_1",
        "title": "Toon People Vol. 1",
        "description": (
            "Part 1 of articulated cartoon dancers, musicians, jobs, sports, and "
            "everyday characters."
        ),
        "categories": [TOON_PEOPLE],
        "part": (0, 2),
    },
    {
        "id": "toon-people-2",
        "folder": "toon_people_2",
        "title": "Toon People Vol. 2",
        "description": (
            "Part 2 of articulated cartoon dancers, musicians, jobs, sports, and "
            "everyday characters."
        ),
        "categories": [TOON_PEOPLE],
        "part": (1, 2),
    },
    {
        "id": "toon-animals",
        "folder": "toon_animals",
        "title": "Toon Animals",
        "description": "160 articulated cartoon animals ready to dance to the beat.",
        "categories": [
            TOON + "Toon Animals",
        ],
    },
    {
        "id": "toon-fantasy-heroes",
        "folder": "toon_fantasy_heroes",
        "title": "Toon Fantasy, Sci-Fi & Heroes",
        "description": (
            "104 articulated cartoon fantasy heroes, sci-fi explorers, and mythic "
            "characters."
        ),
        "categories": [
            TOON + "Toon Fantasy, Sci-Fi & Heroes",
        ],
    },
    {
        "id": "toon-monsters-robots",
        "folder": "toon_monsters_robots",
        "title": "Toon Monsters, Aliens & Robots",
        "description": (
            "117 articulated cartoon monsters, aliens, spooky figures, and robots."
        ),
        "categories": [
            TOON + "Toon Monsters, Aliens & Spooky",
            TOON + "Toon Robots",
        ],
    },
    {
        "id": "creatures-beasts-1",
        "folder": "creatures_beasts_1",
        "title": "Creatures: Beasts & Dragons Vol. 1",
        "description": (
            "Part 1 of sculpted four-legged mammals, dinosaurs, dragons, and mythic "
            "beasts."
        ),
        "categories": [BEASTS],
        "part": (0, 3),
    },
    {
        "id": "creatures-beasts-2",
        "folder": "creatures_beasts_2",
        "title": "Creatures: Beasts & Dragons Vol. 2",
        "description": (
            "Part 2 of sculpted four-legged mammals, dinosaurs, dragons, and mythic "
            "beasts."
        ),
        "categories": [BEASTS],
        "part": (1, 3),
    },
    {
        "id": "creatures-beasts-3",
        "folder": "creatures_beasts_3",
        "title": "Creatures: Beasts & Dragons Vol. 3",
        "description": (
            "Part 3 of sculpted four-legged mammals, dinosaurs, dragons, and mythic "
            "beasts."
        ),
        "categories": [BEASTS],
        "part": (2, 3),
    },
    {
        "id": "creatures-sealife",
        "folder": "creatures_sealife",
        "title": "Creatures: Sea Life & Cephalopods",
        "description": (
            "186 sculpted fish, sharks, whales, rays, turtles, octopuses, squid, and "
            "jellyfish."
        ),
        "categories": [
            CREATURE + "Fish, Whales, Rays & Turtles",
            CREATURE + "Octopuses, Squid & Jellyfish",
        ],
    },
    {
        "id": "creatures-birds",
        "folder": "creatures_birds",
        "title": "Creatures: Birds",
        "description": (
            "155 sculpted flying and tropical birds with live articulated wings."
        ),
        "categories": [
            CREATURE + "Birds",
        ],
    },
    {
        "id": "creatures-bugs-serpents",
        "folder": "creatures_bugs_serpents",
        "title": "Creatures: Bugs & Serpents",
        "description": (
            "263 sculpted insects, spiders, crabs, snails, snakes, eels, and sea "
            "serpents."
        ),
        "categories": [
            CREATURE + "Bugs, Spiders, Crabs & Snails",
            CREATURE + "Serpents, Eels & Wyrms",
        ],
    },
]

CATEGORY_HEADING_RE = re.compile(r"^##\s+(.+?)\s*$")
SUBCATEGORY_HEADING_RE = re.compile(r"^###\s+(.+?)\s*$")
MODEL_ROW_RE = re.compile(r"^\|\s*\d+\s*\|\s*`([^`]+\.glb)`\s*\|")
SAFE_GLB_RE = re.compile(r"^[A-Za-z0-9._-]+\.glb$")


def slugify_kebab(text: str) -> str:
    """Convert a category heading into a clean lowercase kebab-case slug."""
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "extra-models"


def sanitize_text(value: object, fallback: str = "") -> str:
    """Strip control characters and normalize whitespace while preserving UTF-8."""
    raw = str(value) if value is not None else ""
    cleaned = "".join(ch for ch in raw if ord(ch) >= 32 and ord(ch) != 127)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned or fallback


def validate_glb_filename(name: str) -> str:
    """Ensure a GLB filename is a plain, safe basename with no path traversal."""
    base = Path(name).name
    if base != name or "/" in name or "\\" in name or ".." in name:
        raise ValueError(f"Unsafe GLB filename: {name!r}")
    if not SAFE_GLB_RE.match(base):
        raise ValueError(f"Invalid GLB filename characters: {name!r}")
    return base


def parse_model_directory(directory_path: Path) -> list[tuple[str, list[str]]]:
    """Parse ## / ### sections and their .glb filenames from MODEL_DIRECTORY.md."""
    if not directory_path.is_file():
        raise FileNotFoundError(f"Model directory markdown not found: {directory_path}")
    text = directory_path.read_text(encoding="utf-8")
    categories: list[tuple[str, list[str]]] = []
    index_by_name: dict[str, int] = {}
    current_section: str | None = None
    current_category: str | None = None
    seen_files: set[str] = set()

    for line in text.splitlines():
        heading_match = CATEGORY_HEADING_RE.match(line)
        if heading_match:
            current_section = sanitize_text(heading_match.group(1))
            current_category = current_section
            continue
        sub_match = SUBCATEGORY_HEADING_RE.match(line)
        if sub_match and current_section:
            current_category = (
                current_section + CATEGORY_SEPARATOR + sanitize_text(sub_match.group(1))
            )
            continue
        row_match = MODEL_ROW_RE.match(line)
        if row_match and current_category:
            filename = validate_glb_filename(row_match.group(1).strip())
            if filename in seen_files:
                raise ValueError(
                    f"Duplicate GLB {filename!r} in directory markdown under {current_category!r}"
                )
            seen_files.add(filename)
            if current_category not in index_by_name:
                index_by_name[current_category] = len(categories)
                categories.append((current_category, []))
            categories[index_by_name[current_category]][1].append(filename)

    if not categories:
        raise ValueError(f"No model categories found in {directory_path}")
    return categories


def load_manifest_entries(manifest_path: Path) -> dict[str, dict]:
    """Load and sanitize model entries keyed by GLB basename from manifest.json."""
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Manifest JSON not found: {manifest_path}")
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    models = raw.get("models")
    if not isinstance(models, list) or not models:
        raise ValueError(f"Manifest has no models list: {manifest_path}")

    by_file: dict[str, dict] = {}
    for entry in models:
        if not isinstance(entry, dict):
            continue
        filename = validate_glb_filename(str(entry.get("file", "")).strip())
        if filename in by_file:
            raise ValueError(f"Duplicate manifest entry for {filename!r}")
        stem = Path(filename).stem
        raw_tags = entry.get("tags") or []
        tags: list[str] = []
        seen_tags: set[str] = set()
        if isinstance(raw_tags, list):
            for tag in raw_tags:
                clean_tag = sanitize_text(tag).lower()
                if clean_tag and clean_tag not in seen_tags:
                    seen_tags.add(clean_tag)
                    tags.append(clean_tag)
        model_id = sanitize_text(entry.get("id"), fallback=f"pack:{stem}")
        title = sanitize_text(entry.get("title"), fallback=stem.replace("_", " ").title())
        rig = sanitize_text(entry.get("rig"), fallback="humanoid")
        by_file[filename] = {
            "id": model_id,
            "title": title,
            "file": filename,
            "tags": tags,
            "rig": rig,
            "animated": bool(entry.get("animated", True)),
        }
    return by_file


def split_balanced(files: list[str], part: int, parts: int) -> list[str]:
    """Return run number `part` (0-based) of files cut into `parts` near-equal runs."""
    size, extra = divmod(len(files), parts)
    start = part * size + min(part, extra)
    return files[start : start + size + (1 if part < extra else 0)]


def resolve_pack_plan(
    categories: list[tuple[str, list[str]]],
    manifest_by_file: dict[str, dict],
) -> list[dict]:
    """Map parsed categories into the configured packs plus auto-packs for new categories."""
    files_by_category = {cat: sorted(files) for cat, files in categories}
    claimed_categories: set[str] = set()
    used_ids: set[str] = set()
    used_folders: set[str] = set()
    plan: list[dict] = []

    for spec in PACK_SPECS:
        pack_files: list[str] = []
        for cat_name in spec["categories"]:
            if cat_name in files_by_category:
                pack_files.extend(files_by_category[cat_name])
                claimed_categories.add(cat_name)
            else:
                print(
                    f"[warn] Configured category not found in directory: {cat_name}",
                    file=sys.stderr,
                )
        if "part" in spec:
            pack_files = split_balanced(pack_files, *spec["part"])
        if not pack_files:
            continue
        used_ids.add(spec["id"])
        used_folders.add(spec["folder"])
        plan.append(
            {
                "id": spec["id"],
                "folder": spec["folder"],
                "title": spec["title"],
                "description": spec["description"],
                "files": pack_files,
            }
        )

    for cat_name, files in categories:
        if cat_name in claimed_categories:
            continue
        leaf_name = cat_name.rsplit(CATEGORY_SEPARATOR, 1)[-1]
        base_id = slugify_kebab(leaf_name)[:MAX_AUTO_SLUG].rstrip("-")
        pack_id = base_id
        suffix = 2
        while pack_id in used_ids:
            pack_id = f"{base_id}-{suffix}"
            suffix += 1
        folder = pack_id.replace("-", "_")
        while folder in used_folders:
            folder = f"{folder}_{suffix}"
            suffix += 1
        used_ids.add(pack_id)
        used_folders.add(folder)
        print(
            f"[info] Auto-creating pack {pack_id!r} for new category {cat_name!r} "
            f"({len(files)} models)"
        )
        plan.append(
            {
                "id": pack_id,
                "folder": folder,
                "title": leaf_name,
                "description": f"Downloadable animated 3D models from {leaf_name}.",
                "files": sorted(files),
            }
        )

    planned_files = [f for pack in plan for f in pack["files"]]
    planned_set = set(planned_files)
    if len(planned_files) != len(planned_set):
        raise ValueError("Duplicate model assigned across multiple packs")

    manifest_set = set(manifest_by_file.keys())
    missing_from_manifest = sorted(planned_set - manifest_set)
    if missing_from_manifest:
        raise ValueError(
            f"Models in directory missing from manifest.json: {missing_from_manifest[:10]}"
        )
    missing_from_directory = sorted(manifest_set - planned_set)
    if missing_from_directory:
        raise ValueError(
            f"Models in manifest.json missing from MODEL_DIRECTORY.md: "
            f"{missing_from_directory[:10]}"
        )

    for pack in plan:
        if not PACK_ID_RE.fullmatch(pack["id"]):
            raise ValueError(f"Invalid pack id: {pack['id']!r}")
        if not PACK_FOLDER_RE.fullmatch(pack["folder"]):
            raise ValueError(f"Invalid pack folder: {pack['folder']!r}")
        # manifest.json is one more entry in the zip.
        if len(pack["files"]) + 1 > MAX_ZIP_ENTRIES:
            raise ValueError(f"Too many files for pack {pack['id']!r}")

    return plan


def locate_glb_file(
    filename: str,
    models_dir: Path,
    fallback_models_dir: Path | None,
) -> Path:
    """Resolve a .glb file from models_dir, optionally falling back to fallback_models_dir."""
    primary = models_dir / filename
    if primary.is_file():
        return primary
    if fallback_models_dir is not None:
        fallback = fallback_models_dir / filename
        if fallback.is_file():
            print(
                f"[warn] {filename} missing in {models_dir}; using fallback {fallback}",
                file=sys.stderr,
            )
            return fallback
    raise FileNotFoundError(f"GLB file not found: {filename} (searched {models_dir})")


def verify_glb_magic(path: Path) -> None:
    """Verify the file begins with the 4-byte glTF binary magic header."""
    with path.open("rb") as fh:
        magic = fh.read(4)
    if magic != b"glTF":
        raise ValueError(f"File is not a valid binary GLB (bad magic): {path}")


def sha256_file(path: Path) -> str:
    """Compute lowercase hexadecimal SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(CHUNK_SIZE)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def make_zip_info(arcname: str) -> zipfile.ZipInfo:
    """Create a deterministic ZipInfo entry with fixed timestamp and UNIX perms."""
    info = zipfile.ZipInfo(filename=arcname, date_time=FIXED_ZIP_DATE)
    info.compress_type = zipfile.ZIP_STORED
    info.create_system = 3
    info.external_attr = 0o644 << 16
    return info


def build_pack_zip(
    pack: dict,
    manifest_by_file: dict[str, dict],
    models_dir: Path,
    fallback_models_dir: Path | None,
    out_dir: Path,
    repo: str,
    tag: str,
) -> dict:
    """Create a deterministic ZIP_STORED pack archive, verify it, and return metadata."""
    pack_id = pack["id"]
    asset_name = f"{pack_id}.zip"
    zip_path = out_dir / asset_name
    tmp_path = out_dir / f".{asset_name}.tmp"

    pack_models = [manifest_by_file[fname] for fname in pack["files"]]
    pack_manifest = {
        "version": 1,
        "pack": pack_id,
        "models": pack_models,
    }
    manifest_bytes = (
        json.dumps(pack_manifest, indent=2, ensure_ascii=False) + "\n"
    ).encode("utf-8")

    unpacked_bytes = len(manifest_bytes)
    resolved_files: list[tuple[str, Path]] = []
    for fname in pack["files"]:
        src_path = locate_glb_file(fname, models_dir, fallback_models_dir)
        verify_glb_magic(src_path)
        unpacked_bytes += src_path.stat().st_size
        resolved_files.append((fname, src_path))

    if tmp_path.exists():
        tmp_path.unlink()

    try:
        with zipfile.ZipFile(tmp_path, mode="w", compression=zipfile.ZIP_STORED) as zf:
            zf.writestr(make_zip_info("manifest.json"), manifest_bytes)
            for fname, src_path in resolved_files:
                info = make_zip_info(fname)
                with zf.open(info, mode="w") as dst, src_path.open("rb") as src:
                    shutil.copyfileobj(src, dst, CHUNK_SIZE)
        os.replace(tmp_path, zip_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink()

    verify_pack_zip(zip_path, pack_id, pack["files"])

    digest = sha256_file(zip_path)
    zip_size = zip_path.stat().st_size
    if zip_size > MAX_ZIP_BYTES or unpacked_bytes > MAX_UNPACKED_BYTES:
        raise ValueError(
            f"Pack {pack_id!r} is over the size limit: {zip_size} bytes zipped, "
            f"{unpacked_bytes} bytes unpacked"
        )
    return {
        "id": pack_id,
        "folder": pack["folder"],
        "title": pack["title"],
        "description": pack["description"],
        "version": digest[:12],
        "count": len(pack_models),
        "bytes": zip_size,
        "unpackedBytes": unpacked_bytes,
        "sha256": digest,
        "asset": asset_name,
        "url": f"https://github.com/{repo}/releases/download/{tag}/{asset_name}",
        "preview": [m["title"] for m in pack_models[:5]],
    }


def verify_pack_zip(zip_path: Path, expected_pack_id: str, expected_files: list[str]) -> None:
    """Verify zip integrity, manifest validity, and exact GLB file membership."""
    with zipfile.ZipFile(zip_path, mode="r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise ValueError(f"Corrupt entry {bad!r} in {zip_path}")
        names = zf.namelist()
        if "manifest.json" not in names:
            raise ValueError(f"Missing manifest.json in {zip_path}")
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if manifest.get("pack") != expected_pack_id:
            raise ValueError(f"Pack id mismatch in {zip_path}")
        glb_names = [n for n in names if n != "manifest.json"]
        if sorted(glb_names) != sorted(expected_files):
            raise ValueError(f"GLB file list mismatch in {zip_path}")
        if len(manifest.get("models", [])) != len(expected_files):
            raise ValueError(f"Manifest model count mismatch in {zip_path}")


def format_release_notes(index: dict) -> str:
    """Build clean release notes markdown summarizing all downloadable packs."""
    packs = index["packs"]
    total_models = sum(p["count"] for p in packs)
    total_mb = sum(p["bytes"] for p in packs) / (1024 * 1024)
    lines = [
        "Optional downloadable 3D visualizer model packs for **Open Media Explorer**.",
        "",
        "These packs can be installed, updated, or removed directly from inside the app. "
        "This asset release is intentionally marked non-latest so it never replaces the "
        "latest Open Media Explorer application release.",
        "",
        f"- **Packs:** {len(packs)}",
        f"- **Total Models:** {total_models} animated `.glb` models",
        f"- **Total Download Size:** {total_mb:.1f} MB",
        f"- **Index File:** `packs.json`",
        "",
        "| Pack | ID | Models | Size | Version |",
        "| --- | --- | ---: | ---: | --- |",
    ]
    for pack in packs:
        size_mb = pack["bytes"] / (1024 * 1024)
        lines.append(
            f"| {pack['title']} | `{pack['id']}` | {pack['count']} | "
            f"{size_mb:.1f} MB | `{pack['version']}` |"
        )
    lines.append("")
    return "\n".join(lines)


def run_gh(args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    """Run a GitHub CLI command and return the CompletedProcess."""
    cmd = ["gh", *args]
    return subprocess.run(cmd, check=check, text=True, capture_output=True)


def upload_release(
    repo: str,
    tag: str,
    out_dir: Path,
    index: dict,
) -> None:
    """Create or update the non-latest GitHub asset release and upload zips + packs.json."""
    notes = format_release_notes(index)
    view = run_gh(["release", "view", tag, "--repo", repo], check=False)
    if view.returncode == 0:
        print(f"[gh] Updating existing release {tag} on {repo} (--latest=false)...")
        edit = run_gh(
            [
                "release",
                "edit",
                tag,
                "--repo",
                repo,
                "--title",
                RELEASE_TITLE,
                "--latest=false",
                "--notes",
                notes,
            ],
            check=False,
        )
        if edit.returncode != 0:
            raise RuntimeError(f"gh release edit failed:\n{edit.stderr or edit.stdout}")
    else:
        print(f"[gh] Creating release {tag} on {repo} (--latest=false)...")
        create = run_gh(
            [
                "release",
                "create",
                tag,
                "--repo",
                repo,
                "--target",
                "main",
                "--title",
                RELEASE_TITLE,
                "--latest=false",
                "--notes",
                notes,
            ],
            check=False,
        )
        if create.returncode != 0:
            raise RuntimeError(
                f"gh release create failed:\n{create.stderr or create.stdout}"
            )

    # Upload ZIP bundles first, then packs.json last so the index never points to missing assets.
    assets = [out_dir / p["asset"] for p in index["packs"]]
    assets.append(out_dir / "packs.json")
    for asset_path in assets:
        size_mb = asset_path.stat().st_size / (1024 * 1024)
        print(f"[gh] Uploading {asset_path.name} ({size_mb:.2f} MB)...")
        last_err = ""
        for attempt in range(1, 3):
            res = run_gh(
                [
                    "release",
                    "upload",
                    tag,
                    str(asset_path),
                    "--repo",
                    repo,
                    "--clobber",
                ],
                check=False,
            )
            if res.returncode == 0:
                last_err = ""
                break
            last_err = res.stderr or res.stdout
            print(
                f"[warn] Upload attempt {attempt} failed for {asset_path.name}: {last_err}",
                file=sys.stderr,
            )
        if last_err:
            raise RuntimeError(
                f"gh release upload failed for {asset_path.name}:\n{last_err}"
            )

    print(f"[gh] Release URL: https://github.com/{repo}/releases/tag/{tag}")
    print(
        f"[gh] Index URL:   https://github.com/{repo}/releases/download/{tag}/packs.json"
    )


def print_summary(index: dict) -> None:
    """Print a clean ASCII summary table of built packs."""
    packs = index["packs"]
    total_models = sum(p["count"] for p in packs)
    total_mb = sum(p["bytes"] for p in packs) / (1024 * 1024)
    print("")
    print(f"{'Pack ID':<24} {'Models':>6} {'Size MB':>9} {'SHA-256 (12)':<14} Title")
    print("-" * 92)
    for pack in packs:
        size_mb = pack["bytes"] / (1024 * 1024)
        print(
            f"{pack['id']:<24} {pack['count']:>6} {size_mb:>9.2f} "
            f"{pack['version']:<14} {pack['title']}"
        )
    print("-" * 92)
    print(f"{'TOTAL':<24} {total_models:>6} {total_mb:>9.2f}")
    print("")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description=(
            "Build downloadable 3D model pack zips + packs.json and optionally upload "
            "them to a dedicated GitHub asset release."
        )
    )
    parser.add_argument(
        "--directory",
        type=Path,
        default=DEFAULT_DIRECTORY,
        help=f"Path to MODEL_DIRECTORY.md (default: {DEFAULT_DIRECTORY})",
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help=f"Path to source manifest.json (default: {DEFAULT_MANIFEST})",
    )
    parser.add_argument(
        "--models-dir",
        type=Path,
        default=DEFAULT_MODELS_DIR,
        help=f"Primary directory containing .glb files (default: {DEFAULT_MODELS_DIR})",
    )
    parser.add_argument(
        "--fallback-models-dir",
        type=Path,
        default=DEFAULT_FALLBACK_MODELS_DIR,
        help=(
            "Optional fallback directory for .glb files if missing from --models-dir "
            f"(default: {DEFAULT_FALLBACK_MODELS_DIR})"
        ),
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Output directory for built .zip files and packs.json (default: system temp dir)",
    )
    parser.add_argument(
        "--repo",
        default=DEFAULT_REPO,
        help=f"Target GitHub repository owner/name (default: {DEFAULT_REPO})",
    )
    parser.add_argument(
        "--tag",
        default=DEFAULT_TAG,
        help=f"Target GitHub release tag (default: {DEFAULT_TAG})",
    )
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Create/update the GitHub release (--latest=false) and upload packs + packs.json",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Entry point."""
    args = parse_args(argv)
    out_dir = (
        args.out_dir.resolve()
        if args.out_dir is not None
        else (Path(tempfile.gettempdir()) / "model3d_packs_out").resolve()
    )
    out_dir.mkdir(parents=True, exist_ok=True)

    categories = parse_model_directory(args.directory)
    manifest_by_file = load_manifest_entries(args.manifest)
    plan = resolve_pack_plan(categories, manifest_by_file)

    fallback_dir = args.fallback_models_dir
    if fallback_dir is not None and not fallback_dir.is_dir():
        fallback_dir = None

    packs_meta: list[dict] = []
    for pack in plan:
        print(f"[build] Packing {pack['id']} ({len(pack['files'])} models)...")
        meta = build_pack_zip(
            pack=pack,
            manifest_by_file=manifest_by_file,
            models_dir=args.models_dir,
            fallback_models_dir=fallback_dir,
            out_dir=out_dir,
            repo=args.repo,
            tag=args.tag,
        )
        packs_meta.append(meta)

    index = {
        "version": 1,
        "tag": args.tag,
        "repo": args.repo,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "packs": packs_meta,
    }
    index_path = out_dir / "packs.json"
    index_path.write_text(
        json.dumps(index, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    if index_path.stat().st_size > MAX_INDEX_BYTES:
        raise ValueError(f"packs.json is over {MAX_INDEX_BYTES} bytes")

    print_summary(index)
    print(f"[ok] Wrote {len(packs_meta)} packs and {index_path}")

    if args.upload:
        upload_release(repo=args.repo, tag=args.tag, out_dir=out_dir, index=index)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
