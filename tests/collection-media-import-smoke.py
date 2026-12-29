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

    # Fresh files are adopted immediately; partial downloads are left alone.
    fresh = folder("collection/cat/fresh")
    (fresh / "now.png").write_bytes(b"synthetic")
    partials = ["a.png.crdownload", "b.mp4.part", "c.png.PARTIAL", "d.tmp", "e.png.download"]
    for name in partials:
        (fresh / name).write_bytes(b"synthetic")
        assert server.is_partial_download_name(name) and server.media_file_is_busy(fresh / name)
    bundle = folder("collection/cat/fresh/clip.mp4.download")
    (bundle / "clip.mp4").write_bytes(b"synthetic")
    deep_bundle = folder("collection/cat/item/261229_150000/deep.mp4.download")
    (deep_bundle / "deep.mp4").write_bytes(b"synthetic")
    server.scan_library(library)
    assert (fresh / "now/now.png").is_file()
    for name in partials:
        assert (fresh / name).is_file(), name
    for target in (bundle, deep_bundle):
        assert not subfolders(target) and not (target / "post.json").exists(), target

    # A busy (still copying) file is skipped, then adopted once the marker clears.
    real_busy = server.media_file_is_busy
    busy_names = {"copying.png", "day.png", "nested.png"}
    server.media_file_is_busy = lambda path, stat=None: path.name in busy_names or real_busy(path, stat)
    busy_parents = [(fresh, "copying.png"), (upload_day, "day.png")]
    deep = folder("collection/cat/item/holder2/deeper", folder_role="container", items=[])
    busy_parents.append((deep, "nested.png"))
    for parent, name in busy_parents:
        (parent / name).write_bytes(b"synthetic")
    server.scan_library(library)
    for parent, name in busy_parents:
        assert (parent / name).is_file(), name
        assert not (parent / Path(name).stem).exists(), name
    busy_names.clear()
    server.scan_library(library)
    server.media_file_is_busy = real_busy
    for parent, name in busy_parents:
        assert (parent / Path(name).stem / name).is_file(), name

    # macOS marker decoding (FinderInfo reader mocked off macOS).
    class FakeStat:
        def __init__(self, birth):
            self.st_birthtime = birth
    real_info = server._macos_finder_info
    probe = fresh / "now/now.png"
    server._macos_finder_info = lambda path: b"brokMACS" + bytes(24)
    assert server._macos_finder_busy(probe, FakeStat(time.time()))
    server._macos_finder_info = lambda path: b""
    assert server._macos_finder_busy(probe, FakeStat(-753578704.0))
    assert server._macos_finder_busy(probe, FakeStat(443779200.0))
    assert not server._macos_finder_busy(probe, FakeStat(time.time()))
    def broken(path):
        raise OSError("no xattr")
    server._macos_finder_info = broken
    assert not server._macos_finder_busy(probe, FakeStat(time.time()))
    server._macos_finder_info = real_info

    # Windows exclusive-open check (kernel32 mocked).
    import ctypes
    invalid = ctypes.c_void_p(-1).value
    class FakeKernel:
        def __init__(self, handle):
            self.handle, self.closed, self.args = handle, [], None
        def CreateFileW(self, *args):
            self.args = args
            return self.handle
        def CloseHandle(self, handle):
            self.closed.append(handle)
    real_kernel, real_error = server._windows_kernel32, server._windows_last_error
    for handle, error, expected in ((invalid, 32, True), (invalid, 33, True), (invalid, 5, False), (1234, 0, False)):
        fake = FakeKernel(handle)
        server._windows_kernel32 = lambda fake=fake: fake
        server._windows_last_error = lambda error=error: error
        assert server._windows_file_busy(probe) is expected, (handle, error)
        assert fake.args[1:3] == (0x80000000, 0) and fake.args[4] == 3
        assert fake.closed == ([] if handle == invalid else [handle])
    server._windows_kernel32, server._windows_last_error = real_kernel, real_error

    # The download button organizes files saved inside the library right away.
    import base64
    data_url = "data:image/png;base64," + base64.b64encode(b"synthetic").decode()
    destination = folder("collection/cat/downloads")
    server.choose_download_folder = lambda current="": str(destination)
    real_scan, real_unlocked = server.scan_library, server.scan_library_unlocked
    def no_scan(*args, **kwargs):
        raise AssertionError("download must not run a full scan")
    server.scan_library = server.scan_library_unlocked = no_scan
    result = server.download_library_items({"items": [{"file": "261230_020000.png", "url": data_url}]})
    made = destination / "261230_020000"
    assert (made / "261230_020000.png").is_file() and (made / "post.json").is_file()
    assert result["items"][0]["path"] == str(made / "261230_020000.png"), result
    assert result["items"][0]["folder_path"] == "collection/cat/downloads/261230_020000"
    assert server.library_index.get_post(library, "collection/cat/downloads/261230_020000")
    assert not [entry for entry in destination.iterdir() if entry.name.endswith(".part")]

    written = []
    def fake_remote(url, target, api_key=""):
        written.append(target.name)
        assert not (destination / "remote.png").exists()
        target.write_bytes(b"synthetic")
        return {}
    real_remote = server.download_remote_file
    server.download_remote_file = fake_remote
    server.download_library_items({"items": [{"file": "remote.png", "url": "https://example.invalid/remote.png"}]})
    assert written[0].startswith(".") and written[0].endswith(".part"), written
    assert (destination / "remote/remote.png").is_file()
    def failing_remote(url, target, api_key=""):
        target.write_bytes(b"half")
        raise OSError("cut")
    server.download_remote_file = failing_remote
    try:
        server.download_library_items({"items": [{"file": "cut.png", "url": "https://example.invalid/cut.png"}]})
        raise AssertionError("expected failure")
    except RuntimeError:
        pass
    assert not [entry for entry in destination.iterdir() if entry.name.endswith(".part") or entry.name == "cut.png"]
    server.download_remote_file = real_remote

    server.choose_download_folder = lambda current="": str(upload_day)
    server.download_library_items({"items": [{"file": "up.png", "url": data_url}]})
    assert server.read_json(upload_day / "up/post.json")["mode"] == "upload"
    assert server.loose_media_area_for_folder(library, library / "created") == "created"
    assert server.loose_media_area_for_folder(library, library / "reference") == "reference"
    assert server.loose_media_area_for_folder(library, upload_day / "up") == ""
    assert server.loose_media_area_for_folder(library, library) == ""

    outside = sandbox / "outside"
    outside.mkdir()
    server.choose_download_folder = lambda current="": str(outside)
    result = server.download_library_items({"items": [{"file": "out.png", "url": data_url}]})
    assert result["items"][0] == {"id": data_url, "path": str(outside / "out.png"), "name": "out.png"}, result
    assert [entry.name for entry in outside.iterdir()] == ["out.png"]
    server.scan_library, server.scan_library_unlocked = real_scan, real_unlocked
    print("Collection media import passed")
