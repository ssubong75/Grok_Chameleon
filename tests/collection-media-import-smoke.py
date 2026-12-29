"""Check that Finder imports create cards in containers and never nest inside cards."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import time

app = Path(sys.argv[1]).resolve()
sys.dont_write_bytecode = True
with tempfile.TemporaryDirectory(prefix="grok-media-import-") as temporary:
    sandbox = Path(temporary).resolve()
    runtime = sandbox / "runtime"
    runtime.mkdir()
    library = sandbox / "library"
    (runtime / "settings.json").write_text(json.dumps({"library_root": str(library)}))
    os.environ.update(
        GROK_CHAMELEON_RUNTIME_DIR=str(runtime),
        GROK_CHAMELEON_PORTABLE_ROOT=str(sandbox),
        GROK_CHAMELEON_LIBRARY_POINTER_PATH=str(sandbox / ".library_path.json"),
        GROK_CHAMELEON_PLATFORM_KEY="macos",
        GROK_CHAMELEON_NO_BROWSER="1",
    )
    spec = importlib.util.spec_from_file_location("media_import_smoke", app / "runtime/server.py")
    server = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(server)
    server.LEGACY_SETTINGS_PATH = sandbox / "no-legacy.json"
    server.set_library_root(str(library))

    def folder(path, **meta):
        target = library / path
        target.mkdir(parents=True, exist_ok=True)
        if meta:
            server.write_json(target / "post.json", {"folder_path": path, **meta})
        return target

    def drop(parent, name):
        file = parent / name
        file.write_bytes(b"synthetic")
        os.utime(file, (time.time() - 10,) * 2)
        return file

    def card(path, name="base.png"):
        target = folder(path)
        drop(target, name)
        server.write_json(target / "post.json", dict(
            folder_path=path, title="keep", source="build", representative=name,
            items=[dict(item_id=Path(name).stem, file=name, type=server.media_type_for_name(name))],
        ))
        return target

    def loaded(target):
        rel = target.relative_to(library).as_posix()
        post = server.get_library_post({"path": rel})["post"]
        files = {}
        for item in post["items"]:
            source = server.local_media_source_from_url(library, item["object_url"])
            assert source == (target / item["file"]).resolve(), item
            files[item["file"]] = item
        return files

    def subfolders(target):
        return sorted(entry.name for entry in target.iterdir() if entry.is_dir())

    category = folder("collection/cat")
    group = folder("collection/cat/group", folder_role="collection_group", items=[])
    item = folder("collection/cat/item", folder_role="", mode="", source="local", items=[])
    grouped_item = folder("collection/cat/group/item", folder_role="", mode="", source="local", items=[])
    container = folder("collection/cat/box", folder_role="container", items=[])
    folder_mode = folder("collection/cat/plain", mode="folder", items=[])
    user_folder = folder("collection/cat/user")
    empty_nested = folder("collection/cat/item/empty", source="build", items=[])
    item_with_media = card("collection/cat/holder", "cover.png")
    upload_day = folder("upload/2026-12-29")
    created = folder("created")

    containers = [category, group, item, grouped_item, container, folder_mode,
                  user_folder, empty_nested, item_with_media, upload_day, created]
    for parent in containers:
        drop(parent, "261229_150000.png")
    server.scan_library(library)
    for parent in containers:
        made = parent / "261229_150000"
        assert (made / "261229_150000.png").is_file(), parent
        assert (made / "post.json").is_file(), parent
        assert "261229_150000.png" in loaded(made), parent

    # Files added to an existing card stay in that card.
    cards = [item / "261229_150000", grouped_item / "261229_150000",
             category / "261229_150000", card("collection/cat/item/renamed")]
    for target in cards:
        drop(target, "261229_151000.mp4")
    server.scan_library(library)
    server.scan_library(library)
    for target in cards:
        assert not subfolders(target), target
        files = loaded(target)
        assert len(files) == 2 and "261229_151000.mp4" in files, files
        assert len({entry["item_id"] for entry in files.values()}) == 2
    assert server.read_json(cards[-1] / "post.json")["title"] == "keep"

    # A video edit saved into an existing card keeps the editor's metadata.
    edited = cards[0]
    drop(edited, "261229_152000.mp4")
    server.scan_library(library)
    server.register_detail_saved_video(dict(post_path=edited.relative_to(library).as_posix(),
                                            file_name="261229_152000.mp4", source_item_id="src", width=640, height=360))
    entries = [i for i in server.read_json(edited / "post.json")["items"] if i["file"] == "261229_152000.mp4"]
    assert len(entries) == 1 and entries[0]["relation"] == "audio_edit" and entries[0]["width"] == 640

    # A fresh video-edit stamp folder without post.json is registered in place.
    for parent, name, file_name in (
        (item, "261229_160000", "261229_160000.mp4"),
        (grouped_item, "261229_160000_1", "261229_160000.mp4"),
        (item, "261229_170000", "261229_170001.mp4"),
    ):
        stamped = folder(f"{parent.relative_to(library).as_posix()}/{name}")
        drop(stamped, file_name)
        server.scan_library(library)
        assert not subfolders(stamped), stamped
        meta = server.read_json(stamped / "post.json")
        assert meta["post_id"] == name and meta["collection"] == "cat"
        assert list(loaded(stamped)) == [file_name]
        rel = stamped.relative_to(library).as_posix()
        for _ in range(2):
            server.register_detail_saved_video(dict(post_path=rel, file_name=file_name,
                                                    source_item_id="src", width=1280, height=720))
        entries = server.read_json(stamped / "post.json")["items"]
        assert len(entries) == 1, entries
        assert entries[0]["relation"] == "audio_edit" and entries[0]["source_item_id"] == "src"
        assert entries[0]["height"] == 720
        assert list(loaded(stamped)) == [file_name]

    # A stamp-named folder holding an unrelated file is still a container.
    other = folder("collection/cat/item/261229_180000")
    drop(other, "holiday.png")
    server.scan_library(library)
    assert (other / "holiday/holiday.png").is_file()
    print("Collection media import passed")
