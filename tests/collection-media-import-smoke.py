"""Check Finder imports and merges in a temporary collection."""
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

    group = library / "collection/cat/group"
    group.mkdir(parents=True)
    server.write_json(group / "post.json", dict(folder_role="collection_group", items=[]))
    paths = ["collection/cat/group/first", "collection/cat/second"]
    for path in paths:
        card = library / path
        card.mkdir()
        server.write_json(card / "post.json", dict(folder_path=path, title="keep", source="build", items=[]))

    def drop(parent, name):
        file = parent / name
        file.write_bytes(b"synthetic")
        os.utime(file, (time.time() - 10,) * 2)
        return file

    first, second = [library / path for path in paths]
    for parent in (group, group.parent):
        drop(parent, "new.png")
    drop(first, "261229_153012.png")
    drop(second, "second.mp4")
    server.scan_library(library)
    for parent in (group, group.parent):
        assert (parent / "new/new.png").is_file()
        assert (parent / "new/post.json").is_file()
    assert (first / "261229_153012.png").is_file()
    drop(first, "261229_153012.mp4")
    drop(second, "second.png")
    server.scan_library(library)
    server.scan_library(library)
    meta = server.read_json(first / "post.json", {})
    assert meta["title"] == "keep"
    assert [i["file"] for i in meta["items"]] == ["261229_153012.png", "261229_153012.mp4"]
    assert len({i["item_id"] for i in meta["items"]}) == 2
    assert not any(entry.is_dir() for entry in first.iterdir())
    protected = first / "existing"
    protected.mkdir()
    try:
        server.merge_selected_posts(dict(post_paths=paths))
    except RuntimeError as error:
        assert "subfolders or links" in str(error)
    else:
        raise AssertionError("Nested folder protection failed")
    protected.rmdir()
    server.merge_selected_posts(dict(post_paths=paths))
    result, = (library / "created").glob("*/post.json")
    assert {i["file"] for i in server.read_json(result, {})["items"]} == {
        "261229_153012.png", "261229_153012.mp4", "second.png", "second.mp4"
    }
    print("Collection media import and merge passed")
