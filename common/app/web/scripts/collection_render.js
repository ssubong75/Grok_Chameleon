// Collection category, item grid, and second-level main rendering
  const COLLECTION_SECOND_MAIN_VIRTUAL_LIST_KEY = "collection-second-main";
  let collectionSecondMainStableScope = "";
  let collectionSecondMainStablePosts = [];
  let collectionFolderGridStableScope = "";
  let collectionFolderGridStablePosts = [];

  function selectedCollectionPost() {
    if (!library_state.selectedCollectionPostPath) return null;
    return library_state.posts.find((post) => post.folder_path === library_state.selectedCollectionPostPath)
      || library_state.collections.flatMap((collection) => collection.posts || [])
        .find((post) => post.folder_path === library_state.selectedCollectionPostPath)
      || null;
  }


  function collectionDirectPosts(collection) {
    if (!collection) return [];
    const baseDepth = String(collection.path || "").split("/").filter(Boolean).length;
    return (collection.posts || []).filter((post) => (
      String(post.folder_path || "").split("/").filter(Boolean).length === baseDepth + 1
    ));
  }


  function collectionChildPosts(collection, parentPath) {
    const parent = String(parentPath || "");
    if (!collection || !parent) return [];
    const parentDepth = parent.split("/").filter(Boolean).length;
    return (collection.posts || []).filter((post) => {
      const path = String(post.folder_path || "");
      return path.startsWith(`${parent}/`) && path.split("/").filter(Boolean).length === parentDepth + 1;
    });
  }


  function isCollectionFolderPost(post) {
    return Boolean(post && (
      post.folder_role === "container"
      || (String(post.mode || "").toLowerCase() === "folder" && !(post.items || []).length)
    ));
  }


  function openCollectionPostOrFolder(post) {
    if (post.mode === "collection_group_item") {
      library_state.collectionSecondMainAggregate = null;
      library_state.selectedCollectionGroupPath = post.folder_path;
      library_state.selectedCollectionPostPath = "";
      library_state.collectionActionLevel = "group";
      library_state.collectionDraftLayout = null;
      replaceCurrentBrowserHistoryState();
      renderCollectionFolders();
      return;
    }
    if (isCollectionFolderPost(post)) {
      const collection = library_state.collections.find((item) => String(post.folder_path || "").startsWith(`${item.path}/`));
      if (collection) {
        openCollectionAggregate(collection, "folder", post.folder_path, collectionPostPathTitle(post));
        return;
      }
      library_state.collectionSecondMainAggregate = null;
      library_state.selectedCollectionGroupPath = post.folder_path;
      library_state.selectedCollectionPostPath = "";
      library_state.collectionActionLevel = "group";
      replaceCurrentBrowserHistoryState();
      renderCollectionFolders();
      return;
    }
    library_state.collectionSecondMainAggregate = null;
    library_state.selectedCollectionPostPath = post.folder_path;
    library_state.collectionActionLevel = "second";
    replaceCurrentBrowserHistoryState();
    selectLibraryPost(post, { loadFull: false });
    renderSecondMain(post);
    openScreen("2nd_main", "b_collection_nav_btn");
  }


  function itemSecondMainPosts(post) {
    if (!post) return [];
    const collection = library_state.collections.find((item) => String(post.folder_path || "").startsWith(`${item.path}/`));
    const childPosts = collectionChildPosts(collection, post.folder_path)
      .filter((item) => Array.isArray(item.items) && item.items.length);
    const selfPosts = Array.isArray(post.items) && post.items.length ? [post] : [];
    return [...selfPosts, ...childPosts].sort(comparePostsByRecentActivity);
  }


  function collectionPostPathTitle(post) {
    const postPath = String(post?.folder_path || "");
    const collection = library_state.collections
      .filter((item) => postPath.startsWith(`${String(item.path || "").replace(/\/$/, "")}/`))
      .sort((left, right) => String(right.path || "").length - String(left.path || "").length)[0];
    if (!collection) return post?.title || readableName(post?.folderName) || "Item";
    const root = String(collection.path || "").replace(/\/$/, "");
    const relativePath = postPath.startsWith(`${root}/`) ? postPath.slice(root.length + 1) : "";
    const segments = relativePath.split("/").filter(Boolean).map((segment) => readableName(segment));
    return [collection.name || readableName(collection.id), ...segments].filter(Boolean).join(" / ");
  }


  // Double-clicking a category or group on the collection main screen shows the cards of every
  // item below it. The scope stays set until an item is opened by itself.
  function collectionSecondMainAggregate() {
    const aggregate = library_state.collectionSecondMainAggregate;
    if (!aggregate?.path) return null;
    const collection = library_state.collections.find((item) => item.path === aggregate.collectionPath);
    if (!collection) return null;
    return { ...aggregate, collection };
  }


  function collectionAggregateItems(aggregate) {
    if (!aggregate) return [];
    const { collection } = aggregate;
    if (aggregate.kind === "folder") {
      return collectionChildPosts(collection, aggregate.path).filter((post) => post.folder_role !== "collection_group");
    }
    if (aggregate.kind === "group") {
      return collectionChildPosts(collection, aggregate.path).filter((post) => post.folder_role !== "collection_group");
    }
    const direct = collectionDirectPosts(collection);
    const groups = direct.filter((post) => post.folder_role === "collection_group");
    return [
      ...direct.filter((post) => post.folder_role !== "collection_group"),
      ...groups.flatMap((group) => collectionChildPosts(collection, group.folder_path)
        .filter((post) => post.folder_role !== "collection_group")),
    ];
  }


  function collectionAggregateParents(aggregate) {
    if (!aggregate) return [];
    if (aggregate.kind === "folder") {
      const folder = (aggregate.collection.posts || []).find((post) => post.folder_path === aggregate.path);
      return folder ? [folder] : [];
    }
    if (aggregate.kind === "group") {
      const group = (aggregate.collection.posts || []).find((post) => post.folder_path === aggregate.path);
      return group ? [group] : [];
    }
    return collectionDirectPosts(aggregate.collection).filter((post) => post.folder_role === "collection_group");
  }


  function collectionAggregatePosts(aggregate) {
    if (!aggregate) return [];
    if (aggregate.kind === "folder") {
      // A folder item such as "조합" contains post folders. Render each direct
      // child post once; do not descend into those posts and turn their folder
      // names into another collection-grid level.
      return collectionAggregateItems(aggregate)
        .filter((post) => post.folder_role !== "container"
          && post.folder_role !== "collection_group"
          && Array.isArray(post.items)
          && post.items.length > 0)
        .sort(comparePostsByRecentActivity);
    }
    const seen = new Set();
    const posts = [];
    for (const item of collectionAggregateItems(aggregate)) {
      for (const post of itemSecondMainPosts(item)) {
        const path = String(post.folder_path || "");
        if (!path || seen.has(path)) continue;
        seen.add(path);
        posts.push(post);
      }
    }
    return posts.sort(comparePostsByRecentActivity);
  }


  function rerenderCollectionAggregate(path) {
    if (library_state.collectionSecondMainAggregate?.path !== path) return;
    if (screen_state.current_screen === "2nd_main") renderSecondMain();
  }


  // Starts the indexed loads the aggregate view needs and reports whether any are still running.
  function loadCollectionAggregateContents(aggregate) {
    if (!library_state.libraryIndexEnabled) return false;
    let loading = false;
    const path = aggregate.path;
    const { collection } = aggregate;
    if (!collection.indexed_loaded || collection.indexed_loading) {
      loading = true;
      if (!collection.indexed_loading && typeof loadIndexedCollectionPosts === "function") {
        loadIndexedCollectionPosts(collection.path).then(() => {
          if (collection.indexed_loaded) rerenderCollectionAggregate(path);
        })
          .catch((error) => console.warn(error));
      }
      return loading;
    }
    if (typeof loadIndexedCollectionPostContents !== "function") return false;
    for (const parent of [...collectionAggregateParents(aggregate), ...collectionAggregateItems(aggregate)]) {
      if (parent._indexed_children_loaded && !parent._indexed_children_loading) continue;
      loading = true;
      if (!parent._indexed_children_loading) {
        loadIndexedCollectionPostContents(parent.folder_path).then((loaded) => {
          if (loaded) rerenderCollectionAggregate(path);
        })
          .catch((error) => console.warn(error));
      }
    }
    return loading;
  }


  function openCollectionAggregate(collection, kind, path, titleText) {
    library_state.collectionSecondMainAggregate = {
      kind,
      path,
      collectionPath: collection.path,
      title: titleText,
    };
    library_state.selectedCollectionPostPath = "";
    replaceCurrentBrowserHistoryState();
    renderSecondMain();
    openScreen("2nd_main", "b_collection_nav_btn");
  }


  function secondMainPostsFor(post = selectedCollectionPost()) {
    const aggregate = collectionSecondMainAggregate();
    if (aggregate) return collectionAggregatePosts(aggregate);
    return itemSecondMainPosts(post);
  }


  function stableScopedCollectionPosts(existingPosts, incomingPosts, compare = comparePostsByRecentActivity) {
    const byPath = new Map();
    for (const post of existingPosts || []) {
      const path = String(post?.folder_path || "");
      if (path) byPath.set(path, post);
    }
    for (const post of incomingPosts || []) {
      const path = String(post?.folder_path || "");
      if (path) byPath.set(path, post);
    }
    const posts = Array.from(byPath.values());
    return typeof compare === "function" ? posts.sort(compare) : posts;
  }


  function replaceSecondMainWithMessage(list, message) {
    // The virtual list owns its mounted nodes and cache. Always retire it before putting a
    // non-virtual empty state in the same element, otherwise an unchanged render token can
    // leave the replacement message mounted after data has arrived.
    disableVirtualCardList(COLLECTION_SECOND_MAIN_VIRTUAL_LIST_KEY, list);
    list.replaceChildren(emptyLibraryNode(message));
  }


  function renderSecondMain(requestedPost = selectedCollectionPost()) {
    const title = document.querySelector(".second_main_header h2");
    const list = document.querySelector(".second_main_card_list");
    if (!list) return;

    const aggregate = collectionSecondMainAggregate();
    if (aggregate) {
      const aggregateScope = `aggregate|${aggregate.kind}|${aggregate.path}`;
      const aggregateSameScope = aggregateScope === collectionSecondMainStableScope;
      if (!aggregateSameScope) {
        collectionSecondMainStableScope = aggregateScope;
        collectionSecondMainStablePosts = [];
      }
      list.dataset.collectionSecondMainScope = aggregateScope;
      const aggregateLoading = loadCollectionAggregateContents(aggregate);
      const currentAggregatePosts = collectionAggregatePosts(aggregate);
      const aggregatePosts = aggregateLoading && aggregateSameScope
        ? stableScopedCollectionPosts(collectionSecondMainStablePosts, currentAggregatePosts)
        : currentAggregatePosts;
      collectionSecondMainStablePosts = aggregatePosts;
      list.setAttribute("aria-busy", String(aggregateLoading));
      if (title) title.textContent = aggregate.title || "Item";
      if (!aggregatePosts.length) {
        collectionSecondMainStablePosts = [];
        replaceSecondMainWithMessage(list, aggregateLoading ? "Loading . . ." : "No items.");
        return;
      }
      renderVirtualCardList(COLLECTION_SECOND_MAIN_VIRTUAL_LIST_KEY, list, aggregatePosts.map((item) => virtualCardRenderSpecForPost(item, "collection_media_card", {
        screenId: "2nd_main",
        activeButtonId: "b_collection_nav_btn",
      })), {
        loading: aggregateLoading,
      });
      return;
    }

    const selectedPath = String(library_state.selectedCollectionPostPath || "");
    const requestedPath = String(requestedPost?.folder_path || "");
    const post = selectedPath
      ? (selectedCollectionPost() || (requestedPath === selectedPath ? requestedPost : null))
      : null;
    const scope = String(post?.folder_path || "");
    const sameScope = scope === collectionSecondMainStableScope;
    if (!sameScope) {
      collectionSecondMainStableScope = scope;
      collectionSecondMainStablePosts = [];
    }
    list.dataset.collectionSecondMainScope = scope;

    const needsInitialLoad = Boolean(
      post
      && library_state.libraryIndexEnabled
      && !post._indexed_children_loaded
    );
    if (needsInitialLoad) {
      if (!post._indexed_children_loading && typeof loadIndexedCollectionPostContents === "function") {
        loadIndexedCollectionPostContents(post.folder_path).catch((error) => console.warn(error));
      }
    }

    const loading = Boolean(needsInitialLoad || post?._indexed_children_loading);
    const currentPosts = secondMainPostsFor(post);
    const posts = loading && sameScope
      ? stableScopedCollectionPosts(collectionSecondMainStablePosts, currentPosts)
      : currentPosts;
    collectionSecondMainStablePosts = posts;
    list.setAttribute("aria-busy", String(loading));
    if (title) title.textContent = post ? collectionPostPathTitle(post) : "Item";

    if (!posts.length && loading) {
      replaceSecondMainWithMessage(list, "Loading . . .");
      return;
    }
    if (!posts.length) {
      collectionSecondMainStablePosts = [];
      replaceSecondMainWithMessage(list, "No items.");
      return;
    }
    renderVirtualCardList(COLLECTION_SECOND_MAIN_VIRTUAL_LIST_KEY, list, posts.map((item) => virtualCardRenderSpecForPost(item, "collection_media_card", {
        screenId: "2nd_main",
        activeButtonId: "b_collection_nav_btn",
    })), {
      loading,
    });
  }


  function maybeLoadMoreCollectionSecondMain() {
    const list = document.querySelector(".second_main_card_list");
    const aggregate = collectionSecondMainAggregate();
    if (aggregate) {
      if (
        !list
        || virtualCardListRemaining(list) > virtualCardListPrefetchDistance(list, 2, 480)
        || typeof loadIndexedCollectionPostContents !== "function"
      ) {
        return;
      }
      const parent = [...collectionAggregateParents(aggregate), ...collectionAggregateItems(aggregate)]
        .find((item) => item._indexed_children_has_more && !item._indexed_children_loading);
      if (!parent) return;
      loadIndexedCollectionPostContents(parent.folder_path, { append: true })
        .then(() => rerenderCollectionAggregate(aggregate.path))
        .catch((error) => console.warn(error));
      return;
    }
    const post = selectedCollectionPost();
    if (
      !list
      || !post?._indexed_children_has_more
      || post._indexed_children_loading
      || virtualCardListRemaining(list) > virtualCardListPrefetchDistance(list, 2, 480)
      || typeof loadIndexedCollectionPostContents !== "function"
    ) {
      return;
    }
    loadIndexedCollectionPostContents(post.folder_path, { append: true })
      .catch((error) => console.warn(error));
  }


  function maybeLoadMoreCollectionFolders() {
    const grid = document.querySelector(".collection_2nd_card_grid");
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    const groupPath = library_state.selectedCollectionGroupPath;
    if (grid && collection && groupPath) {
      const group = collection.posts.find((item) => item.folder_path === groupPath);
      if (group?._indexed_children_has_more && !group._indexed_children_loading && grid.scrollHeight - grid.scrollTop - grid.clientHeight <= 180) {
        loadIndexedCollectionPostContents(groupPath, { append: true }).then(() => renderCollectionFolders()).catch((error) => console.warn(error));
      }
      return;
    }
    if (
      !grid
      || !collection?.indexed_has_more
      || collection.indexed_loading
      || grid.scrollHeight - grid.scrollTop - grid.clientHeight > 180
      || typeof loadIndexedCollectionPosts !== "function"
    ) {
      return;
    }
    loadIndexedCollectionPosts(collection.path, { append: true })
      .catch((error) => console.warn(error));
  }


  function collectionOrderIndex() {
    const order = library_state.library?.settings?.collection_order;
    return new Map((Array.isArray(order) ? order : []).map((path, index) => [String(path), index]));
  }


  function collectionSortMap() {
    const sort = library_state.library?.settings?.collection_sort;
    return sort && typeof sort === "object" ? sort : {};
  }


  function sortedCollections() {
    const order = collectionOrderIndex();
    return [...library_state.collections].sort((a, b) => (
      (order.get(a.path) ?? Number(a.order ?? 10000)) - (order.get(b.path) ?? Number(b.order ?? 10000))
      || String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true })
    ));
  }


  function collectionSortModeFor(path) {
    return library_state.collectionDraftLayout?.collectionPath === path
      ? library_state.collectionDraftLayout.sortMode || ""
      : collectionSortMap()[path] || "";
  }


  function dataTransferHasType(event, type) {
    const types = event?.dataTransfer?.types;
    if (!types) return false;
    if (typeof types.includes === "function") return types.includes(type);
    if (typeof types.contains === "function") return types.contains(type);
    return Array.from(types).includes(type);
  }


  function collectionGridRenderedMaxSlot(grid) {
    return Math.max(0, ...Array.from(grid.querySelectorAll("[data-grid-slot]"))
      .map((node) => Number(node.dataset.gridSlot))
      .filter(Number.isFinite));
  }


  function collectionGridSlotFromPointer(grid, event) {
    const direct = event.target?.closest?.("[data-grid-slot]");
    if (direct && grid.contains(direct)) return Math.max(0, Number(direct.dataset.gridSlot) || 0);
    const rect = grid.getBoundingClientRect();
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(" ").filter((value) => value && value !== "none").length || 1;
    const columnGap = parseFloat(style.columnGap || style.gap) || 0;
    const rowGap = parseFloat(style.rowGap || style.gap) || 0;
    const rowHeight = parseFloat(style.gridAutoRows) || 50;
    const columnWidth = Math.max(1, (grid.clientWidth - columnGap * Math.max(0, columns - 1)) / columns);
    const x = Math.max(0, event.clientX - rect.left + grid.scrollLeft);
    const y = Math.max(0, event.clientY - rect.top + grid.scrollTop);
    const column = Math.min(columns - 1, Math.floor(x / (columnWidth + columnGap)));
    const row = Math.max(0, Math.floor(y / (rowHeight + rowGap)));
    return Math.min(row * columns + column, collectionGridRenderedMaxSlot(grid));
  }


  function markCollectionDropSlot(grid, slotNumber) {
    grid.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));
    const target = Array.from(grid.querySelectorAll("[data-grid-slot]"))
      .find((node) => Number(node.dataset.gridSlot) === Number(slotNumber));
    target?.classList.add("drop-target");
  }


  function collectionPostsWithSlots(collection) {
    if (!collection) return [];
    const layoutPath = library_state.selectedCollectionGroupPath || collection.path;
    const draft = library_state.collectionDraftLayout?.collectionPath === layoutPath
      ? library_state.collectionDraftLayout.slots
      : null;
    const groupPath = library_state.selectedCollectionGroupPath;
    const sourcePosts = groupPath ? collectionChildPosts(collection, groupPath) : collectionDirectPosts(collection).filter((post) => post.folder_role !== "collection_group");
    const posts = sourcePosts.map((post, index) => ({
      ...post,
      order: Number.isFinite(Number(post.order)) ? Number(post.order) : index,
      grid_slot: draft && Object.hasOwn(draft, post.folder_path)
        ? Number(draft[post.folder_path])
        : (Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index),
    }));
    return normalizeCollectionSlotPosts(posts);
  }


  function normalizeCollectionSlotPosts(posts) {
    const sorted = (posts || []).slice().sort((a, b) => (
      Number(a.grid_slot) - Number(b.grid_slot)
      || Number(a.order) - Number(b.order)
      || String(a.created_at || "").localeCompare(String(b.created_at || ""))
      || String(a.folder_path || "").localeCompare(String(b.folder_path || ""))
    ));
    const occupied = new Set();
    let nextSlot = 0;
    const normalized = sorted.map((post, index) => {
      let slot = Number(post.grid_slot);
      if (!Number.isFinite(slot) || slot < 0) slot = -1;
      slot = Math.floor(slot);
      if (slot < 0 || occupied.has(slot)) {
        while (occupied.has(nextSlot)) nextSlot += 1;
        slot = nextSlot;
      }
      occupied.add(slot);
      nextSlot = Math.max(nextSlot, slot + 1);
      return {
        ...post,
        order: Number.isFinite(Number(post.order)) ? Number(post.order) : index,
        grid_slot: slot,
      };
    });
    return normalized.sort((a, b) => (
      Number(a.grid_slot) - Number(b.grid_slot)
      || Number(a.order) - Number(b.order)
      || String(a.created_at || "").localeCompare(String(b.created_at || ""))
      || String(a.folder_path || "").localeCompare(String(b.folder_path || ""))
    ));
  }


  function collectionSlotEntries(posts) {
    return (posts || []).map((post, index) => ({
      path: post.folder_path,
      order: index,
      grid_slot: Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index,
    })).filter((entry) => entry.path);
  }


  async function saveCollectionLayout(payload) {
    if (!library_state.apiReady) {
      setLibraryMessage("Collection layout needs the local app launcher.");
      return;
    }
    const data = await qApi("/api/collection/layout", payload);
    applyLibrarySnapshot(data);
  }


  let collectionCategoryMovePending = false;

  async function moveCollectionCardToCategory(postPath, categoryPath, groupPath = "") {
    if (collectionCategoryMovePending || !postPath || !categoryPath) return;
    const source = library_state.collections.find((category) => (
      (category.posts || []).some((post) => post.folder_path === postPath)
    ));
    const target = library_state.collections.find((category) => category.path === categoryPath);
    const destination = groupPath || categoryPath;
    if (!source || !target || destination === postPath || destination.startsWith(postPath + "/")
        || postPath.slice(0, postPath.lastIndexOf("/")) === destination) return;
    if (!library_state.apiReady) {
      setLibraryMessage("Move needs the local app launcher.");
      return;
    }
    collectionCategoryMovePending = true;
    try {
      const data = await qApi("/api/collection/move-post", {
        post_path: postPath, collection_path: categoryPath, target_parent_path: groupPath,
      });
      // Retire the old path, including stale indexed pages started before this move.
      applyLibrarySnapshot({ ...data, deleted_paths: [...(data.deleted_paths || []), postPath] });
      library_state.collectionDraftLayout = null;
      collectionFolderGridStablePosts = collectionFolderGridStablePosts.filter((post) => (
        post.folder_path !== postPath && !String(post.folder_path || "").startsWith(`${postPath}/`)
      ));
      for (const category of library_state.collections) {
        if (category.path === source.path || category.path === target.path) {
          category.indexed_loaded = false;
          category.indexed_loading = false;
        }
      }
      library_state.selectedItems?.delete(postPath);
      library_state.selectedCollectionPath = categoryPath;
      library_state.selectedCollectionGroupPath = groupPath;
      library_state.selectedCollectionPostPath = data.selected_path || "";
      library_state.collectionActionLevel = "second";
      if (library_state.libraryIndexEnabled) {
        await loadIndexedCollectionPosts(categoryPath, { force: true });
        if (groupPath) await loadIndexedCollectionPostContents(groupPath, { force: true });
      }
      library_state.collectionSort = collectionSortModeFor(categoryPath);
      replaceCurrentBrowserHistoryState();
      renderCollectionFolders();
      toast(groupPath ? "Moved to group." : "Moved to category.");
    } finally {
      collectionCategoryMovePending = false;
    }
  }

  const collectionGroupType = "application/x-grok-q-collection-group";
  const collectionItemType = "application/x-grok-q-collection-post";
  let collectionDrag = null;

  function collectionGroups(collection) {
    return collectionDirectPosts(collection)
      .filter(post => post.folder_role === "collection_group")
      .sort((a, b) => (Number(a.grid_slot) || 0) - (Number(b.grid_slot) || 0)
        || (Number(a.order) || 0) - (Number(b.order) || 0));
  }

  function beginCollectionDrag(event, card, path, group) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(group ? collectionGroupType : collectionItemType, path);
    collectionDrag = { path, group, card, parent: path.slice(0, path.lastIndexOf("/")) };
    if (!group) library_state.draggingCollectionPostPath = path;
    card.classList.add("dragging");
  }

  function cancelCategoryHover(drag) {
    clearTimeout(drag.timer);
    drag.hover = null;
  }

  function clearGroupPreview() {
    document.querySelector(".collection_group_preview")?.remove();
    document.querySelector(".collection_group_list.preview-hidden")?.classList.remove("preview-hidden");
    document.querySelector(".collection_1st_card.preview-category")?.classList.remove("preview-category");
  }

  function endCollectionDrag() {
    const drag = collectionDrag;
    if (!drag) return;
    cancelCategoryHover(drag);
    collectionDrag = null;
    library_state.draggingCollectionPostPath = "";
    drag.card.classList.remove("dragging");
    clearGroupPreview();
    document.querySelectorAll(".collection_1st_card").forEach(clearGroupHighlight);
    if (drag.refresh) renderCollectionFolders();
  }

  function previewGroupTargets(collection, card) {
    const drag = collectionDrag;
    if (!drag || drag.hover === card) return;
    cancelCategoryHover(drag);
    drag.hover = card;
    drag.timer = setTimeout(async () => {
      try {
        if (library_state.libraryIndexEnabled) {
          // Do not replace the source card while Chromium owns the drag.
          while (collectionDrag === drag && drag.hover === card && !collection.indexed_loading
              && (!collection.indexed_loaded || collection.indexed_has_more)) {
            const offset = collection.indexed_offset;
            await loadIndexedCollectionPosts(collection.path, { append: !!collection.indexed_loaded });
            if (offset === collection.indexed_offset) break;
          }
        }
        if (collectionDrag !== drag || drag.hover !== card) return;
        clearGroupPreview();
        if (collection.path === library_state.selectedCollectionPath) return;
        const original = document.querySelector(".collection_group_list");
        const preview = document.createElement("div");
        preview.className = "collection_group_list collection_group_preview";
        for (const group of collectionGroups(collection)) {
          const target = document.createElement("button");
          target.type = "button";
          target.className = "collection_1st_card";
          target.textContent = readableName(group.folderName) || group.title || "Group";
          bindCollectionGroupDrop(target, collection, group.folder_path);
          preview.append(target);
        }
        if (!preview.childElementCount) preview.textContent = "No groups";
        original.after(preview);
        original.classList.add("preview-hidden");
        card.classList.add("preview-category");
      } catch (error) {
        if (collectionDrag === drag) showErrorPanel("Load groups failed", error.message);
      }
    }, 500);
  }

  async function reorderCollectionGroup(collection, path, target, edge) {
    const groups = collectionGroups(collection);
    const from = groups.findIndex(post => post.folder_path === path);
    if (from < 0 || path === target) return;
    const [moved] = groups.splice(from, 1);
    const to = groups.findIndex(post => post.folder_path === target);
    if (to < 0) return;
    const slot = to + (edge === "after" ? 1 : 0);
    if (slot === from) return;
    groups.splice(slot, 0, moved);
    const posts = groups.map((post, index) => ({path: post.folder_path, order:index, grid_slot:index}));
    await saveCollectionLayout({collection_path:collection.path, posts});
    const live = library_state.collections.find(c => c.path === collection.path);
    const positions = new Map(posts.map(p => [p.path, p.order]));
    for (const post of collectionGroups(live)) {
      if (positions.has(post.folder_path)) post.order = post.grid_slot = positions.get(post.folder_path);
    }
    renderCollectionFolders();
  }

  function clearGroupHighlight(button) {
    button.classList.remove("drop-target", "insert-before", "insert-after");
  }

  function bindCollectionGroupDrop(button, collection, groupPath) {
    button.dataset.groupPath = groupPath;
    function action(event) {
      const drag = collectionDrag;
      if (!drag || drag.path === groupPath || drag.parent === groupPath
          || groupPath.startsWith(drag.path + "/")) return "";
      if (drag.group && drag.parent === collection.path) {
        const rect = button.getBoundingClientRect();
        const fraction = (event.clientY - rect.top) / rect.height;
        if (fraction < .27) return "before";
        if (fraction > .73) return "after";
      }
      return "move";
    }
    button.addEventListener("dragover", event => {
      const mode = action(event);
      clearGroupHighlight(button);
      if (!mode) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      button.classList.add(mode === "move" ? "drop-target" : "insert-" + mode);
    });
    button.addEventListener("dragleave", event => {
      if (!button.contains(event.relatedTarget)) clearGroupHighlight(button);
    });
    button.addEventListener("drop", event => {
      const mode = action(event);
      if (!mode) return;
      event.preventDefault();
      event.stopPropagation();
      const path = collectionDrag.path;
      endCollectionDrag();
      const work = mode === "move"
        ? moveCollectionCardToCategory(path, collection.path, groupPath)
        : reorderCollectionGroup(collection, path, groupPath, mode);
      work.catch(error => showErrorPanel("Move failed", error.message));
    });
  }

  async function reorderCollectionPrimary(draggedPath, targetPath) {
    if (!draggedPath || !targetPath || draggedPath === targetPath) return;
    const collections = sortedCollections();
    const from = collections.findIndex((collection) => collection.path === draggedPath);
    const to = collections.findIndex((collection) => collection.path === targetPath);
    if (from < 0 || to < 0) return;
    const [dragged] = collections.splice(from, 1);
    collections.splice(to, 0, dragged);
    await saveCollectionLayout({ primary_order: collections.map((collection) => collection.path) });
  }


  async function moveCollectionPostToSlot(postPath, rawSlot) {
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    if (!collection || !postPath) return;
    const slot = Math.max(0, Number(rawSlot) || 0);
    const posts = collectionPostsWithSlots(collection);
    const dragged = posts.find((post) => post.folder_path === postPath);
    if (!dragged) return;
    const occupied = posts.find((post) => post.folder_path !== postPath && Number(post.grid_slot) === slot);
    const oldSlot = Math.max(0, Number(dragged.grid_slot) || 0);
    dragged.grid_slot = slot;
    if (occupied) occupied.grid_slot = oldSlot;
    const entries = collectionSlotEntries(posts.sort((a, b) => (
      Number(a.grid_slot) - Number(b.grid_slot)
      || Number(a.order) - Number(b.order)
      || String(a.created_at || "").localeCompare(String(b.created_at || ""))
    )));
    library_state.collectionSort = "";
    library_state.collectionDraftLayout = null;
    await saveCollectionLayout({
      collection_path: collection.path,
      selected_collection_post_path: library_state.selectedCollectionPostPath,
      sort_mode: "",
      posts: entries,
    });
    renderCollectionFolders();
  }


  function sortCollectionFolders(mode) {
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    if (!collection) {
      setLibraryMessage("Select a category.");
      return;
    }
    const locale = mode === "ko" ? "ko-KR" : "en-US";
    const sorted = collectionPostsWithSlots(collection)
      .slice()
      .sort((a, b) => String(readableName(a.folderName) || a.title || "").localeCompare(
        String(readableName(b.folderName) || b.title || ""),
        locale,
        { numeric: true },
      ));
    library_state.collectionSort = mode;
    library_state.collectionDraftLayout = {
      collectionPath: library_state.selectedCollectionGroupPath || collection.path,
      sortMode: mode,
      slots: Object.fromEntries(sorted.map((post, index) => [post.folder_path, index])),
    };
    renderCollectionFolders();
  }


  async function saveCurrentCollectionSort() {
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    if (!collection) {
      setLibraryMessage("Select a category.");
      return;
    }
    const posts = collectionSlotEntries(collectionPostsWithSlots(collection));
    await saveCollectionLayout({
      collection_path: collection.path,
      selected_collection_post_path: library_state.selectedCollectionPostPath,
      sort_mode: library_state.collectionSort || collectionSortModeFor(collection.path),
      posts,
    });
    library_state.collectionDraftLayout = null;
    renderCollectionFolders();
  }


  function renderCollectionFolders() {
    if (collectionDrag) {
      collectionDrag.refresh = true;
      return;
    }
    const firstList = document.querySelector(".collection_1st_card_list");
    if (!firstList) return;
    if (!library_state.collections.some((collection) => collection.path === library_state.selectedCollectionPath)) {
      library_state.selectedCollectionPath = "";
      library_state.selectedCollectionGroupPath = "";
      library_state.selectedCollectionPostPath = "";
    }
    const referenceCard = document.createElement("button");
    referenceCard.className = "collection_1st_card";
    referenceCard.type = "button";
    referenceCard.innerHTML = '<span class="collection_folder_copy"><strong>Reference</strong></span>';
    referenceCard.addEventListener("click", () => {
      document.getElementById("reference_nav_btn")?.click();
    });
    firstList.replaceChildren(referenceCard, ...sortedCollections().map((collection) => {
      const card = document.createElement("button");
      card.className = `collection_1st_card${collection.path === library_state.selectedCollectionPath ? " active" : ""}`;
      card.type = "button";
      card.draggable = true;
      card.dataset.collectionPath = collection.path;
      card.innerHTML = `
        <span class="collection_folder_copy"><strong></strong></span>
      `;
      card.querySelector("strong").textContent = collection.name;
      card.addEventListener("click", (event) => {
        // The cards are rebuilt on every click, so a double-click is read from the click count.
        if (event.detail === 2) {
          library_state.selectedCollectionPath = collection.path;
          library_state.selectedCollectionGroupPath = "";
          library_state.selectedCollectionPostPath = "";
          library_state.collectionActionLevel = "first";
          library_state.collectionSort = collectionSortModeFor(collection.path);
          library_state.collectionDraftLayout = null;
          library_state.collectionView = "2nd_folders";
          renderCollectionFolders();
          openCollectionAggregate(collection, "category", collection.path, collection.name);
          return;
        }
        const nextPath = library_state.selectedCollectionPath === collection.path ? "" : collection.path;
        library_state.selectedCollectionPath = nextPath;
        library_state.selectedCollectionGroupPath = "";
        library_state.selectedCollectionPostPath = "";
        library_state.collectionActionLevel = "first";
        library_state.collectionSort = nextPath ? collectionSortModeFor(nextPath) : "";
        if (nextPath && collection.indexed_loaded && library_state.libraryIndexEnabled) {
          loadIndexedCollectionPosts(nextPath, { force: true }).catch((error) => console.warn(error));
        }
        library_state.collectionDraftLayout = null;
        library_state.collectionView = "2nd_folders";
        replaceCurrentBrowserHistoryState();
        renderCollectionFolders();
      });
      card.addEventListener("dragstart", (event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-grok-q-collection", collection.path);
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => card.classList.remove("dragging"));
      card.addEventListener("dragover", (event) => {
        const itemDrag = Boolean(collectionDrag);
        if (!itemDrag && !dataTransferHasType(event, "application/x-grok-q-collection")) return;
        if (itemDrag) {
          previewGroupTargets(collection, card);
          if (collectionDrag.parent === collection.path) return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (itemDrag) card.classList.add("drop-target");
      });
      card.addEventListener("dragleave", (event) => {
        if (!card.contains(event.relatedTarget)) {
          card.classList.remove("drop-target");
          if (collectionDrag?.hover === card) cancelCategoryHover(collectionDrag);
        }
      });
      card.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        card.classList.remove("drop-target");
        const itemPath = collectionDrag?.path;
        if (itemPath) {
          endCollectionDrag();
          moveCollectionCardToCategory(itemPath, collection.path)
            .catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
          return;
        }
        reorderCollectionPrimary(
          event.dataTransfer.getData("application/x-grok-q-collection"),
          collection.path,
        ).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
      });
      return card;
    }));
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    const groupList = document.querySelector(".collection_group_list");
    if (collection?.indexed_loaded && collection.indexed_has_more && !collection.indexed_loading && typeof loadIndexedCollectionPosts === "function") {
      loadIndexedCollectionPosts(collection.path, { append: true }).catch((error) => console.warn(error));
    }
    if (groupList) {
      groupList.replaceChildren();
      if (collection) {
        for (const item of collectionGroups(collection)) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = `collection_1st_card${library_state.selectedCollectionGroupPath === item.folder_path ? " active" : ""}`;
          const copy = document.createElement("span");
          copy.className = "collection_folder_copy";
          const title = document.createElement("strong");
          title.textContent = readableName(item.folderName) || item.title || "Group";
          copy.append(title);
          button.append(copy);
          button.addEventListener("click", (event) => {
            library_state.selectedCollectionGroupPath = item.folder_path;
            library_state.selectedCollectionPostPath = "";
            library_state.collectionActionLevel = "group";
            if (event.detail === 2) {
              renderCollectionFolders();
              openCollectionAggregate(collection, "group", item.folder_path, `${collection.name} / ${title.textContent}`);
              return;
            }
            if (library_state.libraryIndexEnabled && typeof loadIndexedCollectionPostContents === "function") {
              loadIndexedCollectionPostContents(item.folder_path, { force: true }).then(() => renderCollectionFolders()).catch((error) => console.warn(error));
            }
            renderCollectionFolders();
          });
          button.draggable = true;
          button.addEventListener("dragstart", event => beginCollectionDrag(event, button, item.folder_path, true));
          button.addEventListener("dragend", endCollectionDrag);
          bindCollectionGroupDrop(button, collection, item.folder_path);
          groupList.append(button);
        }
      }
    }
    renderCollectionPosts(collection);
  }


  function applyCollectionGridRenderData(node, key, hash) {
    if (typeof applyStableCardRenderData === "function") {
      return applyStableCardRenderData(node, key, hash);
    }
    node.dataset.cardRenderKey = key;
    node.dataset.cardRenderHash = hash;
    return node;
  }


  function collectionGridMessageEntry(scope, message, loading = false) {
    const key = `collection-folder-message|${scope}`;
    const hash = `${message}\u001f${loading ? "loading" : "ready"}`;
    return {
      cardRenderKey: key,
      cardRenderHash: hash,
      createCard() {
        return applyCollectionGridRenderData(emptyLibraryNode(message), key, hash);
      },
    };
  }


  function renderCollectionGridMessage(grid, scope, message, loading = false) {
    grid.setAttribute("aria-busy", String(loading));
    grid.classList.toggle("collection_grid_loading", loading);
    replaceCardListChildren(grid, [collectionGridMessageEntry(scope, message, loading)]);
    grid.ondragover = null;
    grid.ondragleave = null;
    grid.ondrop = null;
  }


  function renderCollectionPosts(collection) {
    const grid = document.querySelector(".collection_2nd_card_grid");
    const heading = document.querySelector(".collection_2nd_heading strong");
    if (!grid) return;
    if (heading) heading.textContent = "";
    document.querySelectorAll("[data-collection-sort]").forEach((button) => {
      button.classList.toggle("active", Boolean(collection) && button.dataset.collectionSort === collectionSortModeFor(collection.path));
    });
    document.querySelector(".collection_title_btn")?.classList.toggle("active", library_state.collectionActionLevel === "first");
    document.querySelector(".collection_group_title_btn")?.classList.toggle("active", library_state.collectionActionLevel === "group");
    document.querySelector(".collection_item_title_btn")?.classList.toggle("active", library_state.collectionActionLevel === "second");
    const scope = String(library_state.selectedCollectionGroupPath || collection?.path || "");
    if (collection && library_state.selectedCollectionGroupPath && library_state.libraryIndexEnabled) {
      const group = collection.posts.find((item) => item.folder_path === library_state.selectedCollectionGroupPath);
      if (group && !group._indexed_children_loaded && !group._indexed_children_loading && typeof loadIndexedCollectionPostContents === "function") {
        loadIndexedCollectionPostContents(group.folder_path).then((loaded) => {
          if (loaded) renderCollectionFolders();
        }).catch((error) => console.warn(error));
      }
    }
    const sameScope = scope === collectionFolderGridStableScope;
    if (!sameScope) {
      collectionFolderGridStableScope = scope;
      collectionFolderGridStablePosts = [];
      library_state.draggingCollectionPostPath = "";
    }
    grid.dataset.collectionFolderScope = scope;
    if (!collection) {
      collectionFolderGridStablePosts = [];
      renderCollectionGridMessage(grid, scope, "");
      return;
    }

    const needsInitialLoad = Boolean(library_state.libraryIndexEnabled && !collection.indexed_loaded);
    if (needsInitialLoad) {
      if (!collection.indexed_loading && typeof loadIndexedCollectionPosts === "function") {
        loadIndexedCollectionPosts(collection.path).catch((error) => console.warn(error));
      }
    }

    const loading = Boolean(needsInitialLoad || collection.indexed_loading);
    const currentPosts = collectionPostsWithSlots(collection);
    const posts = loading && sameScope
      ? normalizeCollectionSlotPosts(stableScopedCollectionPosts(
        collectionFolderGridStablePosts,
        currentPosts,
        null,
      ))
      : currentPosts;
    collectionFolderGridStablePosts = posts;
    grid.setAttribute("aria-busy", String(loading));
    grid.classList.toggle("collection_grid_loading", loading);

    if (!posts.length && loading) {
      renderCollectionGridMessage(grid, scope, "Loading . . .", true);
      return;
    }
    if (!posts.length) {
      collectionFolderGridStablePosts = [];
      library_state.selectedCollectionPostPath = "";
      renderCollectionGridMessage(grid, scope, "No items yet.");
      if (library_state.selectedCollectionGroupPath) bindCollectionGridDrop(grid, collection);
      return;
    }
    if (
      !loading
      && !collection.indexed_has_more
      && !posts.some((post) => post.folder_path === library_state.selectedCollectionPostPath)
    ) {
      library_state.selectedCollectionPostPath = "";
    }
    library_state.collectionView = "2nd_folders";
    const maxSlot = Math.max(39, Math.max(...posts.map((post) => Number(post.grid_slot) || 0)) + 10);
    const postBySlot = new Map(posts.map((post) => [Number(post.grid_slot) || 0, post]));
    const slots = Array.from({ length: maxSlot + 1 }, (_, slot) => {
      const post = postBySlot.get(slot);
      if (!post) {
        const key = `collection-folder-slot|${scope}|${slot}`;
        const hash = String(slot);
        return {
          cardRenderKey: key,
          cardRenderHash: hash,
          createCard() {
            const emptySlot = document.createElement("button");
            emptySlot.className = "collection_2nd_slot";
            emptySlot.type = "button";
            emptySlot.tabIndex = -1;
            emptySlot.dataset.gridSlot = String(slot);
            emptySlot.setAttribute("aria-label", "Empty folder position");
            return applyCollectionGridRenderData(emptySlot, key, hash);
          },
        };
      }
      const titleText = readableName(post.folderName) || post.title || "Folder";
      const active = post.folder_path === library_state.selectedCollectionPostPath;
      const selected = library_state.selectedItems.has(post.folder_path || "");
      const key = `collection-folder-card|${scope}|${post.folder_path}`;
      const hash = [slot, titleText, active ? "active" : "", selected ? "selected" : ""]
        .map((value) => String(value || ""))
        .join("\u001f");
      return {
        cardRenderKey: key,
        cardRenderHash: hash,
        createCard() {
          const card = document.createElement("article");
          card.className = `collection_2nd_card${active ? " active" : ""}`;
          if (selected) card.classList.add("selected");
          card.tabIndex = 0;
          card.setAttribute("role", "button");
          card.draggable = true;
          card.dataset.libraryPostPath = post.folder_path;
          card.dataset.gridSlot = String(slot);
          const title = document.createElement("strong");
          title.textContent = titleText;
          card.append(title);
          card.addEventListener("click", () => {
            library_state.selectedCollectionPostPath = library_state.selectedCollectionPostPath === post.folder_path ? "" : post.folder_path;
            library_state.collectionActionLevel = "second";
            replaceCurrentBrowserHistoryState();
            document.querySelector(".collection_title_btn")?.classList.remove("active");
            document.querySelector(".collection_item_title_btn")?.classList.add("active");
            for (const item of grid.querySelectorAll(".collection_2nd_card")) {
              item.classList.toggle("active", item.dataset.libraryPostPath === library_state.selectedCollectionPostPath);
            }
          });
          card.addEventListener("dblclick", () => {
            openCollectionPostOrFolder(post);
          });
          card.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            if (event.target.closest("button")) return;
            event.preventDefault();
            openCollectionPostOrFolder(post);
          });
          card.addEventListener("dragstart", event => beginCollectionDrag(event, card, post.folder_path, false));
          card.addEventListener("dragend", endCollectionDrag);
          return applyCollectionGridRenderData(card, key, hash);
        },
      };
    });
    replaceCardListChildren(grid, slots);
    bindCollectionGridDrop(grid, collection);
  }

  function bindCollectionGridDrop(grid, collection) {
    grid.ondragover = (event) => {
      if (collectionDrag?.group) {
        const target = library_state.selectedCollectionGroupPath;
        if (target && target !== collectionDrag.parent && target !== collectionDrag.path && !target.startsWith(collectionDrag.path + "/")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
        return;
      }
      if (!library_state.draggingCollectionPostPath && !dataTransferHasType(event, "application/x-grok-q-collection-post")) return;
      event.preventDefault();
      const slotNumber = collectionGridSlotFromPointer(grid, event);
      markCollectionDropSlot(grid, slotNumber);
      event.dataTransfer.dropEffect = "move";
    };
    grid.ondragleave = (event) => {
      if (event.relatedTarget && grid.contains(event.relatedTarget)) return;
      grid.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));
    };
    grid.ondrop = (event) => {
      if (collectionDrag?.group) {
        event.preventDefault();
        const path = collectionDrag.path;
        const target = library_state.selectedCollectionGroupPath;
        endCollectionDrag();
        if (target) moveCollectionCardToCategory(path, collection.path, target)
          .catch(error => showErrorPanel("Move failed", error.message));
        return;
      }
      if (!library_state.draggingCollectionPostPath && !dataTransferHasType(event, "application/x-grok-q-collection-post")) return;
      event.preventDefault();
      const slotNumber = collectionGridSlotFromPointer(grid, event);
      const draggedPath = event.dataTransfer.getData("application/x-grok-q-collection-post") || library_state.draggingCollectionPostPath;
      endCollectionDrag();
      grid.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));
      moveCollectionPostToSlot(
        draggedPath,
        slotNumber,
      ).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
    };
  }


  document.querySelector(".collection_2nd_card_grid")?.addEventListener(
    "scroll",
    maybeLoadMoreCollectionFolders,
    { passive: true },
  );
  bindVirtualCardListScroll(
    COLLECTION_SECOND_MAIN_VIRTUAL_LIST_KEY,
    document.querySelector(".second_main_card_list"),
    maybeLoadMoreCollectionSecondMain,
  );
