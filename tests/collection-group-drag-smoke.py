"""Verify category and group moves with the complete app runtime and an isolated library."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile

app = Path(sys.argv[1]).resolve()
sys.dont_write_bytecode = True
with tempfile.TemporaryDirectory(prefix="grok-group-drag-") as temporary:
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
    spec = importlib.util.spec_from_file_location("group_drag_smoke", app / "runtime/server.py")
    server = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(server)
    server.LEGACY_SETTINGS_PATH = sandbox / "no-legacy.json"
    server.set_library_root(str(library))
    def folder(path, role=""):
        target = library / path
        target.mkdir(parents=True)
        server.write_json(target / "post.json", dict(folder_role=role, folder_path=path, title=target.name, items=[], mode="", source="build"))
    for path in ("a/one", "a/two", "b/three"):
        folder("collection/" + path, "collection_group")
    folder("collection/a/one/child")
    folder("collection/a/one/extra")
    folder("collection/a/one/child/sub")
    sample = "child/sub/marker.bin"
    (library / "collection/a/one" / sample).write_bytes(b"synthetic")
    server.scan_library(library)
    server.save_collection_layout(dict(collection_path="collection/a", posts=[
        dict(path="collection/a/"+part, order=i, grid_slot=i)
        for i,part in enumerate(["two","one"])]))
    def get(path):
        return server.library_index.get_post(library, "collection/" + path)
    assert get("a/one")["grid_slot"] == 1 and get("a/two")["grid_slot"] == 0
    def move(source, category, parent=""):
        return server.move_post_to_collection(dict(post_path="collection/"+source,
            collection_path="collection/"+category, target_parent_path="collection/"+parent if parent else ""))
    try:
        move("a/one", "a", "a/one/child")
        raise AssertionError("cycle")
    except RuntimeError:
        pass
    move("a/one/extra","b","b/three")
    assert get("b/three/extra") and not get("a/one/extra")
    move("b/three/extra","b")
    assert get("b/extra")
    move("a/one","a","a/two")
    assert get("a/two/one")["mode"] == "collection_group_item"
    assert not get("a/one/child") and get("a/two/one/child")
    move("a/two","b")
    server.scan_library(library)
    assert get("b/two")["folder_role"] == "collection_group"
    assert get("b/two/one/child/sub")["collection"] == "b"
    assert (library / "collection/b/two/one" / sample).read_bytes() == b"synthetic"
    print("collection group smoke passed")
