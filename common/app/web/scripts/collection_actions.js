// Collection move, merge, and folder actions

  async function moveSelectedCreatedPostToCollection() {
    const post = library_state.posts.find((item) => item.folder_path === library_state.selectedPostPath);
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    if (!post || !collection || post.area !== "created") {
      setLibraryMessage("Select a created post and a collection.");
      return;
    }
    if (library_state.apiReady) {
      const data = await qApi("/api/collection/move-post", {
        post_path: post.folder_path,
        collection_path: collection.path,
      });
      applyLibrarySnapshot(data);
      return;
    }
    const targetName = await uniqueDirectoryName(collection.handle, post.folderName);
    const targetHandle = await copyDirectory(post.directoryHandle, collection.handle, targetName);
    const postJson = postJsonFromPost(post, {
      folder_path: `${collection.path}/${targetName}`,
      collection: collection.id,
    });
    await writeJsonFile(targetHandle, "post.json", postJson);
    await post.parentHandle.removeEntry(post.folderName, { recursive: true });
    library_state.selectedPostPath = postJson.folder_path;
    await scanLibrary();
  }

  async function moveSelectedDetailItemToCollection() {
    const post = selectedLibraryPost();
    const collection = library_state.collections.find((item) => item.path === library_state.selectedCollectionPath);
    const selectedItem = selectedDetailItem(post);
    if (!post || !collection || !selectedItem) {
      setLibraryMessage("Select a post, item, and collection.");
      return;
    }
    if (post.area !== "created") {
      setLibraryMessage("Only created posts can be moved for now.");
      return;
    }

    const candidates = collectionMergeCandidates(collection, post);
    let mergePost = null;
    if (candidates.length) {
      const merge = await collectionActionConfirm({
        title: "Merge post",
        message: "같은 원본 묶음에서 가져온 항목이 이 컬렉션에 있습니다.",
        confirmLabel: "Merge",
        cancelLabel: "New",
      });
      if (merge) mergePost = candidates[0];
    }

    if (library_state.apiReady) {
      const data = await qApi("/api/collection/move-item", {
        post_path: post.folder_path,
        item_key: mediaItemKey(selectedItem),
        collection_path: collection.path,
        merge_path: mergePost?.folder_path || "",
      });
      applyLibrarySnapshot(data);
      return;
    }

    const targetPostJson = await writeSplitTargetPost({
      sourcePost: post,
      selectedItem,
      collection,
      mergePost,
    });
    await removeItemFromSourcePost(post, selectedItem);
    library_state.selectedPostPath = targetPostJson.folder_path;
    library_state.selectedDetailItemId = mediaItemKey(selectedItem);
    await scanLibrary();
  }

  function selectedCollectionFolder() {
    return library_state.collections.find((item) => item.path === library_state.selectedCollectionPath) || null;
  }

  function selectedCollectionFolderPost() {
    if (!library_state.selectedCollectionPostPath) return null;
    return library_state.posts.find((post) => post.folder_path === library_state.selectedCollectionPostPath)
      || library_state.collections.flatMap((collection) => collection.posts || [])
        .find((post) => post.folder_path === library_state.selectedCollectionPostPath)
      || null;
  }

  function clearCollectionSelection() {
    library_state.selectedCollectionPath = "";
    library_state.selectedCollectionGroupPath = "";
    library_state.selectedCollectionPostPath = "";
    library_state.collectionActionLevel = "first";
  }

  function selectedCollectionActionTarget() {
    const post = selectedCollectionFolderPost();
    if (library_state.collectionActionLevel === "group") {
      const collection = selectedCollectionFolder();
      const group = collectionDirectPosts(collection).find((item) => item.folder_path === library_state.selectedCollectionGroupPath && item.folder_role === "collection_group");
      return { level: "group", path: group?.folder_path || "", name: group ? readableName(group.folderName) : "", collection };
    }
    if (library_state.collectionActionLevel === "second") {
      const collection = (post
        ? library_state.collections.find((item) => post.folder_path.startsWith(`${item.path}/`))
        : null)
        || selectedCollectionFolder();
      return {
        level: "second",
        path: post?.folder_path || "",
        name: post ? readableName(post.folderName) || post.title || "" : "",
        post,
        collection,
      };
    }
    const collection = selectedCollectionFolder();
    if (collection) {
      return {
        level: "first",
        path: collection.path,
        name: collection.name || readableName(collection.id),
        collection,
      };
    }
    return { level: "first", path: "", name: "", collection: null };
  }

  let moveToCollectionOverlay = null;
  let moveToCollectionDismiss = null;
  let moveToCollectionRequestPending = false;
  let mergeDestinationOverlay = null;
  let mergeDestinationResolve = null;

  function closeMoveToCollectionDialog() {
    const dismiss = moveToCollectionDismiss;
    moveToCollectionDismiss = null;
    moveToCollectionOverlay?.remove();
    moveToCollectionOverlay = null;
    dismiss?.(null);
  }

  function closeMergeDestinationDialog(result = null) {
    mergeDestinationOverlay?.remove();
    mergeDestinationOverlay = null;
    const resolve = mergeDestinationResolve;
    mergeDestinationResolve = null;
    resolve?.(result);
  }

  function collectionForPostPath(postPath) {
    return library_state.collections.find((collection) => (
      String(postPath || "").startsWith(`${collection.path}/`)
    )) || null;
  }

  function firstMoveCollectionPath() {
    return library_state.collections[0]?.path || "";
  }

  function moveDialogPost(postPath) {
    return library_state.posts.find((post) => post.folder_path === postPath)
      || library_state.collections.flatMap((collection) => collection.posts || [])
        .find((post) => post.folder_path === postPath)
      || null;
  }

  function removeMovedImagineSourceFromMain(source) {
    if (!source || (
      typeof isImagineRemoteMainPost === "function"
        ? !isImagineRemoteMainPost(source)
        : source.source !== "imagine"
    )) {
      return;
    }
    const sourceIdentity = typeof libraryPostStableIdentity === "function"
      ? libraryPostStableIdentity(source)
      : String(source.folder_path || "");
    library_state.imagineRemotePosts = (library_state.imagineRemotePosts || []).flatMap((candidate) => {
      const matches = typeof libraryPostMatchesIdentity === "function"
        ? libraryPostMatchesIdentity(candidate, sourceIdentity)
        : candidate?.folder_path === source.folder_path;
      if (!matches) return [candidate];
      return [];
    });
  }

  async function moveToCollectionTarget({
    sourcePost,
    sourcePosts = [],
    itemKey = "",
    targetCollectionPath = "",
    targetPostPath = "",
  }) {
    const sources = (itemKey ? [sourcePost] : (sourcePosts.length ? sourcePosts : [sourcePost]))
      .filter((post) => post?.folder_path)
      .filter((post, index, posts) => {
        const identity = typeof libraryPostStableIdentity === "function"
          ? libraryPostStableIdentity(post)
          : post.folder_path;
        return posts.findIndex((candidate) => (
          (typeof libraryPostStableIdentity === "function"
            ? libraryPostStableIdentity(candidate)
            : candidate.folder_path) === identity
        )) === index;
      });
    if (!sources.length) return;
    if (!library_state.apiReady) {
      setLibraryMessage("Move needs the local app launcher.");
      return;
    }
    if (!targetCollectionPath) {
      setLibraryMessage("Select a category.");
      return;
    }
    if (moveToCollectionRequestPending) return;
    moveToCollectionRequestPending = true;
    try {
      const endpoint = itemKey ? "/api/collection/move-item" : "/api/collection/move-post";
      let data = null;
      for (const source of sources) {
        const payload = {
          post_path: source.folder_path,
          collection_path: targetCollectionPath,
          target_parent_path: targetPostPath || "",
          move_source: !isLikedReferenceSaveContext(sources),
        };
        const remoteImagineSource = typeof isImagineRemoteMainPost === "function"
          ? isImagineRemoteMainPost(source)
          : source.source === "imagine" && (
            source.remote
            || source.area === "imagine_remote"
            || source.area === "imagine_upload_remote"
          );
        if (remoteImagineSource) {
          payload.source_post = source;
        }
        if (itemKey) payload.item_key = itemKey;
        data = await qApi(endpoint, payload);
        if (payload.move_source && remoteImagineSource && data.moved !== true) {
          throw new Error("The server did not confirm the move. Restart the app before moving cards.");
        }
        applyLibrarySnapshot(data);
        if (payload.move_source && remoteImagineSource && typeof removeImagineItemsFromPost === "function") {
          removeImagineItemsFromPost(source, source.items || []);
        }
      }
      if (typeof syncImagineRemotePostsIntoLibrary === "function") syncImagineRemotePostsIntoLibrary();
      if (typeof saveImagineSavedDisplayCache === "function") saveImagineSavedDisplayCache();
      if (typeof renderImagineSourceCards === "function") renderImagineSourceCards();
      closeMoveToCollectionDialog();
      for (const source of sources) {
        const selectionKey = typeof libraryPostStableIdentity === "function"
          ? libraryPostStableIdentity(source)
          : source.folder_path;
        library_state.selectedItems?.delete?.(selectionKey);
      }
      if (!library_state.selectedItems?.size) library_state.cardSelectionScreen = "";
      if (!isLikedReferenceSaveContext(sources) && screen_state.current_screen === "2nd_main") {
        const destinationCollection = library_state.collections.find((item) => item.path === targetCollectionPath);
        if (destinationCollection && typeof openCollectionAggregate === "function") {
          if (!targetPostPath) {
            openCollectionAggregate(
              destinationCollection,
              "category",
              destinationCollection.path,
              destinationCollection.name || readableName(destinationCollection.id),
            );
          } else {
            const destinationPost = (destinationCollection.posts || [])
              .find((post) => post.folder_path === targetPostPath);
            if (destinationPost?.folder_role === "collection_group") {
              openCollectionAggregate(
                destinationCollection,
                "group",
                destinationPost.folder_path,
                collectionPostPathTitle(destinationPost),
              );
            } else if (destinationPost) {
              library_state.collectionSecondMainAggregate = null;
              library_state.selectedCollectionPostPath = destinationPost.folder_path;
              library_state.collectionActionLevel = "second";
              replaceCurrentBrowserHistoryState();
              selectLibraryPost(destinationPost, { loadFull: false });
              renderSecondMain(destinationPost);
              openScreen("2nd_main", "b_collection_nav_btn");
            }
          }
        }
      }
      if (typeof syncCardSelectionControls === "function") syncCardSelectionControls();
      toast(isLikedReferenceSaveContext(sources) ? "Saved to Collection." : "Moved to Collection.");
    } finally {
      moveToCollectionRequestPending = false;
    }
  }

  function openMergeDestinationDialog({ postPaths = [] } = {}) {
    closeMoveToCollectionDialog();
    closeMergeDestinationDialog();
    const sourcePaths = Array.from(new Set(
      postPaths.map((path) => String(path || "").trim().replace(/^\/+|\/+$/g, "")).filter(Boolean),
    ));
    if (sourcePaths.length < 2) {
      showErrorPanel("Merge unavailable", "Select two or more cards to merge.");
      return Promise.resolve(null);
    }

    let targetPath = "";
    let activeCollectionPath = "";
    let activeGroupPath = "";
    const targetBlocked = (path) => sourcePaths.some((sourcePath) => (
      path === sourcePath || path.startsWith(`${sourcePath}/`)
    ));

    return new Promise((resolve) => {
      mergeDestinationResolve = resolve;
      const overlay = document.createElement("div");
      overlay.className = "move-gallery-overlay merge-destination-overlay";
      overlay.innerHTML = `
        <section class="move-gallery-modal merge-destination-modal" role="dialog" aria-modal="true" aria-label="Choose merge destination" tabindex="-1">
          <header>
            <div><span>Merge Items</span><h3>Choose a Destination</h3></div>
          </header>
          <div class="move-gallery-layout">
            <section class="move-gallery-primary-panel primary-folder-panel" aria-label="Main folders">
              <div class="folder-panel-heading"><strong>Folder</strong></div>
              <div class="move-gallery-primary-list primary-folder-list"></div>
            </section>
            <section class="move-gallery-group-panel primary-folder-panel" aria-label="Group folders">
              <div class="folder-panel-heading"><strong>Group</strong></div>
              <div class="move-gallery-group-list primary-folder-list"></div>
            </section>
            <section class="move-gallery-secondary-panel secondary-folder-panel" aria-label="Second folders">
              <div class="folder-panel-heading"><strong>Item</strong></div>
              <div class="move-gallery-secondary-list secondary-folder-grid"></div>
            </section>
          </div>
          <footer class="merge-destination-footer">
            <span class="merge-destination-selection"></span>
            <div class="gallery-action-buttons merge-destination-buttons">
              <button class="gallery-action-cancel" type="button">Cancel</button>
              <button class="gallery-action-confirm gallery-action-merge" type="button">Merge</button>
            </div>
          </footer>
        </section>
      `;
      document.body.append(overlay);
      mergeDestinationOverlay = overlay;

      const modal = overlay.querySelector(".merge-destination-modal");
      const primaryList = overlay.querySelector(".move-gallery-primary-list");
      const secondaryList = overlay.querySelector(".move-gallery-secondary-list");
      const groupList = overlay.querySelector(".move-gallery-group-list");
      const selectionLabel = overlay.querySelector(".merge-destination-selection");
      const confirmButton = overlay.querySelector(".gallery-action-confirm");

      const collections = () => (
        typeof sortedCollections === "function" ? sortedCollections() : [...library_state.collections]
      );
      const collectionGroups = (collection) => (typeof collectionDirectPosts === "function" ? collectionDirectPosts(collection) : [])
        .filter((post) => post.folder_role === "collection_group");
      const activeGroupPost = (collection) => collectionGroups(collection).find((post) => post.folder_path === activeGroupPath) || null;
      const directPosts = (collection) => {
        if (!collection) return [];
        const sourcePosts = activeGroupPath
          ? (typeof collectionChildPosts === "function" ? collectionChildPosts(collection, activeGroupPath) : [])
          : (typeof collectionDirectPosts === "function" ? collectionDirectPosts(collection) : (collection.posts || []))
            .filter((post) => post.folder_role !== "collection_group");
        const posts = sourcePosts.map((post, index) => ({
          ...post,
          order: Number.isFinite(Number(post.order)) ? Number(post.order) : index,
          grid_slot: Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index,
        }));
        return typeof normalizeCollectionSlotPosts === "function" ? normalizeCollectionSlotPosts(posts) : posts;
      };
      const targetLabel = () => {
        const collection = library_state.collections.find((item) => item.path === activeCollectionPath);
        if (!collection) return "Choose a folder";
        const collectionName = collection.name || readableName(collection.id);
        const group = activeGroupPost(collection);
        const parentLabel = group
          ? `${collectionName} / ${readableName(group.folderName) || group.title || "Group"}`
          : collectionName;
        if (targetPath === collection.path || targetPath === group?.folder_path) return parentLabel;
        const post = directPosts(collection).find((item) => item.folder_path === targetPath);
        const itemName = readableName(post?.folderName) || post?.title || "Item";
        return `${parentLabel} / ${itemName}`;
      };
      const syncTarget = () => {
        const blocked = !targetPath || targetBlocked(targetPath);
        if (confirmButton) confirmButton.disabled = blocked;
        if (selectionLabel) {
          selectionLabel.textContent = !targetPath
            ? "Choose a folder."
            : (blocked
              ? "This folder is included in the merge."
              : `Destination: ${targetLabel()}`);
          selectionLabel.classList.toggle("blocked", blocked);
        }
      };
      const selectTarget = (nextTargetPath, collectionPath = "", source = "") => {
        targetPath = nextTargetPath;
        activeCollectionPath = collectionPath;
        if (source !== "primary") renderPrimary();
        else primaryList.querySelectorAll(".primary-folder-card").forEach((card) => {
          const active = card.dataset.destinationPath === collectionPath;
          card.classList.toggle("active", active);
          card.setAttribute("aria-pressed", active ? "true" : "false");
        });
        if (source !== "group") renderGroups();
        else groupList.querySelectorAll(".primary-folder-card").forEach((card) => {
          const active = card.dataset.groupPath === activeGroupPath;
          card.classList.toggle("active", active);
          card.setAttribute("aria-pressed", active ? "true" : "false");
        });
        if (source !== "item") renderSecondary();
        else secondaryList.querySelectorAll(".secondary-folder-card").forEach((card) => {
          const active = card.dataset.destinationPath === targetPath;
          card.classList.toggle("active", active);
          card.setAttribute("aria-pressed", active ? "true" : "false");
        });
        syncTarget();
      };
      const mergeDestination = (path) => {
        if (path && !targetBlocked(path)) closeMergeDestinationDialog(path);
      };
      const folderCard = ({ path, label, active, disabled = false, primary = false }) => {
        const card = document.createElement("button");
        card.className = `${primary ? "primary" : "secondary"}-folder-card${active ? " active" : ""}`;
        card.type = "button";
        card.disabled = disabled;
        card.setAttribute("aria-pressed", active ? "true" : "false");
        card.innerHTML = `${collectionFolderCardIconHtml()}${primary ? '<span class="folder-card-copy"><strong></strong></span>' : "<strong></strong>"}`;
        card.querySelector("strong").textContent = label;
        return card;
      };
      const renderPrimary = () => {
        primaryList.replaceChildren();
        for (const collection of collections()) {
          const card = folderCard({
            path: collection.path,
            label: collection.name || readableName(collection.id),
            active: activeCollectionPath === collection.path,
            disabled: targetBlocked(collection.path),
            primary: true,
          });
          card.dataset.destinationPath = collection.path;
          card.addEventListener("click", () => {
            activeGroupPath = "";
            selectTarget(collection.path, collection.path, "primary");
          });
          card.addEventListener("dblclick", () => mergeDestination(collection.path));
          primaryList.append(card);
        }
      };
      const renderGroups = () => {
        groupList.replaceChildren();
        const collection = library_state.collections.find((item) => item.path === activeCollectionPath);
        if (!collection) {
          groupList.append(moveDialogEmptyNode("Select a folder."));
          return;
        }
        const groups = collectionGroups(collection);
        if (activeGroupPath && !groups.some((post) => post.folder_path === activeGroupPath)) activeGroupPath = "";
        for (const post of groups) {
          const path = post.folder_path;
          const card = folderCard({
            path,
            label: readableName(post.folderName) || post.title || "Group",
            active: path === activeGroupPath,
            disabled: targetBlocked(path),
            primary: true,
          });
          card.dataset.groupPath = path;
          card.addEventListener("click", () => {
            activeGroupPath = path;
            selectTarget(path, collection.path, "group");
          });
          card.addEventListener("dblclick", () => mergeDestination(path));
          groupList.append(card);
        }
      };
      const renderSecondary = () => {
        secondaryList.replaceChildren();
        const collection = library_state.collections.find((item) => item.path === activeCollectionPath);
        if (!collection) {
          secondaryList.append(moveDialogEmptyNode("Select a folder."));
          return;
        }
        if (library_state.libraryIndexEnabled && !collection.indexed_loaded) {
          secondaryList.append(moveDialogEmptyNode("Loading . . ."));
          if (!collection.indexed_loading && typeof loadIndexedCollectionPosts === "function") {
            loadIndexedCollectionPosts(collection.path).then(() => { renderGroups(); renderSecondary(); }).catch((error) => console.warn(error));
          }
          return;
        }
        const groupPost = activeGroupPost(collection);
        if (activeGroupPath && library_state.libraryIndexEnabled && groupPost && !groupPost._indexed_children_loaded
          && typeof loadIndexedCollectionPostContents === "function") {
          secondaryList.append(moveDialogEmptyNode("Loading . . ."));
          if (!groupPost._dialog_loading) {
            groupPost._dialog_loading = true;
            loadIndexedCollectionPostContents(activeGroupPath)
              .then(renderSecondary)
              .catch((error) => console.warn(error))
              .finally(() => { groupPost._dialog_loading = false; });
          }
          return;
        }
        const posts = directPosts(collection);
        if (!posts.length) {
          secondaryList.append(moveDialogEmptyNode("No items yet."));
          return;
        }
        for (const post of posts) {
          const blocked = targetBlocked(post.folder_path);
          const card = folderCard({
            path: post.folder_path,
            label: readableName(post.folderName) || post.title || "Item",
            active: targetPath === post.folder_path,
            disabled: blocked,
          });
          if (blocked) card.title = "A selected card cannot be its own destination.";
          card.dataset.destinationPath = post.folder_path;
          card.addEventListener("click", () => selectTarget(post.folder_path, collection.path, "item"));
          card.addEventListener("dblclick", () => mergeDestination(post.folder_path));
          secondaryList.append(card);
        }
      };
      secondaryList.addEventListener("scroll", () => {
        const collection = library_state.collections.find((item) => item.path === activeCollectionPath);
        if (
          !collection?.indexed_has_more
          || collection.indexed_loading
          || secondaryList.scrollHeight - secondaryList.scrollTop - secondaryList.clientHeight > 160
          || typeof loadIndexedCollectionPosts !== "function"
        ) {
          return;
        }
        loadIndexedCollectionPosts(collection.path, { append: true })
          .then(renderSecondary)
          .catch((error) => console.warn(error));
      }, { passive: true });
      const settle = (result) => closeMergeDestinationDialog(result);

      overlay.addEventListener("pointerdown", (event) => {
        if (event.target === overlay) settle(null);
      });
      overlay.querySelector(".gallery-action-cancel")?.addEventListener("click", () => settle(null));
      confirmButton?.addEventListener("click", () => {
        if (!targetPath || targetBlocked(targetPath)) return;
        settle(targetPath);
      });
      modal?.addEventListener("keydown", (event) => {
        if (event.key === "Escape") settle(null);
        if (event.key === "Enter" && event.target === modal && targetPath && !targetBlocked(targetPath)) {
          event.preventDefault();
          settle(targetPath);
        }
      });

      renderPrimary();
      renderGroups();
      renderSecondary();
      syncTarget();
      window.setTimeout(() => modal?.focus({ preventScroll: true }), 0);
    });
  }

  function openMoveToCollectionDialog({ postPath = "", postPaths = [], postObject = null, postObjects = [], itemKey = "", saveMode = false, onSave = null } = {}) {
    closeMoveToCollectionDialog();
    const requestedPaths = (postPaths.length ? postPaths : [postPath])
      .map((path) => String(path || "").trim())
      .filter(Boolean);
    const requestedPosts = postObjects.length ? postObjects : (postObject ? [postObject] : requestedPaths.map(moveDialogPost));
    const sourcePosts = requestedPosts
      .filter(Boolean)
      .filter((post, index, posts) => {
        const identity = typeof libraryPostStableIdentity === "function"
          ? libraryPostStableIdentity(post)
          : post.folder_path;
        return posts.findIndex((candidate) => (
          (typeof libraryPostStableIdentity === "function"
            ? libraryPostStableIdentity(candidate)
            : candidate.folder_path) === identity
        )) === index;
      });
    const sourcePost = sourcePosts[0] || null;
    const allowReference = !saveMode && sourcePosts.length > 0;
    let referenceSelected = false;
    if (!saveMode && !sourcePost) {
      setLibraryMessage("Select a post to move.");
      return;
    }
    let selectedPrimaryPath = library_state.selectedCollectionPath
      || collectionForPostPath(sourcePost?.folder_path)?.path
      || firstMoveCollectionPath();
    let selectedSecondPath = "";
    let collectionSelected = !selectedPrimaryPath;
    let selectedGroupPath = selectedPrimaryPath && selectedPrimaryPath === library_state.selectedCollectionPath
      ? library_state.selectedCollectionGroupPath || ""
      : "";
    let groupSelected = false;

    const overlay = document.createElement("div");
    overlay.className = "move-gallery-overlay";
    overlay.innerHTML = `
      <section class="move-gallery-modal" role="dialog" aria-modal="true" aria-label="Move to Collection" tabindex="-1">
        <header>
          <div><h3>Choose a Category / Group / Item</h3></div>
          <div class="move-gallery-actions">
            <button class="make-folder-button move-gallery-make" type="button"><span aria-hidden="true">+</span> Make</button>
            <button class="rename-folder-button move-gallery-rename" type="button"><span aria-hidden="true">=</span> Rename</button>
            <button class="delete-folder-button move-gallery-delete" type="button"><span aria-hidden="true">-</span> Delete</button>
          </div>
        </header>
        <div class="move-gallery-layout">
          <section class="move-gallery-primary-panel primary-folder-panel" aria-label="First folders">
            <div class="folder-panel-heading">
              <button class="collection-heading-button move-gallery-collection" type="button" aria-pressed="false">Category</button>
            </div>
            <div class="move-gallery-primary-list primary-folder-list"></div>
          </section>
          <section class="move-gallery-group-panel primary-folder-panel" aria-label="Group folders">
            <div class="folder-panel-heading">
              <button class="collection-heading-button move-gallery-group" type="button" aria-pressed="false">Group</button>
            </div>
            <div class="move-gallery-group-list primary-folder-list"></div>
          </section>
          <section class="move-gallery-secondary-panel secondary-folder-panel" aria-label="Second folders">
            <div class="folder-panel-heading move-gallery-secondary-heading">
              <button class="collection-heading-button move-gallery-item" type="button" aria-pressed="false">Item</button>
              <div class="collection_sort_center move-gallery-sort-center" aria-label="Sort second-level folders">
                <button type="button" data-move-gallery-sort="ko">가나다</button>
                <button type="button" data-move-gallery-sort="abc">ABC</button>
              </div>
              <button class="collection_sort_save_btn move-gallery-sort-save" type="button">Save</button>
            </div>
            <div class="move-gallery-secondary-list secondary-folder-grid"></div>
          </section>
        </div>
      </section>
    `;
    document.body.append(overlay);
    moveToCollectionOverlay = overlay;
    let saveSettled = false;
    const finishSave = (result) => {
      if (!saveMode || saveSettled) return;
      saveSettled = true;
      onSave?.(result);
    };
    moveToCollectionDismiss = saveMode ? finishSave : null;
    const commitSave = (postPathValue) => {
      if (!postPathValue) return;
      moveToCollectionDismiss = null;
      closeMoveToCollectionDialog();
      finishSave({
        collectionPath: selectedPrimaryPath,
        postPath: postPathValue,
      });
    };

    const primaryList = overlay.querySelector(".move-gallery-primary-list");
    const secondaryList = overlay.querySelector(".move-gallery-secondary-list");
    const collectionButton = overlay.querySelector(".move-gallery-collection");
    const itemButton = overlay.querySelector(".move-gallery-item");
    const groupList = overlay.querySelector(".move-gallery-group-list");
    const groupButton = overlay.querySelector(".move-gallery-group");
    const makeButton = overlay.querySelector(".move-gallery-make");
    const renameButton = overlay.querySelector(".move-gallery-rename");
    const deleteButton = overlay.querySelector(".move-gallery-delete");
    const sortButtons = Array.from(overlay.querySelectorAll("[data-move-gallery-sort]"));
    const saveSortButton = overlay.querySelector(".move-gallery-sort-save");

    const selectedCollection = () => library_state.collections.find((collection) => collection.path === selectedPrimaryPath) || null;
    const selectedSecondPost = () => selectedCollection()?.posts?.find((post) => post.folder_path === selectedSecondPath) || null;
    const dialogCollections = () => typeof sortedCollections === "function" ? sortedCollections() : library_state.collections;
    const dialogSortModeFor = (path) => {
      const sort = library_state.library?.settings?.collection_sort;
      return sort && typeof sort === "object" ? sort[path] || "" : "";
    };
    const dialogActiveSortModeFor = (path) => (
      library_state.collectionDraftLayout?.collectionPath === path
        ? library_state.collectionDraftLayout.sortMode || ""
        : dialogSortModeFor(path)
    );
    const dialogGroups = (collection) => (typeof collectionDirectPosts === "function" ? collectionDirectPosts(collection) : [])
      .filter((post) => post.folder_role === "collection_group");
    const selectedGroupPost = () => dialogGroups(selectedCollection()).find((post) => post.folder_path === selectedGroupPath) || null;
    const dialogPosts = (collection) => {
      if (!collection) return [];
      const draft = library_state.collectionDraftLayout?.collectionPath === collection.path
        ? library_state.collectionDraftLayout.slots
        : null;
      const sourcePosts = selectedGroupPath
        ? (typeof collectionChildPosts === "function" ? collectionChildPosts(collection, selectedGroupPath) : [])
        : (typeof collectionDirectPosts === "function" ? collectionDirectPosts(collection) : (collection.posts || []))
          .filter((post) => post.folder_role !== "collection_group");
      const posts = sourcePosts.map((post, index) => ({
        ...post,
        order: Number.isFinite(Number(post.order)) ? Number(post.order) : index,
        grid_slot: draft && Object.hasOwn(draft, post.folder_path)
          ? Number(draft[post.folder_path])
          : (Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index),
      }));
      return typeof normalizeCollectionSlotPosts === "function" ? normalizeCollectionSlotPosts(posts) : posts;
    };
    const syncActions = () => {
      if (referenceSelected) {
        for (const button of [groupButton, itemButton, makeButton, renameButton, deleteButton, ...sortButtons, saveSortButton]) {
          if (button) button.disabled = true;
        }
        return;
      }
      const itemLevel = !collectionSelected && !groupSelected;
      collectionButton?.classList.toggle("active", collectionSelected);
      collectionButton?.setAttribute("aria-pressed", collectionSelected ? "true" : "false");
      groupButton?.classList.toggle("active", groupSelected);
      groupButton?.setAttribute("aria-pressed", groupSelected ? "true" : "false");
      itemButton?.classList.toggle("active", itemLevel);
      itemButton?.setAttribute("aria-pressed", itemLevel ? "true" : "false");
      if (groupButton) groupButton.disabled = !selectedPrimaryPath;
      if (itemButton) itemButton.disabled = !selectedPrimaryPath;
      if (makeButton) makeButton.disabled = !collectionSelected && !selectedPrimaryPath;
      const actionPath = collectionSelected ? selectedPrimaryPath : groupSelected ? selectedGroupPath : selectedSecondPath;
      if (renameButton) renameButton.disabled = !actionPath;
      if (deleteButton) deleteButton.disabled = !actionPath;
      sortButtons.forEach((button) => {
        button.disabled = !selectedPrimaryPath;
        button.classList.toggle("active", Boolean(selectedPrimaryPath) && button.dataset.moveGallerySort === dialogActiveSortModeFor(selectedPrimaryPath));
      });
      if (saveSortButton) saveSortButton.disabled = !selectedPrimaryPath;
    };
    const reorderPrimaryInDialog = async (draggedPath, targetPath) => {
      if (!draggedPath || !targetPath || draggedPath === targetPath) return;
      const collections = dialogCollections();
      const from = collections.findIndex((collection) => collection.path === draggedPath);
      const to = collections.findIndex((collection) => collection.path === targetPath);
      if (from < 0 || to < 0) return;
      const [dragged] = collections.splice(from, 1);
      collections.splice(to, 0, dragged);
      const data = await qApi("/api/collection/layout", {
        primary_order: collections.map((collection) => collection.path),
      });
      refreshAfterFolderAction(data);
    };
    const moveSecondaryInDialog = async (postPath, rawSlot) => {
      const collection = selectedCollection();
      if (!collection || !postPath) return;
      const slot = Math.max(0, Number(rawSlot) || 0);
      const posts = dialogPosts(collection);
      const dragged = posts.find((post) => post.folder_path === postPath);
      if (!dragged) return;
      const occupied = posts.find((post) => post.folder_path !== postPath && Number(post.grid_slot) === slot);
      const oldSlot = Math.max(0, Number(dragged.grid_slot) || 0);
      dragged.grid_slot = slot;
      if (occupied) occupied.grid_slot = oldSlot;
      const orderedPosts = posts.sort((a, b) => (
        Number(a.grid_slot) - Number(b.grid_slot)
        || Number(a.order) - Number(b.order)
        || String(a.created_at || "").localeCompare(String(b.created_at || ""))
      ));
      const entries = typeof collectionSlotEntries === "function"
        ? collectionSlotEntries(orderedPosts)
        : orderedPosts.map((post, index) => ({
          path: post.folder_path,
          order: index,
          grid_slot: Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index,
        }));
      const data = await qApi("/api/collection/layout", {
        collection_path: collection.path,
        selected_collection_post_path: selectedSecondPath,
        sort_mode: "",
        posts: entries,
      });
      library_state.collectionDraftLayout = null;
      refreshAfterFolderAction(data);
    };
    const sortSecondaryInDialog = (mode) => {
      const collection = selectedCollection();
      if (!collection) {
        showErrorPanel("Sort unavailable", "Select a category.");
        return;
      }
      const locale = mode === "ko" ? "ko-KR" : "en-US";
      const sorted = dialogPosts(collection)
        .slice()
        .sort((a, b) => String(readableName(a.folderName) || a.title || "").localeCompare(
          String(readableName(b.folderName) || b.title || ""),
          locale,
          { numeric: true },
        ));
      library_state.collectionDraftLayout = {
        collectionPath: collection.path,
        sortMode: mode,
        slots: Object.fromEntries(sorted.map((post, index) => [post.folder_path, index])),
      };
      renderSecondary();
    };
    const saveSecondarySortInDialog = async () => {
      const collection = selectedCollection();
      if (!collection) {
        showErrorPanel("Save failed", "Select a category.");
        return;
      }
      const posts = dialogPosts(collection);
      const entries = typeof collectionSlotEntries === "function"
        ? collectionSlotEntries(posts)
        : posts.map((post, index) => ({
          path: post.folder_path,
          order: index,
          grid_slot: Number.isFinite(Number(post.grid_slot)) ? Math.max(0, Math.floor(Number(post.grid_slot))) : index,
        }));
      const data = await qApi("/api/collection/layout", {
        collection_path: collection.path,
        selected_collection_post_path: selectedSecondPath,
        sort_mode: library_state.collectionDraftLayout?.collectionPath === collection.path
          ? library_state.collectionDraftLayout.sortMode || ""
          : dialogSortModeFor(collection.path),
        posts: entries,
      });
      library_state.collectionDraftLayout = null;
      refreshAfterFolderAction(data);
    };
    const saveToReference = async () => {
      if (moveToCollectionRequestPending) return;
      moveToCollectionRequestPending = true;
      try {
        await saveLikedCardsToReference(sourcePosts, {
          moveSource: !isLikedReferenceSaveContext(sourcePosts),
        });
        closeMoveToCollectionDialog();
      } catch (error) {
        showErrorPanel("Reference save failed", error?.message || "Reference save failed.");
      } finally {
        moveToCollectionRequestPending = false;
      }
    };
    const renderSecondary = () => {
      if (referenceSelected) {
        secondaryList.replaceChildren();
        const saveButton = document.createElement("button");
        saveButton.type = "button";
        saveButton.className = "secondary-folder-card";
        saveButton.innerHTML = `${collectionFolderCardIconHtml()}<strong>${isLikedReferenceSaveContext(sourcePosts) ? "Save" : "Move"} to Reference</strong>`;
        saveButton.addEventListener("click", saveToReference);
        secondaryList.append(saveButton);
        syncActions();
        return;
      }
      const collection = selectedCollection();
      const posts = dialogPosts(collection);
      if (!posts.some((post) => post.folder_path === selectedSecondPath)) selectedSecondPath = "";
      secondaryList.replaceChildren();
      if (!collection) {
        secondaryList.append(moveDialogEmptyNode("Select a category."));
        syncActions();
        return;
      }
      if (library_state.libraryIndexEnabled && !collection.indexed_loaded) {
        secondaryList.append(moveDialogEmptyNode("Loading . . ."));
        if (!collection.indexed_loading && typeof loadIndexedCollectionPosts === "function") {
          loadIndexedCollectionPosts(collection.path).then(renderSecondary).catch((error) => console.warn(error));
        }
        syncActions();
        return;
      }
      const groupPost = selectedGroupPost();
      if (selectedGroupPath && library_state.libraryIndexEnabled && groupPost && !groupPost._indexed_children_loaded
        && typeof loadIndexedCollectionPostContents === "function") {
        secondaryList.append(moveDialogEmptyNode("Loading . . ."));
        if (!groupPost._dialog_loading) {
          groupPost._dialog_loading = true;
          loadIndexedCollectionPostContents(selectedGroupPath)
            .then(renderSecondary)
            .catch((error) => console.warn(error))
            .finally(() => { groupPost._dialog_loading = false; });
        }
        syncActions();
        return;
      }
      if (!posts.length) {
        secondaryList.append(moveDialogEmptyNode("No items yet."));
        syncActions();
        return;
      }
      const maxSlot = Math.max(39, Math.max(...posts.map((post) => Number(post.grid_slot) || 0)) + 10);
      const postBySlot = new Map(posts.map((post) => [Number(post.grid_slot) || 0, post]));
      const slots = Array.from({ length: maxSlot + 1 }, (_, slot) => {
        const post = postBySlot.get(slot) || null;
        if (!post) {
          const emptySlot = document.createElement("button");
          emptySlot.className = "secondary-folder-slot";
          emptySlot.type = "button";
          emptySlot.tabIndex = -1;
          emptySlot.setAttribute("aria-label", "Empty folder position");
          emptySlot.dataset.gridSlot = String(slot);
          return emptySlot;
        }
        const card = document.createElement("button");
        card.className = `secondary-folder-card${post.folder_path === selectedSecondPath ? " active" : ""}`;
        card.type = "button";
        card.draggable = true;
        card.dataset.libraryPostPath = post.folder_path;
        card.dataset.gridSlot = String(slot);
        card.innerHTML = `${collectionFolderCardIconHtml()}<strong></strong>`;
        card.querySelector("strong").textContent = readableName(post.folderName) || post.title || "Folder";
        card.addEventListener("click", () => {
          selectedSecondPath = post.folder_path;
          collectionSelected = false;
          groupSelected = false;
          renderGroups();
          renderSecondary();
        });
        card.addEventListener("dblclick", () => {
          selectedSecondPath = post.folder_path;
          collectionSelected = false;
          groupSelected = false;
          if (saveMode) {
            commitSave(post.folder_path);
            return;
          }
          moveToCollectionTarget({
            sourcePost,
            sourcePosts,
            itemKey,
            targetCollectionPath: selectedPrimaryPath,
            targetPostPath: post.folder_path,
          }).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
        });
        card.addEventListener("dragstart", (event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-grok-q-move-collection-post", post.folder_path);
          library_state.draggingMoveCollectionPostPath = post.folder_path;
          card.classList.add("dragging");
        });
        card.addEventListener("dragend", () => {
          library_state.draggingMoveCollectionPostPath = "";
          card.classList.remove("dragging");
        });
        return card;
      });
      secondaryList.append(...slots);
      secondaryList.ondragover = (event) => {
        if (!library_state.draggingMoveCollectionPostPath && !dataTransferHasType(event, "application/x-grok-q-move-collection-post")) return;
        event.preventDefault();
        const slotNumber = collectionGridSlotFromPointer(secondaryList, event);
        markCollectionDropSlot(secondaryList, slotNumber);
        event.dataTransfer.dropEffect = "move";
      };
      secondaryList.ondragleave = (event) => {
        if (event.relatedTarget && secondaryList.contains(event.relatedTarget)) return;
        secondaryList.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));
      };
      secondaryList.ondrop = (event) => {
        if (!library_state.draggingMoveCollectionPostPath && !dataTransferHasType(event, "application/x-grok-q-move-collection-post")) return;
        event.preventDefault();
        const slotNumber = collectionGridSlotFromPointer(secondaryList, event);
        const draggedPath = event.dataTransfer.getData("application/x-grok-q-move-collection-post") || library_state.draggingMoveCollectionPostPath;
        library_state.draggingMoveCollectionPostPath = "";
        secondaryList.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));
        moveSecondaryInDialog(
          draggedPath,
          slotNumber,
        ).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
      };
      syncActions();
    };
    const renderGroups = () => {
      groupList.replaceChildren();
      const collection = referenceSelected ? null : selectedCollection();
      if (!collection) {
        groupList.append(moveDialogEmptyNode("Select a category."));
        return;
      }
      const groups = dialogGroups(collection);
      if (selectedGroupPath && !groups.some((post) => post.folder_path === selectedGroupPath)) selectedGroupPath = "";
      for (const post of groups) {
        const path = post.folder_path;
        const card = document.createElement("button");
        card.className = `primary-folder-card${path === selectedGroupPath ? " active" : ""}`;
        card.type = "button";
        card.dataset.groupPath = path;
        card.innerHTML = `${collectionFolderCardIconHtml()}<span class="folder-card-copy"><strong></strong></span>`;
        card.querySelector("strong").textContent = readableName(post.folderName) || post.title || "Group";
        card.addEventListener("click", () => {
          selectedGroupPath = path;
          selectedSecondPath = "";
          collectionSelected = false;
          groupSelected = true;
          for (const button of groupList.querySelectorAll("[data-group-path]")) {
            button.classList.toggle("active", button === card);
          }
          renderSecondary();
        });
        card.addEventListener("dblclick", () => {
          selectedGroupPath = path;
          if (saveMode) return;
          moveToCollectionTarget({
            sourcePost,
            sourcePosts,
            itemKey,
            targetCollectionPath: selectedPrimaryPath,
            targetPostPath: path,
          }).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
        });
        groupList.append(card);
      }
    };
    const renderPrimary = () => {
      primaryList.replaceChildren();
      if (allowReference) {
        const card = document.createElement("button");
        card.className = `primary-folder-card${referenceSelected ? " active" : ""}`;
        card.type = "button";
        card.innerHTML = `${collectionFolderCardIconHtml()}<span class="folder-card-copy"><strong>Reference</strong></span>`;
        card.addEventListener("click", () => {
          referenceSelected = true;
          selectedSecondPath = "";
          selectedGroupPath = "";
          groupSelected = false;
          renderPrimary();
          renderSecondary();
        });
        card.addEventListener("dblclick", saveToReference);
        primaryList.append(card);
      }
      if (!library_state.collections.length) {
        if (!allowReference) primaryList.append(moveDialogEmptyNode("No category yet."));
        renderSecondary();
        return;
      }
      if (!library_state.collections.some((collection) => collection.path === selectedPrimaryPath)) {
        selectedPrimaryPath = firstMoveCollectionPath();
      }
      for (const collection of dialogCollections()) {
        const card = document.createElement("button");
        card.className = `primary-folder-card${!referenceSelected && collection.path === selectedPrimaryPath ? " active" : ""}`;
        card.type = "button";
        card.draggable = true;
        card.dataset.collectionPath = collection.path;
        card.innerHTML = `${collectionFolderCardIconHtml()}<span class="folder-card-copy"><strong></strong></span>`;
        card.querySelector("strong").textContent = collection.name || readableName(collection.id);
        card.addEventListener("click", () => {
          referenceSelected = false;
          selectedPrimaryPath = collection.path;
          selectedSecondPath = "";
          selectedGroupPath = "";
          collectionSelected = false;
          groupSelected = false;
          for (const button of primaryList.querySelectorAll(".primary-folder-card")) {
            button.classList.toggle("active", button === card);
          }
          renderGroups();
          renderSecondary();
        });
        card.addEventListener("dblclick", () => {
          if (saveMode) return;
          moveToCollectionTarget({
            sourcePost,
            sourcePosts,
            itemKey,
            targetCollectionPath: collection.path,
            targetPostPath: "",
          }).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
        });
        card.addEventListener("dragstart", (event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-grok-q-move-collection", collection.path);
          card.classList.add("dragging");
        });
        card.addEventListener("dragend", () => card.classList.remove("dragging"));
        card.addEventListener("dragover", (event) => {
          if (!dataTransferHasType(event, "application/x-grok-q-move-collection")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        });
        card.addEventListener("drop", (event) => {
          event.preventDefault();
          reorderPrimaryInDialog(
            event.dataTransfer.getData("application/x-grok-q-move-collection"),
            collection.path,
          ).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
        });
        primaryList.append(card);
      }
      renderGroups();
      syncActions();
    };
    const refreshAfterFolderAction = (data) => {
      applyLibrarySnapshot(data);
      selectedPrimaryPath = data?.selected_collection_path || selectedPrimaryPath || firstMoveCollectionPath();
      selectedSecondPath = data?.selected_collection_post_path || selectedSecondPath || "";
      if (groupSelected && data && Object.hasOwn(data, "selected_collection_group_path")) {
        selectedGroupPath = data.selected_collection_group_path || "";
      }
      collectionSelected = !groupSelected && !selectedSecondPath;
      renderPrimary();
      renderSecondary();
    };

    secondaryList.addEventListener("scroll", () => {
      const collection = selectedCollection();
      if (
        !collection?.indexed_has_more
        || collection.indexed_loading
        || secondaryList.scrollHeight - secondaryList.scrollTop - secondaryList.clientHeight > 160
        || typeof loadIndexedCollectionPosts !== "function"
      ) {
        return;
      }
      loadIndexedCollectionPosts(collection.path, { append: true })
        .then(renderSecondary)
        .catch((error) => console.warn(error));
    }, { passive: true });

    groupButton?.addEventListener("click", () => {
      if (!selectedPrimaryPath) return;
      referenceSelected = false;
      collectionSelected = false;
      groupSelected = true;
      selectedSecondPath = "";
      renderPrimary();
      renderSecondary();
    });
    collectionButton?.addEventListener("click", () => {
      referenceSelected = false;
      groupSelected = false;
      collectionSelected = true;
      selectedSecondPath = "";
      renderPrimary();
      renderSecondary();
    });
    itemButton?.addEventListener("click", () => {
      if (!selectedPrimaryPath) return;
      collectionSelected = false;
      groupSelected = false;
      renderGroups();
      renderSecondary();
    });
    sortButtons.forEach((button) => {
      button.addEventListener("click", () => {
        sortSecondaryInDialog(button.dataset.moveGallerySort || "abc");
      });
    });
    saveSortButton?.addEventListener("click", () => {
      saveSecondarySortInDialog().catch((error) => showErrorPanel("Save failed", error?.message || "Save failed."));
    });
    makeButton?.addEventListener("click", async () => {
      const folderName = await collectionActionInput({
        title: collectionSelected ? "New Category" : groupSelected ? "New Group" : "New Item",
        value: "",
        confirmLabel: "Make",
      });
      if (!folderName) return;
      // Same request the sidebar sends: groups are category children with folder_role collection_group,
      // items go into the selected group or directly into the category.
      qApi("/api/collection/create", {
        name: folderName,
        parent_path: collectionSelected ? "" : groupSelected ? selectedPrimaryPath : (selectedGroupPath || selectedPrimaryPath),
        folder_role: groupSelected ? "collection_group" : "",
      }).then(refreshAfterFolderAction).catch((error) => showErrorPanel("Make failed", error?.message || "Make failed."));
    });
    renameButton?.addEventListener("click", async () => {
      const targetPost = groupSelected ? selectedGroupPost() : selectedSecondPost();
      const targetPath = collectionSelected ? selectedPrimaryPath : groupSelected ? selectedGroupPath : selectedSecondPath;
      if (!targetPath) return;
      const currentName = collectionSelected
        ? selectedCollection()?.name || ""
        : readableName(targetPost?.folderName) || targetPost?.title || "";
      const name = await collectionActionInput({
        title: collectionSelected ? "Rename Category" : groupSelected ? "Rename Group" : "Rename Item",
        value: currentName,
        confirmLabel: "Rename",
      });
      if (!targetPath || !name) return;
      qApi("/api/collection/rename", { target_path: targetPath, name })
        .then(refreshAfterFolderAction)
        .catch((error) => showErrorPanel("Rename failed", error?.message || "Rename failed."));
    });
    deleteButton?.addEventListener("click", async () => {
      const targetPath = collectionSelected ? selectedPrimaryPath : groupSelected ? selectedGroupPath : selectedSecondPath;
      if (!targetPath) return;
      const targetPost = groupSelected ? selectedGroupPost() : selectedSecondPost();
      const targetName = collectionSelected
        ? selectedCollection()?.name || collectionNameFromPath(targetPath)
        : readableName(targetPost?.folderName) || targetPost?.title || collectionNameFromPath(targetPath);
      const ok = await collectionActionConfirm({
        title: collectionSelected ? "Delete Category" : groupSelected ? "Delete Group" : "Delete Item",
        message: targetName,
        confirmLabel: "Delete",
        messageBox: true,
      });
      if (!ok) return;
      qApi("/api/collection/delete", { target_path: targetPath })
        .then(refreshAfterFolderAction)
        .catch((error) => showErrorPanel("Delete failed", error?.message || "Delete failed."));
    });
    overlay.addEventListener("pointerdown", (event) => {
      if (event.target === overlay) closeMoveToCollectionDialog();
    });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMoveToCollectionDialog();
      if (event.key === "Enter" && referenceSelected) {
        if (event.target?.closest?.("button, input, textarea, select")) return;
        event.preventDefault();
        saveToReference();
        return;
      }
      if (event.key === "Enter" && selectedSecondPath) {
        if (saveMode) {
          commitSave(selectedSecondPath);
          return;
        }
        moveToCollectionTarget({
          sourcePost,
          sourcePosts,
          itemKey,
          targetCollectionPath: selectedPrimaryPath,
          targetPostPath: selectedSecondPath,
        }).catch((error) => showErrorPanel("Move failed", error?.message || "Move failed."));
      }
    });
    renderPrimary();
    renderSecondary();
    overlay.querySelector(".move-gallery-modal")?.focus?.();
  }

  function openMoveToCollectionDialogForDetail() {
    const post = selectedLibraryPost();
    const item = selectedDetailItem(post);
    if (!post || !item) {
      setLibraryMessage("Select a post and item.");
      return;
    }
    openMoveToCollectionDialog({
      postPath: post.folder_path,
      postObject: post,
    });
  }

  async function makeCollectionFolder() {
    const target = selectedCollectionActionTarget();
    if (target.level === "group" && !target.collection) { setLibraryMessage("Select a category."); return; }
    const label = collectionKindLabel(target.level);
    const name = await collectionActionInput({
      title: `New ${label}`,
      value: "",
      confirmLabel: "Make",
    });
    if (!name) return;
    if (library_state.apiReady) {
      if (!library_state.rootPath) {
        await chooseLibraryPath();
        if (!library_state.rootPath) return;
      }
      const data = await qApi("/api/collection/create", {
        name,
        parent_path: target.level === "group" ? target.collection.path : target.level === "second" ? (library_state.selectedCollectionGroupPath || target.collection?.path || library_state.selectedCollectionPath) : "",
        folder_role: target.level === "group" ? "collection_group" : "",
      });
      applyLibrarySnapshot(data);
      if (target.level === "group") {
        library_state.selectedCollectionGroupPath = data.selected_collection_group_path || "";
        library_state.collectionActionLevel = "group";
        if (library_state.libraryIndexEnabled) await loadIndexedCollectionPosts(library_state.selectedCollectionPath, { force: true });
        renderCollectionFolders();
      }
      return;
    }
    if (target.level === "group" || library_state.selectedCollectionGroupPath) { setLibraryMessage("Group folders need the local app launcher."); return; }
    if (!library_state.rootHandle) {
      await chooseLibraryPath();
      return;
    }
    const folderName = name.trim().replace(/[/:\\]/g, "-");
    if (target.level === "second" && target.collection?.handle) {
      const secondHandle = await target.collection.handle.getDirectoryHandle(folderName, { create: true });
      const folderPath = `${target.collection.path}/${folderName}`;
      await writeJsonFile(secondHandle, "post.json", {
        post_id: folderName,
        source: "local",
        mode: "",
        title: readableName(folderName),
        prompt: "",
        created_at: libraryNow(),
        updated_at: libraryNow(),
        folder_path: folderPath,
        collection: target.collection.id,
        representative: "",
        items: [],
      });
      library_state.selectedCollectionPostPath = folderPath;
    } else {
      const collectionRoot = await library_state.rootHandle.getDirectoryHandle("collection", { create: true });
      await collectionRoot.getDirectoryHandle(folderName, { create: true });
      library_state.selectedCollectionPath = `collection/${folderName}`;
      library_state.selectedCollectionPostPath = "";
    }
    await scanLibrary();
  }

  async function renameCollectionFolder() {
    const target = selectedCollectionActionTarget();
    if (!target.path) {
      setLibraryMessage(target.level === "group" ? "Select a group to rename." : "Select a category or item.");
      return;
    }
    const label = collectionKindLabel(target.level);
    const name = await collectionActionInput({
      title: `Rename ${label}`,
      value: collectionTargetName(target),
      confirmLabel: "Rename",
    });
    if (!name) return;
    if (library_state.apiReady) {
      const data = await qApi("/api/collection/rename", {
        target_path: target.path,
        name,
      });
      applyLibrarySnapshot(data);
      if (target.level === "group") {
        library_state.selectedCollectionGroupPath = data.selected_collection_post_path || "";
        library_state.selectedCollectionPostPath = "";
        library_state.collectionActionLevel = "group";
        if (library_state.libraryIndexEnabled) await loadIndexedCollectionPosts(library_state.selectedCollectionPath, { force: true });
        renderCollectionFolders();
      }
      return;
    }
    setLibraryMessage("Rename needs the local app launcher.");
  }

  async function deleteCollectionFolder() {
    const target = selectedCollectionActionTarget();
    if (!target.path) {
      setLibraryMessage(target.level === "group" ? "Select a group to delete." : "Select a category or item.");
      return;
    }
    const label = collectionKindLabel(target.level);
    const ok = await collectionActionConfirm({
      title: `Delete ${label}`,
      message: collectionTargetName(target),
      confirmLabel: "Delete",
      messageBox: true,
    });
    if (!ok) return;
    if (library_state.apiReady) {
      const data = await qApi("/api/collection/delete", { target_path: target.path });
      applyLibrarySnapshot(data);
      if (target.level === "group") {
        library_state.selectedCollectionGroupPath = "";
        library_state.collectionActionLevel = "first";
        if (library_state.libraryIndexEnabled) await loadIndexedCollectionPosts(library_state.selectedCollectionPath, { force: true });
        renderCollectionFolders();
      }
      return;
    }
    setLibraryMessage("Delete needs the local app launcher.");
  }
