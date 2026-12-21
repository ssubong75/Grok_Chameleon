// Composer attachments
  let composerAttachmentImagePreviewOverlay = null;
  let composerAttachmentImagePreviewResizeHandler = null;
  let composerAttachmentImagePreviewPreviousFocus = null;

  function closeComposerAttachmentImagePreview() {
    if (composerAttachmentImagePreviewResizeHandler) {
      window.removeEventListener("resize", composerAttachmentImagePreviewResizeHandler);
      composerAttachmentImagePreviewResizeHandler = null;
    }
    composerAttachmentImagePreviewOverlay?.remove();
    composerAttachmentImagePreviewOverlay = null;
    if (composerAttachmentImagePreviewPreviousFocus?.isConnected) {
      composerAttachmentImagePreviewPreviousFocus.focus({ preventScroll: true });
    }
    composerAttachmentImagePreviewPreviousFocus = null;
  }

  function composerAttachmentImagePreviewUrls(attachment) {
    return Array.from(new Set([
      attachment?.source_url,
      attachment?.raw_url,
      attachment?.data_url,
      attachment?.preview_url,
    ].map((value) => String(value || "").trim()).filter(Boolean)));
  }

  function openComposerAttachmentImagePreview(index) {
    const attachment = composerAttachments[Number(index)];
    if (!attachment || composerMediaKind(attachment) !== "image") return false;
    const urls = composerAttachmentImagePreviewUrls(attachment);
    if (!urls.length) return false;
    closeComposerAttachmentImagePreview();
    composerAttachmentImagePreviewPreviousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const overlay = document.createElement("div");
    overlay.className = "composer_attachment_image_preview_overlay";
    overlay.tabIndex = -1;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Image preview");

    const image = document.createElement("img");
    image.className = "composer_attachment_image_preview";
    image.alt = attachment.name || "Attached image";
    image.draggable = false;
    overlay.append(image);

    const syncImageSize = () => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      const targetHeight = Math.max(1, Math.round(window.innerHeight * 0.7));
      const targetWidth = targetHeight * (image.naturalWidth / image.naturalHeight);
      const maxWidth = Math.max(1, Math.round(window.innerWidth * 0.92));
      const scale = Math.min(1, maxWidth / targetWidth);
      image.style.width = `${Math.round(targetWidth * scale)}px`;
      image.style.height = `${Math.round(targetHeight * scale)}px`;
      image.classList.add("loaded");
    };

    let urlIndex = 0;
    image.addEventListener("load", syncImageSize);
    image.addEventListener("error", () => {
      urlIndex += 1;
      if (urlIndex < urls.length) {
        image.src = urls[urlIndex];
        return;
      }
      closeComposerAttachmentImagePreview();
      showErrorPanel("Preview unavailable", "The attached image could not be opened.");
    });
    image.src = urls[urlIndex];

    overlay.addEventListener("click", (event) => {
      event.stopPropagation();
      closeComposerAttachmentImagePreview();
    });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeComposerAttachmentImagePreview();
    });
    document.body.append(overlay);
    composerAttachmentImagePreviewOverlay = overlay;
    composerAttachmentImagePreviewResizeHandler = syncImageSize;
    window.addEventListener("resize", composerAttachmentImagePreviewResizeHandler);
    requestAnimationFrame(() => overlay.focus({ preventScroll: true }));
    return true;
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("File read failed."));
      reader.readAsDataURL(file);
    });
  }

  // Files larger than this are never converted to Base64 data URLs in the renderer:
  // a 400 MB video becomes a ~533 MB string, which exceeds the JS string limit and
  // fails. Large files are uploaded as raw binary and referenced by their saved
  // local /api/media URL instead.
  const COMPOSER_DATA_URL_MAX_BYTES = 20 * 1024 * 1024;

  function composerFileTooLargeForDataUrl(file) {
    return Number(file?.size || 0) > COMPOSER_DATA_URL_MAX_BYTES;
  }

  function composerAttachmentHasLocalSource(attachment) {
    return [attachment?.source_url, attachment?.upload_post_path, attachment?.detail_post_path]
      .some((value) => String(value || "").trim());
  }

  function composerAttachmentTooLargeForDataUrl(attachment) {
    if (Number(attachment?.size || 0) > COMPOSER_DATA_URL_MAX_BYTES) return true;
    return false;
  }

  async function composerAttachmentSourceIsLarge(attachment) {
    const sourceUrl = String(attachment?.source_url || "").trim();
    if (!sourceUrl) return false;
    try {
      const response = await fetch(sourceUrl, { method: "HEAD" });
      const length = Number(response.headers.get("Content-Length") || 0);
      return length > COMPOSER_DATA_URL_MAX_BYTES;
    } catch {
      return false;
    }
  }

  async function saveComposerUploadBinary(file, type, uploadOptions, provider, toCard, dimensions) {
    const params = new URLSearchParams();
    params.set("filename", file.name || "upload");
    params.set("mime_type", type || file.type || "");
    params.set("provider", provider || "");
    params.set("to_card", toCard ? "1" : "0");
    if (uploadOptions.accountId) params.set("account_id", uploadOptions.accountId);
    if (dimensions?.width) params.set("width", String(dimensions.width));
    if (dimensions?.height) params.set("height", String(dimensions.height));
    const response = await fetch("/api/uploads/save-binary?" + params.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) {
      const message = data?.error || "API failed: /api/uploads/save-binary";
      library_state.lastErrorText = message;
      throw new Error(message);
    }
    library_state.apiReady = true;
    return data;
  }

  function hasVideoAttachment(attachments) {
    return attachments.some((attachment) => {
      return isComposerVideoAttachment(attachment);
    });
  }

  function isComposerVideoAttachment(attachment) {
      const type = String(attachment.type || "").toLowerCase();
      const name = String(attachment.name || "").toLowerCase();
      return type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/.test(name);
  }

  function isComposerVideoEditMode() {
    return composerState.provider === "build" && composerState.mode === "video_edit";
  }

  function currentDetailPrefixForComposer() {
    return screen_state.current_screen === "i_detail" ? "i" : "b";
  }

  function detailMediaUrlForComposer(item, post = selectedLibraryPost()) {
    return detailMediaUrlForItem(currentDetailPrefixForComposer(), item, post);
  }

  function detailPreviewUrlForComposer(item, post = selectedLibraryPost()) {
    return detailPreviewUrlForItem(currentDetailPrefixForComposer(), item, post);
  }

  function detailVideoPreviewUrlForComposer(item, post = selectedLibraryPost()) {
    return detailVideoPreviewUrlForItem(currentDetailPrefixForComposer(), item, post);
  }

  function updateComposerFileAccept() {
    const input = document.getElementById("image_files");
    const build = composerState.provider === "build";
    const toCard = document.getElementById("composer_upload_to_card")?.checked !== false;
    if (input) input.accept = build && !toCard
      ? "image/*"
      : "image/*,video/mp4,video/webm,video/quicktime,video/*";
    const uploadTitle = document.querySelector("#composer_upload_box strong");
    if (uploadTitle) uploadTitle.textContent = build ? "Image or Video" : "Image";
    const toCardOption = document.getElementById("composer_upload_to_card_option");
    if (toCardOption) toCardOption.hidden = false;
  }

  function pruneComposerAttachmentsForMode() {
    if (!isComposerVideoEditMode()) return;
    let keptVideo = false;
    const removeIndexes = [];
    for (let index = 0; index < composerAttachments.length; index += 1) {
      const attachment = composerAttachments[index];
      if (isComposerVideoAttachment(attachment) && !keptVideo) {
        attachment.role = "source";
        keptVideo = true;
      } else if (isComposerVideoAttachment(attachment)) {
        removeIndexes.push(index);
      } else {
        attachment.role = attachment.detail_auto ? "source" : "reference";
      }
    }
    for (const index of removeIndexes.reverse()) {
      removeComposerAttachmentAt(index, { markDismissed: false });
    }
  }

  async function detailVideoAttachmentForSourceMode(postOverride = null, itemOverride = undefined) {
    if (composerState.mode !== "extend" && composerState.mode !== "video_edit") return null;
    const post = postOverride || selectedLibraryPost();
    const item = arguments.length >= 2 ? itemOverride : detailVideoForComposer(post);
    const type = item ? composerMediaKind(item) : "";
    const sourceUrl = detailMediaUrlForComposer(item, post);
    if (type !== "video" || !sourceUrl) return null;
    const originalName = String(item.file || item.title || item.item_id || "detail-video.mp4");
    const name = /\.(mp4|mov|m4v|webm)$/i.test(originalName) ? originalName : `${fileBaseName(originalName)}.mp4`;
    if (composerState.provider === "imagine" && composerState.mode === "extend") {
      return {
        name,
        type: item.mime_type || item.mime || "video/mp4",
        size: item.size || 0,
        data_url: "",
        preview_url: detailVideoPreviewUrlForComposer(item, post) || detailPreviewUrlForComposer(item, post) || sourceUrl,
        source_url: sourceUrl,
        detail_post_path: post?.folder_path || "",
        detail_item_id: mediaItemKey(item),
        detail_key: post ? detailComposerAttachmentKey(post, item) : "",
        detail_auto: true,
        role: "source",
        aspect_ratio: composerAttachmentAspectForItem(item),
        video_duration: item?.video_duration || item?.duration || item?.duration_seconds || "",
        ...composerAttachmentMetadataForItem(post, item),
      };
    }
    let dataUrl = "";
    let blobSize = Number(item.size || 0);
    let blobType = "";
    if (blobSize > COMPOSER_DATA_URL_MAX_BYTES || await composerAttachmentSourceIsLarge({ source_url: sourceUrl })) {
      // Large local video: keep the local /api/media URL; the backend reads it from disk.
      blobSize = blobSize || 0;
    } else {
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error("Detail video could not be read.");
      const blob = await response.blob();
      blobSize = blob.size;
      blobType = blob.type || "";
      if (!composerFileTooLargeForDataUrl(blob)) dataUrl = await fileToDataUrl(blob);
    }
      return {
        name,
        type: blobType || item.mime_type || "video/mp4",
        size: blobSize,
        data_url: dataUrl,
        preview_url: detailVideoPreviewUrlForComposer(item, post) || detailPreviewUrlForComposer(item, post) || sourceUrl,
        source_url: sourceUrl,
        detail_post_path: post?.folder_path || "",
        detail_item_id: mediaItemKey(item),
        detail_key: post ? detailComposerAttachmentKey(post, item) : "",
        detail_auto: true,
        role: "source",
        aspect_ratio: composerAttachmentAspectForItem(item),
        video_duration: item?.video_duration || item?.duration || item?.duration_seconds || "",
        resolution_name: mediaResolutionLabelForItem(item, post),
        ...composerAttachmentMetadataForItem(post, item),
      };
    }

    function releaseOwnedComposerAttachmentPreview(attachment) {
      if (!attachment || attachment.owns_preview_url !== true) return;
      const previewUrl = String(attachment.preview_url || "");
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
      attachment.owns_preview_url = false;
    }

    function clearComposerAttachmentPreviews() {
      for (const attachment of composerAttachments) releaseOwnedComposerAttachmentPreview(attachment);
    }

    function canLoadImagineComposerUploads() {
      return Boolean(
        composerState.provider === "imagine"
        && library_state.apiReady
        && library_state.rootPath
        && account_state.imagine?.accounts?.length
      );
    }

    async function loadImagineComposerUploads({ force = false } = {}) {
      if (!canLoadImagineComposerUploads()) return;
      if (!force && (library_state.imagineUploadLoaded || library_state.imagineUploadLoading)) return;
      library_state.imagineUploadLoading = true;
      library_state.imagineUploadError = "";
      try {
        const data = await qApi("/api/imagine/uploads", { limit: uploadHistoryPageSize });
        const posts = Array.isArray(data.posts) ? data.posts : [];
        library_state.imagineUploadPosts = posts.map(normalizeServerPost);
        library_state.imagineUploadLoaded = true;
      } catch (error) {
        library_state.imagineUploadError = error?.message || "Imagine uploads failed.";
      } finally {
        library_state.imagineUploadLoading = false;
        renderComposerAttachments();
      }
    }

    function composerUploadSourcePosts() {
      if (library_state.libraryIndexEnabled) {
        return library_state.indexedUploadPosts || [];
      }
      const posts = [];
      for (const post of library_state.posts || []) {
        if (post.area === "upload") posts.push(post);
      }
      return posts;
    }

    function recentComposerUploadItems() {
      const items = [];
      const removedKeys = new Set(Array.isArray(library_state.library?.settings?.hidden_upload_keys)
        ? library_state.library.settings.hidden_upload_keys.map((value) => String(value || ""))
        : []);
      for (const post of composerUploadSourcePosts()) {
        for (const item of post.items || []) {
          const type = item.type || mediaTypeForName(item.file || item.url || item.object_url || "");
          if (type !== "image") continue;
          const normalizedItem = { ...item, type };
          const removeKey = composerUploadRemoveKey(post, normalizedItem);
          if (removeKey && removedKeys.has(removeKey)) continue;
          items.push({ post, item: normalizedItem });
        }
      }
      const sorted = items.sort((a, b) => {
          const aTime = detailItemTimeValue(a.item);
          const bTime = detailItemTimeValue(b.item);
          if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return bTime - aTime;
          return String(b.item.file || b.item.url || "").localeCompare(String(a.item.file || a.item.url || ""), undefined, { numeric: true, sensitivity: "base" });
        });
      const seen = new Set();
      const deduped = [];
      for (const entry of sorted) {
        const key = composerUploadHistoryDedupeKey(entry.post, entry.item);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        deduped.push(entry);
        if (deduped.length >= uploadHistoryPageSize) break;
      }
      return deduped;
    }

    function composerUploadAttachmentKey(postPath, itemId) {
      return `${postPath || ""}::${itemId || ""}`;
    }

    function composerUploadHistoryDedupeKey(post, item) {
      const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const uploadHash = String(item?.upload_hash || metadata.upload_hash || imagine.upload_hash || "").trim();
      if (uploadHash) return `upload-hash:${uploadHash}`;
      const rootAssetId = String(metadata.root_asset_id || imagine.root_asset_id || "").trim();
      if (rootAssetId) return `root-asset:${rootAssetId}`;
      const size = String(item?.size || metadata.size || "").trim();
      const title = String(item?.title || post?.title || item?.file || post?.folderName || item?.name || "").trim().toLowerCase();
      const mime = String(item?.mime_type || item?.mime || "").trim().toLowerCase();
      if (title && size && mime) return `file-signature:${title}:${size}:${mime}`;
      if (title && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(title)) {
        return `name:${title}:${mime}`;
      }
      const rawUrl = String(composerRawMediaUrlForItem(item) || item?.object_url || item?.url || "").trim();
      if (rawUrl) return `url:${rawUrl}`;
      return composerUploadAttachmentKey(post?.folder_path || "", mediaItemKey(item));
    }

    function composerUploadRemoveKey(post, item) {
      const dedupeKey = composerUploadHistoryDedupeKey(post, item);
      if (dedupeKey) return `upload-history:${dedupeKey}`;
      const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const assetId = String(item?.asset_id || metadata.asset_id || imagine.asset_id || "").trim();
      if (assetId) return `upload-asset:${assetId}`;
      return `upload-item:${post?.folder_path || ""}::${mediaItemKey(item)}`;
    }

    async function removeComposerUploadFromList(postPath, itemId, key) {
      const removeKey = String(key || "").trim();
      if (!removeKey) return;
      library_state.library = mergeLibraryJson(library_state.library || {});
      const settings = library_state.library.settings || {};
      const removed = Array.isArray(settings.hidden_upload_keys) ? settings.hidden_upload_keys.map(String) : [];
      if (!removed.includes(removeKey)) removed.push(removeKey);
      settings.hidden_upload_keys = removed;
      library_state.library.settings = settings;
      composerAttachments
        .map((attachment, index) => ({ attachment, index }))
        .reverse()
        .filter(({ attachment }) => (
          attachment.upload_post_path === postPath
          && attachment.upload_item_id === itemId
        ))
        .forEach(({ index }) => removeComposerAttachmentAt(index, { markDismissed: false }));
      renderComposerAttachments();
      const data = await qApi("/api/uploads/remove-from-list", {
        key: removeKey,
        post_path: postPath,
        item_id: itemId,
      });
      applyLibrarySnapshot(data);
    }

    function composerAttachmentLimit() {
      if (composerState.mode === "analyze") {
        return composerAnalyzeAttachmentLimit;
      }
      if (composerState.mode === "video_edit") {
        return composerVideoAttachmentLimit;
      }
      if (composerState.mode === "image") {
        if (composerState.provider === "build" && composerAttachments.length > 0) {
          return composerBuildI2iAttachmentLimit;
        }
        return composerImageAttachmentLimit;
      }
      if (composerState.mode === "video" || composerState.mode === "extend") {
        return composerVideoAttachmentLimit;
      }
      return composerImageAttachmentLimit;
    }

    function trimComposerAttachmentsToLimit(limit = composerAttachmentLimit()) {
      while (composerAttachments.length > limit) {
        removeComposerAttachmentAt(composerAttachments.length - 1, { markDismissed: false });
      }
    }

    function composerAttachmentKey(attachment) {
      return composerUploadAttachmentKey(attachment.upload_post_path, attachment.upload_item_id);
    }

    function composerAttachmentDomKey(attachment) {
      if (!attachment) return "";
      const uploadKey = composerAttachmentKey(attachment);
      return String(
        attachment.detail_key
        || (uploadKey !== "::" ? uploadKey : "")
        || attachment.item_id
        || attachment.detail_item_id
        || attachment.upload_item_id
        || attachment.post_id
        || attachment.asset_id
        || attachment.raw_url
        || attachment.source_url
        || attachment.preview_url
        || attachment.data_url
        || `${attachment.name || ""}:${attachment.type || ""}:${attachment.size || ""}`
        || ""
      ).trim();
    }

    function composerAttachedListSignature() {
      return composerAttachments.map((attachment, index) => [
        composerAttachmentDomKey(attachment) || `index:${index}`,
        composerMediaKind(attachment),
        attachment.detail_auto ? "detail" : "manual",
        attachment.preview_url || "",
        attachment.source_url || "",
      ].join("::")).join("||");
    }

    function updateComposerAttachedThumbStates(attachedList, firstAfterDetail) {
      const buttons = Array.from(attachedList.querySelectorAll(".composer_attached_thumb"));
      if (buttons.length !== composerAttachments.length) return false;
      for (let index = 0; index < buttons.length; index += 1) {
        const button = buttons[index];
        const attachment = composerAttachments[index];
        button.dataset.attachmentIndex = String(index);
        button.classList.add("active");
        button.classList.toggle("is_detail_auto", Boolean(attachment?.detail_auto));
        button.classList.toggle("after_detail_auto", index === firstAfterDetail);
        button.querySelector(".composer_upload_check")?.remove();
      }
      return true;
    }

    function activeComposerUploadKeys() {
      return new Set(composerAttachments
        .filter((attachment) => attachment.upload_post_path && attachment.upload_item_id)
        .map(composerAttachmentKey));
    }

    function detailComposerAttachmentKey(post, item) {
      if (!post || !item) return "";
      return `detail::${composerState.provider}::${post.folder_path || ""}::${mediaItemKey(item)}`;
    }

    function composerMediaKind(source = {}) {
      // The default only covers undefined, and selectedDetailItem() hands back null whenever the
      // detail has no selection yet - which is exactly the state the image editor returns into.
      const media = source || {};
      const rawType = String(media.type || media.mime_type || media.mime || "").toLowerCase();
      if (rawType === "image" || rawType.startsWith("image/")) return "image";
      if (rawType === "video" || rawType.startsWith("video/")) return "video";
      return mediaTypeForName(media.name || media.file || media.url || media.object_url || "");
    }

    function itemMatchesSourceKey(item, sourceKey) {
      const key = String(sourceKey || "").trim();
      if (!item || !key) return false;
      const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      return [
        mediaItemKey(item),
        item.item_id,
        item.id,
        item.post_id,
        item.detail_item_id,
        item.asset_id,
        item.file,
        item.name,
        item.url,
        item.object_url,
        item.media_url,
        item.mediaUrl,
        item.source_url,
        item.remote_url,
        item.raw_url,
        metadata.item_id,
        metadata.post_id,
        metadata.asset_id,
        metadata.media_url,
        metadata.remote_url,
        metadata.imagine_post_id,
        metadata.imagine_media_url,
        imagine.item_id,
        imagine.post_id,
        imagine.asset_id,
        imagine.media_url,
      ].some((value) => String(value || "").trim() === key);
    }

    function detailSourceKeyForComposerItem(item) {
      if (!item) return "";
      const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      return String(
        item.source_item_id
        || item.original_post_id
        || item.parent_post_id
        || metadata.source_item_id
        || metadata.original_post_id
        || metadata.parent_post_id
        || imagine.source_item_id
        || imagine.original_post_id
        || imagine.parent_post_id
        || item.root_post_id
        || metadata.root_post_id
        || imagine.root_post_id
        || ""
      ).trim();
    }

    function composerRawMediaUrlForItem(item) {
      const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const candidates = [
        item?.remote_url,
        item?.url,
        item?.media_url,
        item?.mediaUrl,
        item?.object_url,
        item?.source_url,
        metadata.remote_url,
        metadata.media_url,
        metadata.imagine_media_url,
        imagine.media_url,
        imagine.asset_url,
      ];
      for (const candidate of candidates) {
        const text = String(candidate || "").trim();
        if (!text) continue;
        try {
          const parsed = new URL(text, window.location.origin);
          if (parsed.pathname === "/api/imagine/remote/media") {
            const raw = parsed.searchParams.get("url");
            if (raw) return raw;
          }
          return text;
        } catch {
          return text;
        }
      }
      return "";
    }

    function composerSourceIsT2i(post, item) {
      const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const postMetadata = post?.metadata && typeof post.metadata === "object" ? post.metadata : {};
      const normalizeAction = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const itemActions = [
        item?.generated_action,
        metadata.generated_action,
        imagine.generated_action,
        item?.action,
        metadata.action,
        imagine.action,
      ].map(normalizeAction).filter(Boolean);
      if (itemActions.some((value) => value === "t2i" || value === "texttoimage")) return true;
      if (itemActions.length) return false;
      const postActions = [
        post?.mode,
        postMetadata.generated_action,
        postMetadata.root_generation_action,
      ].map(normalizeAction).filter(Boolean);
      return postActions.some((value) => value === "t2i" || value === "texttoimage");
    }

    function composerExternalReferenceMarker(source) {
      const metadata = source?.metadata && typeof source.metadata === "object" ? source.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const remoteView = String(metadata.remote_view || imagine.remote_view || "").trim().toLowerCase();
      return Boolean(
        source?.external_reference
        || metadata.external_reference
        || imagine.external_reference
        || metadata.link_source
        || imagine.link_source
        || ["discover", "link", "search"].includes(remoteView)
      );
    }

    function composerItemIsClonedCopy(node) {
      const metadata = node?.metadata && typeof node.metadata === "object" ? node.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      return Boolean(node?.cloned_copy || metadata.cloned_copy || imagine.cloned_copy);
    }

    // A copy reached through Liked carries the same link stamps as the asset it was made
    // from, but it belongs to this account and can be generated from directly. Re-uploading
    // it made a second upload card in Imagine main and severed the result from the card it
    // came from.
    function composerRequiresFreshImagineSource(post, item) {
      if (composerItemIsClonedCopy(item) || composerItemIsClonedCopy(post)) return false;
      if (composerExternalReferenceMarker(item) || composerExternalReferenceMarker(post)) return true;
      return (post?.items || []).some((candidate) => composerExternalReferenceMarker(candidate));
    }

    function composerAttachmentMetadataForItem(post, item) {
      const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
      const imagine = metadata.imagine && typeof metadata.imagine === "object" ? metadata.imagine : {};
      const postMetadata = post?.metadata && typeof post.metadata === "object" ? post.metadata : {};
      const conversationId = item?.conversation_id
        || metadata.conversation_id
        || imagine.conversation_id
        || postMetadata.conversation_id
        || "";
      const responseId = item?.response_id
        || metadata.response_id
        || imagine.response_id
        || "";
      const officialUploadSource = Boolean(
        item?.official_upload_source
        || metadata.official_upload_source
        || imagine.official_upload_source
        || String(item?.relation || metadata.relation || imagine.relation || "").toLowerCase() === "upload"
      );
      const uploadOriginBundle = postMetadata.upload_origin_bundle === true;
      const externalReference = composerExternalReferenceMarker(item);
      const freshSourceRequired = composerRequiresFreshImagineSource(post, item);
      return {
        detail_post_id: post?.post_id || "",
        detail_root_post_id: post?.metadata?.imagine_root_post_id || post?.metadata?.raw_root_post_id || "",
        item_id: item?.item_id || "",
        raw_url: composerRawMediaUrlForItem(item),
        remote_url: item?.remote_url || metadata.remote_url || "",
        post_id: item?.post_id || metadata.post_id || imagine.post_id || item?.item_id || "",
        root_post_id: item?.root_post_id || metadata.root_post_id || imagine.root_post_id || post?.post_id || "",
        original_post_id: item?.original_post_id || metadata.original_post_id || imagine.original_post_id || "",
        parent_post_id: item?.parent_post_id || metadata.parent_post_id || imagine.parent_post_id || "",
        source_item_id: item?.source_item_id || metadata.source_item_id || imagine.source_item_id || "",
        original_ref_type: item?.original_ref_type || metadata.original_ref_type || imagine.original_ref_type || "",
        asset_id: item?.asset_id || metadata.asset_id || imagine.asset_id || "",
        conversation_id: conversationId,
        response_id: responseId,
        parent_response_id: responseId,
        official_upload_source: officialUploadSource,
        upload_origin_bundle: uploadOriginBundle,
        external_reference: externalReference,
        fresh_source_required: freshSourceRequired,
        cloned_copy: composerItemIsClonedCopy(item) || composerItemIsClonedCopy(post),
        source_is_t2i: composerSourceIsT2i(post, item),
        account_id: item?.account_id || metadata.account_id || imagine.account_id || post?.account_id || "",
        account_email: item?.account_email || metadata.account_email || imagine.account_email || post?.account_email || "",
      };
    }

    function composerAttachmentAspectForItem(item) {
      const resolved = typeof detailAspectFromItem === "function" ? detailAspectFromItem(item) : "";
      if (resolved) return resolved;
      return item?.aspect_ratio || item?.aspectRatio || item?.aspect || item?.ratio || "";
    }

    function isExplicitDetailSourceImage(item) {
      if (composerMediaKind(item) !== "image" || !detailMediaUrlForComposer(item)) return false;
      const role = String(item.role || item.relation || item.source_type || item.kind || "").toLowerCase();
      return /(source|original|start|input|parent)/.test(role);
    }

    function detailImageForComposer(post, selectedOverride = undefined) {
      if (!post) return null;
      const selected = arguments.length >= 2 ? selectedOverride : selectedDetailItem(post);
      if (composerMediaKind(selected) === "image" && detailMediaUrlForComposer(selected, post)) return selected;
      const sourceKey = detailSourceKeyForComposerItem(selected);
      if (sourceKey) {
        const matched = detailOrderedItems(post).find((item) => (
          composerMediaKind(item) === "image"
          && detailMediaUrlForComposer(item, post)
          && itemMatchesSourceKey(item, sourceKey)
        ));
        if (matched) return matched;
      }
      const ordered = detailOrderedItems(post);
      return ordered.find(isExplicitDetailSourceImage) || null;
    }

    function detailVideoForComposer(post, selectedOverride = undefined) {
      const selected = arguments.length >= 2 ? selectedOverride : selectedDetailItem(post);
      if (composerMediaKind(selected) === "video" && detailMediaUrlForComposer(selected, post)) return selected;
      const ordered = detailOrderedItems(post);
      for (let index = ordered.length - 1; index >= 0; index -= 1) {
        const item = ordered[index];
        if (composerMediaKind(item) === "video" && detailMediaUrlForComposer(item, post)) return item;
      }
      return null;
    }

    function removeComposerAttachmentAt(index, options = {}) {
      const attachment = composerAttachments[index];
      if (!attachment) return;
      if (attachment.detail_auto && attachment.detail_key && options.markDismissed !== false) {
        composerState.dismissedDetailAttachmentKey = attachment.detail_key;
      }
      releaseOwnedComposerAttachmentPreview(attachment);
      composerAttachments.splice(index, 1);
      renderComposerAttachments();
    }

    function clearDetailAutoComposerAttachments() {
      let changed = false;
      for (let index = composerAttachments.length - 1; index >= 0; index -= 1) {
        if (composerAttachments[index]?.detail_auto) {
          removeComposerAttachmentAt(index, { markDismissed: false });
          changed = true;
        }
      }
      if (changed) renderComposerAttachments();
    }

    function clearComposerAttachmentsForPostChange() {
      if (!composerAttachments.length && !composerState.dismissedDetailAttachmentKey) return;
      clearComposerAttachmentPreviews();
      composerAttachments.splice(0, composerAttachments.length);
      composerState.dismissedDetailAttachmentKey = "";
      renderComposerAttachments();
    }

    async function ensureComposerAttachmentDataUrl(attachment) {
      if (!attachment || attachment.data_url) return attachment;
      const sourceUrl = String(attachment.source_url || "").trim();
      if (composerAttachmentTooLargeForDataUrl(attachment) && composerAttachmentHasLocalSource(attachment)) {
        // Large local media stays referenced by its saved path; no Base64 conversion.
        return attachment;
      }
      if (!sourceUrl) {
        if (composerAttachmentHasLocalSource(attachment)) return attachment;
        throw new Error("Attachment source is missing.");
      }
      if (composerAttachmentHasLocalSource(attachment) && await composerAttachmentSourceIsLarge(attachment)) {
        attachment.size = attachment.size || 0;
        attachment.skip_data_url = true;
        return attachment;
      }
      if (!attachment.data_url_promise) {
        attachment.data_url_promise = (async () => {
          const response = await fetch(sourceUrl);
          if (!response.ok) throw new Error("Attachment could not be read.");
          const blob = await response.blob();
          attachment.type = blob.type || attachment.type || "image/jpeg";
          attachment.size = blob.size || attachment.size || 0;
          if (composerFileTooLargeForDataUrl(blob) && composerAttachmentHasLocalSource(attachment)) {
            attachment.skip_data_url = true;
            return attachment;
          }
          attachment.data_url = await fileToDataUrl(blob);
          return attachment;
        })().finally(() => {
          attachment.data_url_promise = null;
        });
      }
      return attachment.data_url_promise;
    }

    async function ensureComposerAttachmentsReady() {
      await Promise.all(composerAttachments.map((attachment) => ensureComposerAttachmentDataUrl(attachment)));
    }

    function scheduleComposerAttachmentDataUrl(attachment) {
      if (!attachment || attachment.data_url || attachment.data_url_promise) return;
      if (composerAttachmentTooLargeForDataUrl(attachment) && composerAttachmentHasLocalSource(attachment)) return;
      const run = () => {
        if (!composerAttachments.includes(attachment)) return;
        ensureComposerAttachmentDataUrl(attachment).catch((error) => {
          console.warn(error);
          if (composerAttachments.includes(attachment)) setLibraryMessage("Attachment read failed.");
        });
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 1200 });
      } else {
        window.setTimeout(run, 80);
      }
    }

    function composerSubmissionAttachment(attachment) {
      const {
        preview_url,
        data_url_promise,
        owns_preview_url,
        ...payload
      } = attachment;
      return payload;
    }

    async function readComposerImageDimensions(url) {
      if (!url) return {};
      return new Promise((resolve) => {
        const image = new Image();
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          image.onload = image.onerror = null;
          resolve(value);
        };
        const timer = window.setTimeout(() => finish({}), 5000);
        image.onload = () => {
          const width = image.naturalWidth;
          const height = image.naturalHeight;
          finish(width > 0 && height > 0 ? {
            width, height, aspect_ratio: `${width}:${height}`,
          } : {});
        };
        image.onerror = () => finish({});
        image.src = url;
      });
    }

    async function saveComposerUploadAttachment(file, dataUrl, type, uploadOptions = {}) {
      if (!library_state.apiReady) return null;
      const provider = uploadOptions.provider ?? composerState.provider;
      const toCard = uploadOptions.toCard ?? (document.getElementById("composer_upload_to_card")?.checked !== false);
      const useBinary = typeof Blob !== "undefined" && file instanceof Blob;
      let dimensions = {};
      if (provider === "build" && type.startsWith("image/")) {
        if (dataUrl) {
          dimensions = await readComposerImageDimensions(dataUrl);
        } else if (useBinary) {
          const objectUrl = URL.createObjectURL(file);
          try {
            dimensions = await readComposerImageDimensions(objectUrl);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        }
      }
      if (useBinary) {
        const binaryData = await saveComposerUploadBinary(file, type, uploadOptions, provider, toCard, dimensions);
        return composerSavedUploadResult(binaryData);
      }
      const data = await qApi("/api/uploads/save", {
        provider,
        account_id: uploadOptions.accountId || "",
        to_card: toCard,
        files: [{
          name: file.name,
          type,
          size: file.size,
          data_url: dataUrl,
          ...dimensions,
        }],
      });
      return composerSavedUploadResult(data);
    }

    function composerSavedUploadResult(data) {
      applyLibrarySnapshot(data);
      const saved = Array.isArray(data?.saved) ? data.saved[0] : null;
      const post = saved?.post || null;
      const item = saved?.item || null;
      if (!saved?.folder_path || !saved?.item_id) return null;
      return {
        post,
        item,
        upload_post_path: saved.folder_path,
        upload_item_id: saved.item_id,
        source_url: item?.object_url || "",
        preview_url: mediaPreviewUrl(item || {}) || videoPreviewUrl(item || {}) || item?.object_url || "",
      };
    }

    // Grok keeps no small copy of an uploaded image — traced 2026-08-11, its own composer
    // pulls the 4.5MB original and scales it in CSS, and previewImageKey comes back empty.
    // Twenty-four of those decoded on every open is what made the app stutter. The card
    // preview pipeline already downsizes a remote image once and serves it from disk with
    // a year-long cache; route these through it and fall back to the original if it fails.
    function composerThumbImageSource(img, source, previewUrl) {
      const url = String(previewUrl || "");
      const identity = String(source?.asset_id || source?.item_id || "").trim();
      if (url.startsWith("/api/imagine/remote/media")) {
        if (typeof queueNativeCardPreview !== "function") {
          img.src = url;
          return;
        }
        queueNativeCardPreview(img, {
          url,
          kind: "thumbnail",
          cache_identity: identity ? `imagine-upload:${identity}` : "",
        }).then((result) => {
          const cached = String(result?.url || "");
          if (img.isConnected) img.src = cached || url;
        }).catch(() => {
          if (img.isConnected) img.src = url;
        });
        return;
      }
      // A local upload costs no network, but decoding a multi-megabyte original down to a
      // thumbnail costs the same either way — which is why the card lists already go
      // through here. resolveLocalCardPreview reuses an existing preview before asking for
      // a new one, and shares the queue so twenty-four do not start at once.
      if (url.startsWith("/api/media") && typeof resolveLocalCardPreview === "function") {
        resolveLocalCardPreview(url, "thumbnail", identity ? `upload:${identity}` : "", img)
          .then((resolvedUrl) => {
            if (img.isConnected) img.src = resolvedUrl || url;
          })
          .catch(() => {
            if (img.isConnected) img.src = url;
          });
        return;
      }
      img.src = url;
    }

    function composerThumbButton({ attachment = null, post = null, item = null, index = 0, active = false, disabled = false, attached = false }) {
      const source = attachment || item || {};
      const type = composerMediaKind(source);
      const button = document.createElement("button");
      button.className = `composer_upload_thumb${attached ? " composer_attached_thumb" : ""}${source.preview_url || mediaPreviewUrl(source) || videoPreviewUrl(source) ? " has-preview" : ""}${active ? " active" : ""}${disabled ? " disabled" : ""}`;
      button.type = "button";
      button.disabled = disabled;
      if (disabled) button.setAttribute("aria-disabled", "true");
      button.title = source.name || source.file || source.title || post?.title || "Media";
      if (attachment) {
        button.dataset.attachmentIndex = String(index);
      } else {
        button.dataset.uploadPostPath = post?.folder_path || "";
        button.dataset.uploadItemId = mediaItemKey(item);
        button.dataset.uploadRemoveKey = composerUploadRemoveKey(post, item);
      }
      if (type === "image") {
        const img = document.createElement("img");
        img.alt = "";
        composerThumbImageSource(img, source, source.preview_url || mediaPreviewUrl(source));
        button.append(img);
      } else if (type === "video") {
        const video = document.createElement("video");
        video.src = source.preview_url || videoPreviewUrl(source);
        video.muted = true;
        video.playsInline = true;
        video.preload = "metadata";
        button.append(video);
      } else {
        const label = document.createElement("span");
        label.textContent = String(source.name || source.file || "MEDIA").slice(0, 3).toUpperCase();
        button.append(label);
      }
      if (active && !attached) {
        const check = document.createElement("span");
        check.className = "composer_upload_check";
        check.textContent = "✓";
        button.append(check);
      }
      if (!attachment && !disabled) {
        const remove = document.createElement("span");
        remove.className = "composer_upload_remove";
        remove.setAttribute("aria-label", "Remove from upload list");
        remove.setAttribute("role", "button");
        remove.innerHTML = `<span class="delete_x_icon" aria-hidden="true"></span>`;
        button.append(remove);
      }
      return button;
    }

    function updateComposerUploadThumbStates() {
      const list = document.getElementById("composer_upload_thumb_list");
      if (!list) return;
      const activeKeys = activeComposerUploadKeys();
      for (const button of list.querySelectorAll(".composer_upload_thumb")) {
        const key = composerUploadAttachmentKey(button.dataset.uploadPostPath || "", button.dataset.uploadItemId || "");
        const active = activeKeys.has(key);
        button.classList.toggle("active", active);
        const check = button.querySelector(".composer_upload_check");
        if (active && !check) {
          const nextCheck = document.createElement("span");
          nextCheck.className = "composer_upload_check";
          nextCheck.textContent = "✓";
          button.append(nextCheck);
        } else if (!active && check) {
          check.remove();
        }
      }
    }

    function renderComposerUploadHistory() {
      const list = document.getElementById("composer_upload_thumb_list");
      if (!list) return;
      if (
        library_state.libraryIndexEnabled
        && !library_state.indexedUploadLoaded
        && !library_state.indexedUploadLoading
        && typeof loadIndexedUploadPosts === "function"
      ) {
        loadIndexedUploadPosts().catch((error) => console.warn(error));
      }
      const currentSignature = Array.from(list.querySelectorAll(".composer_upload_thumb"))
        .map((button) => composerUploadAttachmentKey(button.dataset.uploadPostPath || "", button.dataset.uploadItemId || ""))
        .join("||");
      const activeKeys = activeComposerUploadKeys();
      const recentButtons = recentComposerUploadItems().map(({ post, item }, index) => {
        const key = composerUploadAttachmentKey(post?.folder_path || "", mediaItemKey(item));
        const active = activeKeys.has(key);
        return composerThumbButton({
          post,
          item,
          index,
          active,
          disabled: false,
        });
      });
      const nextSignature = recentButtons
        .map((button) => composerUploadAttachmentKey(button.dataset.uploadPostPath || "", button.dataset.uploadItemId || ""))
        .join("||");
      if (currentSignature === nextSignature) {
        updateComposerUploadThumbStates();
        return;
      }
      list.replaceChildren(...recentButtons);
    }

    function renderComposerAttachments() {
      if (composerState.mode === "image" || composerState.mode === "video") renderComposerOptions();
      const attachedList = document.getElementById("composer_attached_list");
      renderComposerUploadHistory();
      if (!attachedList) return;
      const firstAfterDetail = composerAttachments.findIndex((attachment, index) => (
        index > 0 && !attachment.detail_auto && composerAttachments.slice(0, index).some((candidate) => candidate.detail_auto)
      ));
      const signature = composerAttachedListSignature();
      if (attachedList.dataset.attachmentSignature === signature && updateComposerAttachedThumbStates(attachedList, firstAfterDetail)) {
        return;
      }
      attachedList.dataset.attachmentSignature = signature;
      attachedList.replaceChildren(...composerAttachments.map((attachment, index) => {
        const button = composerThumbButton({ attachment, index, active: true, attached: true });
        if (attachment.detail_auto) button.classList.add("is_detail_auto");
        if (index === firstAfterDetail) button.classList.add("after_detail_auto");
        return button;
      }));
    }

    async function toggleComposerAttachmentFromLibraryItem(postPath, itemId) {
      const post = composerUploadSourcePosts().find((candidate) => candidate.folder_path === postPath);
      const item = post?.items?.find((candidate) => mediaItemKey(candidate) === itemId);
      if (!item?.object_url) return;
      const key = composerUploadAttachmentKey(postPath, itemId);
      const existing = composerAttachments.findIndex((attachment) => composerAttachmentKey(attachment) === key);
      if (existing >= 0) {
        removeComposerAttachmentAt(existing);
        return;
      }
      if (isComposerVideoEditMode()) {
        if (composerMediaKind(item) === "video") {
          for (let index = composerAttachments.length - 1; index >= 0; index -= 1) {
            if (isComposerVideoAttachment(composerAttachments[index])) removeComposerAttachmentAt(index, { markDismissed: false });
          }
        }
      }
      if (composerAttachments.length >= composerAttachmentLimit()) {
        setLibraryMessage("Attachment limit reached.");
        renderComposerAttachments();
        return;
      }
      const attachment = {
        name: item.file || item.title || item.item_id || "upload-media",
        type: item.mime_type || item.mime || (composerMediaKind(item) === "video" ? "video/mp4" : "image/jpeg"),
        size: item.size || 0,
        data_url: "",
        preview_url: mediaPreviewUrl(item) || videoPreviewUrl(item) || item.object_url,
        source_url: item.object_url,
        upload_post_path: postPath,
        upload_item_id: itemId,
        aspect_ratio: composerAttachmentAspectForItem(item),
        role: composerState.mode === "image" || composerState.mode === "analyze" || (isComposerVideoEditMode() && composerMediaKind(item) === "video") ? "source" : "reference",
      };
      composerAttachments.push(attachment);
      trimComposerAttachmentsToLimit();
      renderComposerAttachments();
      scheduleComposerAttachmentDataUrl(attachment);
    }

    async function syncDetailAttachmentForComposerTray(postOverride = null, itemOverride = undefined) {
      if (screen_state.current_screen !== "i_detail" && screen_state.current_screen !== "b_detail") return;
      if (!["image", "video", "extend", "video_edit", "analyze"].includes(composerState.mode)) return;
      const selectedContext = arguments.length === 0 && typeof selectedDetailSourceContext === "function"
        ? selectedDetailSourceContext()
        : null;
      const post = selectedContext?.post || postOverride || selectedLibraryPost();
      const sourceVideoMode = composerState.mode === "extend" || composerState.mode === "video_edit";
      const item = arguments.length >= 2
        ? (sourceVideoMode ? detailVideoForComposer(post, itemOverride) : detailImageForComposer(post, itemOverride))
        : (sourceVideoMode
          ? detailVideoForComposer(post, selectedContext?.item)
          : detailImageForComposer(post, selectedContext?.item));
      const manualSourceKind = sourceVideoMode ? "video" : "image";
      const hasManualSourceOverride = Boolean(
        composerState.dismissedDetailAttachmentKey
        && composerAttachments.some((attachment) => (
          !attachment.detail_auto
          && composerMediaKind(attachment) === manualSourceKind
        )),
      );
      const sourceUrl = detailMediaUrlForComposer(item, post);
      const previewUrl = sourceVideoMode
        ? (detailVideoPreviewUrlForComposer(item, post) || detailPreviewUrlForComposer(item, post))
        : detailPreviewUrlForComposer(item, post);
      const detailKey = post && sourceUrl ? detailComposerAttachmentKey(post, item) : "";
      for (let index = composerAttachments.length - 1; index >= 0; index -= 1) {
        const attachment = composerAttachments[index];
        if (attachment.detail_auto && (!detailKey || attachment.detail_key !== detailKey)) {
          removeComposerAttachmentAt(index, { markDismissed: false });
        }
      }
      if (hasManualSourceOverride) {
        renderComposerAttachments();
        return;
      }
      if (!post || !sourceUrl || !detailKey || composerState.dismissedDetailAttachmentKey === detailKey) {
        renderComposerAttachments();
        return;
      }
      const sourcePostPath = String(post.folder_path || "");
      const sourceItemId = String(mediaItemKey(item) || "");
      const existing = composerAttachments.find((attachment) => (
        attachment.detail_key === detailKey
        || (
          sourcePostPath
          && sourceItemId
          && (
            (
              String(attachment.detail_post_path || "") === sourcePostPath
              && String(attachment.detail_item_id || "") === sourceItemId
            )
            || (
              String(attachment.upload_post_path || "") === sourcePostPath
              && String(attachment.upload_item_id || "") === sourceItemId
            )
          )
        )
      ));
      if (existing) {
        renderComposerAttachments();
        return;
      }
      const limitWithDetail = composerAttachmentLimit();
      while (composerAttachments.length >= limitWithDetail) {
        const removableIndex = composerAttachments.map((attachment, index) => ({ attachment, index }))
          .reverse()
          .find(({ attachment }) => !attachment.detail_auto)?.index;
        if (typeof removableIndex !== "number") break;
        removeComposerAttachmentAt(removableIndex, { markDismissed: false });
      }
      const attachment = {
        name: item.file || item.title || item.item_id || (sourceVideoMode ? "detail-video" : "detail-image"),
        type: item.mime_type || item.mime || (sourceVideoMode ? "video/mp4" : "image/jpeg"),
        size: item.size || 0,
        data_url: String(item.data_url || item.dataUrl || "").startsWith("data:image/")
          ? String(item.data_url || item.dataUrl)
          : "",
        preview_url: previewUrl || sourceUrl,
        source_url: sourceUrl,
        detail_post_path: post.folder_path || "",
        detail_item_id: mediaItemKey(item),
        detail_key: detailKey,
        detail_auto: true,
        aspect_ratio: composerAttachmentAspectForItem(item),
        role: composerState.mode === "image" || composerState.mode === "analyze" || sourceVideoMode ? "source" : "reference",
        ...composerAttachmentMetadataForItem(post, item),
      };
      composerAttachments.unshift(attachment);
      trimComposerAttachmentsToLimit(composerAttachmentLimit());
      renderComposerAttachments();
      scheduleComposerAttachmentDataUrl(attachment);
    }

    function resetComposerAttachmentsToSelectedDetail() {
      composerAttachments.splice(0, composerAttachments.length);
      composerState.dismissedDetailAttachmentKey = "";
      syncDetailAttachmentForComposerTray().catch((error) => {
        console.warn(error);
        renderComposerAttachments();
      });
    }

  async function setComposerFiles(files) {
    const uploadOptions = {
      provider: composerState.provider,
      accountId: typeof activeImagineAccountId === "function" ? activeImagineAccountId() : "",
      toCard: document.getElementById("composer_upload_to_card")?.checked !== false,
    };
    let skippedVideo = false;
    let hitLimit = false;
    for (const file of Array.from(files || [])) {
      const type = file.type || (mediaTypeForName(file.name) === "video" ? "video/mp4" : "image/jpeg");
      if (!type.startsWith("image/") && !type.startsWith("video/")) continue;
      if (uploadOptions.provider === "build" && !uploadOptions.toCard && type.startsWith("video/")) {
        skippedVideo = true;
        continue;
      }
      if (isComposerVideoEditMode() && type.startsWith("video/")) {
        for (let index = composerAttachments.length - 1; index >= 0; index -= 1) {
          if (isComposerVideoAttachment(composerAttachments[index])) removeComposerAttachmentAt(index, { markDismissed: false });
        }
      }
      if (composerAttachments.length >= composerAttachmentLimit()) {
        hitLimit = true;
        break;
      }
      const dataUrl = composerFileTooLargeForDataUrl(file) ? "" : await fileToDataUrl(file);
      const saved = await saveComposerUploadAttachment(file, dataUrl, type, uploadOptions);
      const savedKey = saved?.upload_post_path && saved?.upload_item_id
        ? composerUploadAttachmentKey(saved.upload_post_path, saved.upload_item_id)
        : "";
      if (savedKey && composerAttachments.some((attachment) => composerAttachmentKey(attachment) === savedKey)) {
        renderComposerAttachments();
        continue;
      }
      const savedPreviewUrl = String(saved?.preview_url || "");
      composerAttachments.push({
        name: saved?.item?.file || file.name,
        type: saved?.item?.mime_type || type,
        size: saved?.item?.size || file.size,
        data_url: dataUrl,
        preview_url: savedPreviewUrl || URL.createObjectURL(file),
        owns_preview_url: !savedPreviewUrl,
        source_url: saved?.source_url || "",
        upload_post_path: saved?.upload_post_path || "",
        upload_item_id: saved?.upload_item_id || "",
        aspect_ratio: saved?.item?.aspect_ratio || "",
        role: composerState.mode === "image" || composerState.mode === "analyze" || (isComposerVideoEditMode() && type.startsWith("video/")) ? "source" : "reference",
        ...(saved?.post && saved?.item ? composerAttachmentMetadataForItem(saved.post, saved.item) : {}),
      });
    }
    trimComposerAttachmentsToLimit();
    renderComposerAttachments();
    if (hitLimit) setLibraryMessage("Attachment limit reached.");
    else if (skippedVideo) setLibraryMessage("Enable To Card to upload a video.");
  }
