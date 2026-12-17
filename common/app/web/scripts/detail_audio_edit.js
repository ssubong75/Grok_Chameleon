let detailAudioEditor = null;

function detailAudioClipId() {
  return Math.random().toString(36).slice(2, 10);
}

function detailAudioNative() {
  return window.grokChameleonNative;
}

function closeDetailAudioEditor() {
  const editor = detailAudioEditor;
  if (!editor) return;
  detailAudioEditor = null;
  cancelAnimationFrame(editor.frame || 0);
  editor.video?.removeEventListener("timeupdate", editor.onTime);
  editor.video?.removeEventListener("seeked", editor.onTime);
  editor.video?.removeEventListener("play", editor.onPlay);
  editor.video?.removeEventListener("loadedmetadata", editor.onLayout);
  editor.player?.removeEventListener("click", editor.onPlayClick, true);
  const seek = editor.player?.querySelector(".video-seek");
  seek?.removeEventListener("input", editor.onSeek, true);
  seek?.removeEventListener("change", editor.onSeek, true);
  if (editor.video && editor.previousLoop != null) editor.video.loop = editor.previousLoop;
  document.removeEventListener("pointermove", editor.onPointerMove);
  document.removeEventListener("pointerup", editor.onPointerUp);
  document.removeEventListener("keydown", editor.onKey, true);
  editor.previewNodes?.forEach((node) => {
    node.element.pause();
    node.element.src = "";
  });
  editor.blobUrls?.forEach((url) => URL.revokeObjectURL(url));
  editor.audioContext?.close().catch(() => {});
  editor.picture?.pause();
  editor.picture?.remove();
  editor.sparePicture?.pause();
  editor.sparePicture?.remove();
  editor.joinEvents?.abort();
  editor.video?.classList.remove("audio_edit_source_hidden");
  editor.black?.remove();
  editor.panel?.remove();
  document.querySelectorAll(".i_detail_extract_audio, .b_detail_extract_audio").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
  });
  if (editor.video) editor.video.muted = editor.previousMuted;
}

function retainedDetailAudioPlayer(prefix, item) {
  const editor = detailAudioEditor;
  const player = editor?.player;
  if (!player || editor.prefix !== prefix) return null;
  const key = typeof mediaItemKey === "function" ? mediaItemKey(item) : "";
  const openKey = typeof mediaItemKey === "function" ? mediaItemKey(editor.payload?.item) : "";
  if (!key || key !== openKey) return null;
  return player;
}

function releaseDetailAudioEditorIfHost(media) {
  const player = detailAudioEditor?.player;
  if (!player || !media?.contains(player)) return;
  closeDetailAudioEditor();
}

function detailAudioPayload(prefix) {
  let post = selectedLibraryPost();
  if (post?.is_job_post) post = post.base_post;
  const item = selectedDetailItem(post);
  if (!item || detailItemType(item) !== "video") throw new Error("영상을 연 뒤에 사용할 수 있습니다.");
  const url = detailMediaUrlForItem(prefix, item, post);
  if (!url) throw new Error("선택한 영상 파일을 찾을 수 없습니다.");
  return {
    provider: prefix === "i" ? "imagine" : "build",
    url,
    post,
    item,
    name: item.file || item.title || post?.title || "video",
  };
}

async function openDetailAudioEditor(prefix) {
  const player = document.querySelector(`.${prefix}_detail_media .video-player`);
  const video = player?.querySelector("video");
  if (!player || !video) throw new Error("재생 중인 영상이 없습니다.");
  if (detailAudioEditor?.video === video) {
    closeDetailAudioEditor();
    return;
  }
  closeDetailAudioEditor();
  if (!detailAudioNative()?.audioPeaks) throw new Error("비디오 편집을 쓰려면 앱을 다시 실행해 주세요.");
  const payload = detailAudioPayload(prefix);
  const button = document.querySelector(`.${prefix}_detail_extract_audio`);
  if (button) button.setAttribute("aria-pressed", "true");
  const panel = document.createElement("section");
  panel.className = "audio_edit";
  panel.inert = true;
  panel.setAttribute("aria-busy", "true");
  panel.innerHTML = `
    <div class="audio_edit_bar">
      <div class="audio_edit_target">
        <button type="button" data-target="both" class="is-selected">Video</button>
        <button type="button" data-target="audio">Audio</button>
        <span class="audio_edit_separator" aria-hidden="true"></span>
        <div class="audio_edit_options">
          <button class="audio_edit_range" type="button" aria-pressed="false">Range<span class="audio_edit_check" aria-hidden="true"></span></button>
          <button class="audio_edit_magnetic" type="button" aria-pressed="true">Magnetic<span class="audio_edit_check" aria-hidden="true"></span></button>
        </div>
        <span class="audio_edit_separator" aria-hidden="true"></span>
        <button class="audio_edit_add_track" type="button">A.Track +</button>
        <span class="audio_edit_separator audio_edit_track_separator" aria-hidden="true"></span>
        <button class="audio_edit_history_btn audio_edit_undo" type="button" aria-label="Undo" title="Undo (⌘Z / Ctrl+Z)" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15A8 8 0 0 0 4 15M7.498463 13.289899 2.8 15 1.931759 10.075961"></path></svg></button>
        <button class="audio_edit_history_btn audio_edit_redo" type="button" aria-label="Redo" title="Redo (⌘⇧Z / Ctrl+Shift+Z)" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path transform="translate(24 0) scale(-1 1)" d="M20 15A8 8 0 0 0 4 15M7.498463 13.289899 2.8 15 1.931759 10.075961"></path></svg></button>
        <span class="audio_edit_separator" aria-hidden="true"></span>
      </div>
      <div class="audio_edit_tools">
        <button class="audio_edit_add" type="button" aria-label="Add Media" title="Add Media"></button>
        <button class="audio_edit_extract" type="button" aria-label="Audio Extract" title="Audio Extract">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6"></path><path d="M11 6h7v7"></path></svg>
        </button>
        <button class="audio_edit_save" type="button" aria-label="Save" title="Save"><span>save</span></button>
      </div>
    </div>
    <div class="audio_edit_shield"></div>
    <canvas class="audio_edit_wave"></canvas>
  `;
  const black = document.createElement("div");
  black.className = "audio_edit_black";
  black.hidden = true;
  const picture = document.createElement("video");
  picture.className = "audio_edit_picture";
  picture.playsInline = true;
  picture.muted = true;
  picture.preload = "auto";
  const sparePicture = picture.cloneNode();
  sparePicture.muted = true;
  player.append(black, picture, sparePicture, panel);
  const editor = {
    prefix,
    payload,
    player,
    video,
    panel,
    canvas: panel.querySelector("canvas"),
    previousMuted: video.muted,
    previousLoop: video.loop,
    duration: Number(video.duration) || 0,
    magnetic: true,
    selectRange: false,
    target: "both",
    waveformZoom: 1,
    timelineZoom: 1,
    timelineStart: 0,
    selection: null,
    selectedClipIds: [],
    audioClips: [],
    audioTracks: [1],
    activeAudioTrack: 1,
    videoClips: [],
    clipboard: null,
    undoStack: [],
    redoStack: [],
    gesture: null,
    previewNodes: [],
    blobUrls: [],
    black,
    picture,
    sparePicture,
    shownPicture: video,
    mediaUrl: video.currentSrc || video.src,
    time: Number(video.currentTime) || 0,
    running: false,
  };
  detailAudioEditor = editor;
  editor.joinEvents = new AbortController();
  // The player handles arrow keys on document capture. Give a selected edge priority.
  window.addEventListener("keydown", handleDetailTrimKey, {capture:true, signal:editor.joinEvents.signal});
  for (const element of [video, picture, sparePicture]) {
    for (const event of ["loadedmetadata", "loadeddata", "seeked", "error"]) {
      element.addEventListener(event, () => {
        if (detailAudioEditor !== editor) return;
        if (editor.pendingPicture) presentDetailTimeline(editor, editor.running);
        else if (event === "loadedmetadata" && editor.activeClip && editor.shownPicture !== element) {
          prewarmDetailPicture(editor, editor.activeClip, editor.shownPicture);
        }
      }, {signal: editor.joinEvents.signal});
    }
  }
  editor.onLayout = () => {
    const width = Number(video.videoWidth) || 0;
    const height = Number(video.videoHeight) || 0;
    panel.classList.toggle("audio_edit_portrait", width > 0 && height > 0 && width * 3 <= height * 2);
    panel.classList.toggle("audio_edit_9_16", width > 0 && height > 0 && width * 16 <= height * 9);
  };
  video.addEventListener("loadedmetadata", editor.onLayout);
  editor.onLayout();
  editor.onTime = () => {
    if (detailAudioEditor !== editor) return;
    if (!detailTimelineCustom(editor)) editor.time = editor.video.currentTime || 0;
    syncDetailAudioPreview();
    drawDetailAudioEditor();
    paintDetailTimelineChrome(editor);
  };
  editor.onPointerMove = (event) => moveDetailAudioGesture(event);
  editor.onPointerUp = (event) => finishDetailAudioGesture(event);
  editor.onKey = (event) => handleDetailAudioKey(event);
  video.addEventListener("timeupdate", editor.onTime);
  video.addEventListener("seeked", editor.onTime);
  editor.onPlay = () => {
    if (detailAudioEditor !== editor) return;
    editor.holdClock = false;
    video.loop = false;
  };
  video.addEventListener("play", editor.onPlay);
  // Publish editing controls only after the original timeline is fully loaded.
  try {
    if (!editor.duration || !Number.isFinite(editor.duration)) {
      await new Promise((resolve) => {
        if (video.duration) resolve();
        else video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      });
      if (detailAudioEditor !== editor) return;
      editor.duration = Number(video.duration) || 0;
    }
    editor.mediaDuration = editor.duration;
    const originalGroup = detailAudioClipId();
    editor.videoClips = [makeDetailVideoClip(0, 0, editor.duration, "original", editor.duration)];
    editor.videoClips[0].group = originalGroup;
    drawDetailAudioEditor();
    const info = await detailAudioNative().audioPeaks(payload);
    if (detailAudioEditor !== editor) return;
    editor.duration = Number(info.duration) || editor.duration;
    editor.mediaDuration = editor.duration;
    editor.info = info;
    editor.video.dataset.frameRate = String(info.fps || "");
    editor.videoClips[0].frameCount = info.frameCount;
    editor.videoClips[0].fps = info.fps;
    const originalClip = info.hasAudio ? makeDetailAudioClip("original", 0, editor.duration, info.peaks, editor.duration) : null;
    editor.audioClips = originalClip ? [originalClip] : [];
    if (originalClip) {
      originalClip.vIndex = 1;
      originalClip.group = originalGroup;
    }
    if (info.hasAudio) {
      // Decode ALAC as WAV for browsers without native ALAC playback support.
      const originalAudio = await detailAudioNative().readAudioFile({path: info.path, includeVideo: false});
      if (detailAudioEditor !== editor) return;
      if (originalAudio.bytes) {
        const url = URL.createObjectURL(new Blob([detailAudioBytes(originalAudio.bytes)], {type: originalAudio.mime}));
        editor.blobUrls.push(url);
        editor.originalAudioUrl = url;
        originalClip.blobUrl = url;
      }
    }
    if (editor.videoClips.length === 1 && editor.videoClips[0].start === 0 && editor.videoClips[0].inPoint === 0) {
      editor.videoClips[0].duration = editor.duration;
      editor.videoClips[0].mediaDuration = editor.duration;
      editor.videoClips[0].vIndex = 1;
    }
    engageDetailTimeline(editor);
    bindDetailAudioEditor(editor);
    document.addEventListener("pointermove", editor.onPointerMove);
    document.addEventListener("pointerup", editor.onPointerUp);
    document.addEventListener("keydown", editor.onKey, true);
    panel.inert = false;
    panel.removeAttribute("aria-busy");
    drawDetailAudioEditor();
  } catch (error) {
    if (detailAudioEditor === editor) closeDetailAudioEditor();
    throw error;
  }
}

function makeDetailAudioClip(source, start, duration, peaks, mediaDuration, inPoint = 0, gain = 1) {
  return {
    id: detailAudioClipId(),
    source,
    start,
    inPoint,
    duration,
    gain,
    peaks: peaks || [],
    mediaDuration: mediaDuration || duration,
  };
}

function makeDetailVideoClip(start, inPoint, duration, source = "original", mediaDuration = duration) {
  return { id: detailAudioClipId(), start, inPoint, duration, source, mediaDuration, group: "" };
}

function bindDetailAudioEditor(editor) {
  editor.panel.querySelector(".audio_edit_add_track").addEventListener("click", (event) => {
    event.stopPropagation();
    addDetailAudioTrack(editor);
  });
  const panel = editor.panel;
  panel.querySelector(".audio_edit_undo").addEventListener("click", (event) => {
    event.stopPropagation();
    restoreDetailAudioHistory();
  });
  panel.querySelector(".audio_edit_redo").addEventListener("click", (event) => {
    event.stopPropagation();
    restoreDetailAudioHistory(true);
  });
  panel.querySelector(".audio_edit_range").addEventListener("click", (event) => {
    event.stopPropagation();
    editor.selectRange = !editor.selectRange;
    editor.selection = null;
    editor.trimFocus = null;
    editor.selectedClipIds = [];
    event.currentTarget.setAttribute("aria-pressed", String(editor.selectRange));
    drawDetailAudioEditor();
  });
  panel.querySelector(".audio_edit_magnetic").addEventListener("click", (event) => {
    event.stopPropagation();
    editor.magnetic = !editor.magnetic;
    const button = event.currentTarget;
    button.setAttribute("aria-pressed", String(editor.magnetic));
  });
  panel.querySelector(".audio_edit_add").addEventListener("click", (event) => {
    event.stopPropagation();
    addDetailAudioFromDialog().catch((error) => showErrorPanel("미디어 추가 실패", error.message));
  });
  panel.querySelector(".audio_edit_extract").addEventListener("click", (event) => {
    event.stopPropagation();
    extractSelectedDetailAudio(editor.prefix).catch((error) => showErrorPanel("오디오 추출 실패", error.message));
  });
  panel.querySelector(".audio_edit_save").addEventListener("click", (event) => {
    event.stopPropagation();
    saveDetailAudioEditor().catch((error) => showErrorPanel("비디오 편집 저장 실패", error.message));
  });
  panel.querySelectorAll(".audio_edit_target button[data-target]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      editor.target = button.dataset.target;
      if (editor.target !== "audio" && !editor.videoClips.some(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1))) editor.activeAudioTrack = 1;
      editor.selection = null;
      editor.trimFocus = null;
      editor.selectedClipIds = [];
      drawDetailAudioEditor();
    });
  });
  editor.canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Some platforms remap Shift+wheel to horizontal wheel events.
    const wheelDelta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
    if (!editor.duration || !wheelDelta || editor.gesture) return;

    const delta = wheelDelta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
    const scale = Math.exp(-Math.max(-240, Math.min(240, delta)) / 300);
    if (event.shiftKey) {
      editor.waveformZoom = Math.max(0.25, Math.min(16, editor.waveformZoom * scale));
      drawDetailAudioEditor();
      return;
    }

    const rect = editor.canvas.getBoundingClientRect();
    const ratio = detailAudioPointerRatio(event, rect);
    const view = detailAudioViewport(editor, rect.width);
    const maxZoom = Math.max(1, Math.min(64, editor.duration / 0.25));
    editor.timelineZoom = Math.max(1, Math.min(maxZoom, editor.timelineZoom * scale));
    editor.timelineStart = view.start + ratio * (view.span - editor.duration / editor.timelineZoom);
    editor.timelineStart = detailAudioViewport(editor, rect.width).start;
    drawDetailAudioEditor();
  }, { passive: false });
  editor.canvas.addEventListener("pointermove", (event) => {
    if (editor.gesture) return;
    if (detailAudioHandleAt(event)) editor.canvas.style.cursor = "ew-resize";
    else if (editor.selectRange && !detailAudioTimeInsideSelection(detailAudioTimeAt(event))) editor.canvas.style.cursor = "crosshair";
    else if (detailAudioClipAtTime(detailAudioTimeAt(event), detailAudioTrackAt(event))) editor.canvas.style.cursor = "grab";
    else editor.canvas.style.cursor = "crosshair";
  });
  editor.canvas.tabIndex = -1;
  editor.canvas.addEventListener("pointerdown", (event) => {
    if (!editor.duration) return;
    const track = detailAudioTrackAt(event);
    if (track !== (editor.activeAudioTrack || 1)) {
      editor.selection = null;
      editor.trimFocus = null;
      editor.selectedClipIds = [];
    }
    editor.activeAudioTrack = track;
    if (track !== 1 && !editor.videoClips.some(clip => detailAudioTrackId(clip) === track)) editor.target = "audio";
    editor.canvas.focus({ preventScroll: true });
    editor.canvas.setPointerCapture?.(event.pointerId);
    const time = detailAudioTimeAt(event);
    const handle = detailAudioHandleAt(event);
    const rangeInside = editor.selectRange && detailAudioTimeInsideSelection(time);
    const rangeHandle = Boolean(handle?.selection);
    const trimIds = handle && !rangeHandle ? detailAudioTrimIds(handle.clip) : [];
    const trimVideo = editor.videoClips.find(item => trimIds.includes(item.id));
    editor.trimFocus = trimVideo ? {id: trimVideo.id, edge: handle.edge} : null;
    if (trimVideo && editor.running) stopDetailTimeline(editor);
    const clip = trimIds.length ? null : detailAudioClipAtTime(time);
    const moveIds = clip ? detailAudioTrimIds(clip) : [];
    const selecting = editor.selectRange && !rangeInside && !handle;
    editor.selectedClipIds = selecting || rangeInside || rangeHandle ? [] : [...(trimIds.length ? trimIds : moveIds)];
    if (!selecting && !rangeInside && !rangeHandle) editor.selection = null;
    if (selecting) editor.selection = { start: time, end: time, clipIds: moveIds, materialized: false };
    editor.gesture = {
      x: event.clientX,
      y: event.clientY,
      shift: event.shiftKey,
      time,
      inside: Boolean(rangeInside || rangeHandle),
      mode: selecting ? "select" : rangeHandle ? "range-trim" : trimIds.length ? "trim" : "pending",
      trimEdge: handle?.edge || "",
      trimOrigin: trimVideo ? trimVideo.start + (handle.edge === "end" ? trimVideo.duration : 0) : null,
      trimIds,
      trimBases: trimIds.length ? detailAudioTrimBases(handle.clip) : null,
      moveIds,
      audio: cloneDetailClips(editor.audioClips),
      video: cloneDetailClips(editor.videoClips),
      historyBefore: captureDetailAudioHistory(editor),
    };
    if (trimVideo) previewDetailTrim(editor, trimVideo, handle.edge);
    else if (!selecting && !rangeHandle && !trimIds.length && !moveIds.length) seekDetailAudioTime(time);
  });
  panel.querySelector(".audio_edit_shield").addEventListener("click", (event) => {
    event.stopPropagation();
  });
  panel.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  panel.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const time = detailAudioTimeAt(event);
    const trackId = detailAudioTrackAt(event);
    const attached = event.dataTransfer?.getData("application/x-gc-detail-attach");
    if (attached) {
      addDetailAudioFromMedia(attached, time, trackId).catch((error) => showErrorPanel("첨부 실패", error.message));
      return;
    }
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    try {
      const native = detailAudioNative();
      if (!native?.getPathForFile) throw new Error("파일 드래그 첨부를 사용하려면 앱을 완전히 종료한 뒤 다시 실행해 주세요.");
      const paths = files.map((file) => native.getPathForFile(file));
      if (paths.some((filePath) => !filePath)) throw new Error("드래그한 파일의 경로를 가져오지 못했습니다. 첨부 버튼으로 파일을 선택해 주세요.");
      addDetailAudioPaths(paths, time, {trackId}).catch((error) => showErrorPanel("첨부 실패", error.message));
    } catch (error) {
      showErrorPanel("첨부 실패", error.message);
    }
  });
  window.addEventListener("resize", drawDetailAudioEditor);
}

function cloneDetailClips(clips) {
  return clips.map((clip) => ({ ...clip }));
}

function detailAudioTrackId(clip) {
  return Number(clip.trackId) || 1;
}

function detailAudioTracks(editor) {
  return editor.audioTracks?.length ? editor.audioTracks : [1];
}

function detailAudioTrackAt(event) {
  const editor = detailAudioEditor;
  const tracks = detailAudioTracks(editor);
  const rect = editor.canvas.getBoundingClientRect();
  const index = Math.max(0, Math.min(tracks.length - 1, Math.floor((event.clientY - rect.top) / (rect.height / tracks.length))));
  return tracks[index];
}

function addDetailAudioTrack(editor) {
  const before = captureDetailAudioHistory(editor);
  editor.audioTracks = [...detailAudioTracks(editor)];
  const trackId = Math.max(...editor.audioTracks) + 1;
  editor.audioTracks.push(trackId);
  editor.activeAudioTrack = trackId;
  editor.target = "audio";
  editor.selection = null;
  editor.trimFocus = null;
  editor.selectedClipIds = [];
  recordDetailAudioHistory(editor, before);
  drawDetailAudioEditor();
  return trackId;
}

function captureDetailAudioHistory(editor) {
  return {
    audioClips: editor.audioClips.map(clip => ({ ...clip, preview: null })),
    audioTracks: [...detailAudioTracks(editor)],
    activeAudioTrack: editor.activeAudioTrack || 1,
    videoClips: cloneDetailClips(editor.videoClips),
    duration: editor.duration,
    selection: editor.selection ? { ...editor.selection, clipIds: [...(editor.selection.clipIds || [])] } : null,
    target: editor.target,
    selectRange: editor.selectRange,
    selectedClipIds: [...editor.selectedClipIds],
    trimFocus: editor.trimFocus && {...editor.trimFocus},
  };
}

function detailAudioHistoryKey(state) {
  const clips = list => list.map(clip => [clip.id, clip.source, clip.start, clip.inPoint, clip.duration, clip.gain, clip.group, clip.vIndex, detailAudioTrackId(clip)]);
  return JSON.stringify([state.duration, state.audioTracks || [1], clips(state.audioClips), clips(state.videoClips)]);
}

function recordDetailAudioHistory(editor, before) {
  if (!before || detailAudioEditor !== editor) return;
  if (detailAudioHistoryKey(before) === detailAudioHistoryKey(editor)) return;
  editor.undoStack.push(before);
  if (editor.undoStack.length > 100) editor.undoStack.shift();
  editor.redoStack = [];
}

function restoreDetailAudioHistory(redo = false) {
  const editor = detailAudioEditor;
  if (!editor || editor.gesture || editor.saving) return;
  const from = redo ? editor.redoStack : editor.undoStack;
  const to = redo ? editor.undoStack : editor.redoStack;
  if (!from.length) return;
  to.push(captureDetailAudioHistory(editor));
  const state = from.pop();
  stopDetailTimeline(editor);
  editor.previewNodes.forEach(node => {
    node.element.pause();
    node.element.src = "";
  });
  editor.previewNodes = [];
  editor.audioClips = state.audioClips.map(clip => ({ ...clip, preview: null }));
  editor.audioTracks = [...(state.audioTracks || [1])];
  editor.activeAudioTrack = state.activeAudioTrack || 1;
  editor.videoClips = cloneDetailClips(state.videoClips);
  editor.duration = state.duration;
  editor.selection = state.selection ? { ...state.selection, clipIds: [...state.selection.clipIds] } : null;
  editor.target = state.target;
  editor.selectRange = state.selectRange;
  editor.selectedClipIds = [...(state.selectedClipIds || [])];
  editor.trimFocus = state.trimFocus;
  editor.panel.querySelector(".audio_edit_range").setAttribute("aria-pressed", String(editor.selectRange));
  editor.time = Math.min(editor.time || 0, editor.duration);
  refreshDetailTimeline(editor);
  presentDetailTimeline(editor, false);
  syncDetailAudioPreview();
  drawDetailAudioEditor();
  paintDetailTimelineChrome(editor);
}

function detailAudioViewport(editor, width) {
  const duration = editor.duration || 1;
  const span = duration / (editor.timelineZoom || 1);
  const start = Math.max(0, Math.min(duration - span, editor.timelineStart || 0));
  const pixelsPerSecond = Math.max(width, 1) / span;
  return { start, span, pixelsPerSecond, toX: time => (time - start) * pixelsPerSecond };
}

function detailAudioPointerRatio(event, rect) {
  return Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(rect.width, 1)));
}

function detailAudioTimeAt(event) {
  const editor = detailAudioEditor;
  if (!editor.duration) return 0;
  const rect = editor.canvas.getBoundingClientRect();
  const { start, span } = detailAudioViewport(editor, rect.width);
  return start + detailAudioPointerRatio(event, rect) * span;
}

function detailAudioSelectionRange() {
  const selection = detailAudioEditor?.selection;
  if (!selection || !detailAudioEditor.duration) return null;
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  if (end - start < 0.04) return null;
  return { start, end };
}

function detailAudioTimeInsideSelection(time) {
  const range = detailAudioSelectionRange();
  return Boolean(range && time >= range.start && time <= range.end);
}

function materializeDetailAudioRange(copy = false) {
  const editor = detailAudioEditor;
  const selection = editor.selection;
  const range = detailAudioSelectionRange();
  if (!range) return [];
  if (selection.materialized && !copy) return selection.clipIds || [];
  const selected = new Set(selection.clipIds || []);
  const groups = new Map();
  const groupFor = (clip, part) => {
    const key = `${clip.group || clip.id}:${part}`;
    if (!groups.has(key)) groups.set(key, detailAudioClipId());
    return groups.get(key);
  };
  const pieces = [];
  const split = (clips) => {
    const remaining = [];
    const extracted = [];
    clips.forEach((clip) => {
      const from = Math.max(clip.start, range.start);
      const to = Math.min(clip.start + clip.duration, range.end);
      if (!selected.has(clip.id) || to - from < 0.04) {
        remaining.push(clip);
        return;
      }
      const piece = { ...clip, id: detailAudioClipId(), group: groupFor(clip, "selected"),
        start: from, inPoint: clip.inPoint + from - clip.start, duration: to - from, preview: null };
      extracted.push(piece);
      pieces.push(piece);
      if (copy) remaining.push(clip);
      else {
        clip.preview?.element.pause();
        if (clip.start < from) remaining.push({ ...clip, id: detailAudioClipId(), group: groupFor(clip, "left"), duration: from - clip.start, preview: null });
        if (clip.start + clip.duration > to) remaining.push({ ...clip, id: detailAudioClipId(), group: groupFor(clip, "right"),
          start: to, inPoint: clip.inPoint + to - clip.start, duration: clip.start + clip.duration - to, preview: null });
      }
    });
    return [...remaining, ...extracted];
  };
  editor.audioClips = split(editor.audioClips);
  editor.videoClips = split(editor.videoClips);
  assignFreshDetailVIndexes(editor, pieces);
  selection.clipIds = pieces.map(clip => clip.id);
  selection.materialized = true;
  return selection.clipIds;
}

function moveDetailAudioGesture(event) {
  const editor = detailAudioEditor;
  const gesture = editor?.gesture;
  if (!gesture) return;
  if (gesture.mode === "select") {
    editor.selection.end = detailAudioTimeAt(event);
    drawDetailAudioEditor();
    return;
  }
  if (gesture.mode === "range-trim") {
    if (Math.abs(event.clientX - gesture.x) < 4) return;
    const ids = materializeDetailAudioRange();
    const clip = [...editor.audioClips, ...editor.videoClips].find(item => ids.includes(item.id));
    if (!clip) return;
    gesture.trimIds = ids;
    gesture.trimBases = detailAudioTrimBases(clip);
    gesture.mode = "trim";
  }
  if (gesture.mode === "trim") {
    const time = detailAudioTimeAt(event);
    if (gesture.trimOrigin != null) {
      if (!gesture.dragged && Math.abs(event.clientX - gesture.x) < 2) return;
      gesture.dragged = true;
      const rect = editor.canvas.getBoundingClientRect();
      const scale = detailAudioViewport(editor, rect.width).pixelsPerSecond;
      applyDetailAudioTrim(gesture, gesture.trimOrigin + (event.clientX - gesture.x) / scale);
    } else applyDetailAudioTrim(gesture, time);
    return;
  }
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  if (gesture.mode === "pending") {
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    if (gesture.inside) {
      const copying = gesture.shift && Math.abs(dx) >= Math.abs(dy);
      gesture.moveIds = materializeDetailAudioRange(copying);
      gesture.audio = cloneDetailClips(editor.audioClips);
      gesture.video = cloneDetailClips(editor.videoClips);
      gesture.rangeBase = detailAudioSelectionRange();
      if (copying) {
        gesture.mode = "copy";
        gesture.copyIds = new Set(gesture.moveIds);
      }
    }
    if (gesture.moveIds?.length) {
      const selected = new Set(gesture.moveIds);
      if (gesture.mode !== "copy") gesture.mode = Math.abs(dy) > Math.abs(dx) && editor.audioClips.some(clip => selected.has(clip.id)) ? "volume" : "move";
      if (gesture.mode === "move" && gesture.shift) {
        gesture.mode = "copy";
        beginDetailAudioCopy(gesture);
      } else if (gesture.mode === "move") {
        editor.audioClips = [...editor.audioClips.filter(clip => !selected.has(clip.id)), ...editor.audioClips.filter(clip => selected.has(clip.id))];
        editor.videoClips = [...editor.videoClips.filter(clip => !selected.has(clip.id)), ...editor.videoClips.filter(clip => selected.has(clip.id))];
      }
    }
    else return;
  }
  const seconds = dx / detailAudioViewport(editor, editor.canvas.getBoundingClientRect().width).pixelsPerSecond;
  if (gesture.mode === "move" || gesture.mode === "copy") {
    applyDetailAudioShift(gesture, seconds);
    return;
  }
  if (gesture.mode === "volume") {
    editor.audioClips.forEach((clip) => {
      if (!gesture.moveIds.includes(clip.id)) return;
      const base = gesture.audio.find(item => item.id === clip.id);
      clip.gain = Math.min(4, Math.max(0, (base?.gain ?? 1) + (-dy / 140)));
    });
    syncDetailAudioPreview();
    drawDetailAudioEditor();
  }
}

function finishDetailAudioGesture(event) {
  const editor = detailAudioEditor;
  const gesture = editor?.gesture;
  if (!gesture) return;
  editor.gesture = null;
  if (gesture.mode === "trim" || gesture.mode === "move" || gesture.mode === "copy" || (gesture.mode === "volume" && gesture.inside)) {
    refreshDetailTimeline(editor);
  } else if (gesture.mode === "pending") {
    seekDetailAudioTime(gesture.time);
  } else if (gesture.mode === "select" && editor.selection && editor.selection.end < editor.selection.start) {
    editor.selection = { ...editor.selection, start: editor.selection.end, end: editor.selection.start };
  }
  if (gesture.mode === "select" && !detailAudioSelectionRange()) editor.selection = null;
  if (!editor.selection && gesture.mode !== "select") {
    editor.selectedClipIds = [...(gesture.copyIds || (gesture.trimIds.length ? gesture.trimIds : gesture.moveIds))];
  }
  recordDetailAudioHistory(editor, gesture.historyBefore);
  syncDetailAudioPreview();
  drawDetailAudioEditor();
}

function detailAudioTargetClips() {
  const editor = detailAudioEditor;
  const audio = editor.audioClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1));
  const video = editor.videoClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1));
  if (editor.target === "audio") return { audio, video: [] };
  if (editor.target === "video") return { audio: [], video };
  return { audio, video };
}

function clipIntersects(clip, start, end) {
  return clip.start < end && clip.start + clip.duration > start;
}

function beginDetailAudioCopy(gesture) {
  const editor = detailAudioEditor;
  const range = { start: Math.min(gesture.time, gesture.time), end: Math.max(gesture.time, gesture.time) };
  const selection = detailAudioSelectionRange() || range;
  const selected = new Set(gesture.moveIds || []);
  const copySelected = (clips) => clips.filter(clip => selected.has(clip.id)).map(clip => ({
    ...clip, id: detailAudioClipId(), preview: null,
  }));
  const copies = selected.size
    ? { audio: copySelected(editor.audioClips), video: copySelected(editor.videoClips) }
    : sliceDetailClips(editor.audioClips, editor.videoClips, selection.start, selection.end);
  const groups = new Map();
  [...copies.audio, ...copies.video].forEach((clip) => {
    if (!clip.group) return;
    if (!groups.has(clip.group)) groups.set(clip.group, detailAudioClipId());
    clip.group = groups.get(clip.group);
  });
  assignFreshDetailVIndexes(editor, [...copies.audio, ...copies.video]);
  copies.audio.forEach((clip) => editor.audioClips.push(clip));
  copies.video.forEach((clip) => editor.videoClips.push(clip));
  gesture.copyIds = new Set([...copies.audio, ...copies.video].map((clip) => clip.id));
}

function sliceDetailClips(audioClips, videoClips, start, end) {
  const targets = detailAudioTargetClips();
  const sliceOne = (clip) => {
    const from = Math.max(clip.start, start);
    const to = Math.min(clip.start + clip.duration, end);
    if (to - from < 0.04) return null;
    return {
      ...clip,
      id: detailAudioClipId(),
      start: from,
      inPoint: clip.inPoint + (from - clip.start),
      duration: to - from,
      preview: null,
    };
  };
  return {
    audio: audioClips.filter(clip => targets.audio.includes(clip)).map(sliceOne).filter(Boolean),
    video: videoClips.filter(clip => targets.video.includes(clip)).map(sliceOne).filter(Boolean),
  };
}

function editorUsesAudio(targets, audioClips) {
  return targets.audio === audioClips;
}

function applyDetailAudioShift(gesture, seconds) {
  const editor = detailAudioEditor;
  if (!gesture.bases) gesture.bases = detailAudioMoveBases(gesture);
  const earliest = Math.min(...gesture.bases.values(), gesture.rangeBase?.start ?? Infinity);
  const delta = Math.max(-earliest, snapDetailAudioDelta(gesture.bases, seconds));
  [...editor.audioClips, ...editor.videoClips].forEach((clip) => {
    if (!gesture.bases.has(clip.id)) return;
    const base = gesture.bases.get(clip.id);
    clip.start = Math.max(0, base + delta);
  });
  if (gesture.rangeBase && editor.selection) {
    editor.selection.start = gesture.rangeBase.start + delta;
    editor.selection.end = gesture.rangeBase.end + delta;
  }
  drawDetailAudioEditor();
}

function detailAudioMoveBases(gesture) {
  const editor = detailAudioEditor;
  const bases = new Map();
  if (gesture.moveIds?.length && gesture.mode === "move") {
    gesture.moveIds.forEach((id) => {
      const clip = [...editor.audioClips, ...editor.videoClips].find((item) => item.id === id);
      if (clip) bases.set(id, clip.start);
    });
    return bases;
  }
  if (gesture.mode === "copy") {
    gesture.copyIds?.forEach((id) => {
      const clip = [...editor.audioClips, ...editor.videoClips].find((item) => item.id === id);
      if (clip) bases.set(id, clip.start);
    });
    return bases;
  }
  const range = detailAudioSelectionRange();
  const add = (clips) => clips.forEach((clip) => {
    if (range && clipIntersects(clip, range.start, range.end)) bases.set(clip.id, clip.start);
  });
  if (editor.target !== "video") add(gesture.audio.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  if (editor.target !== "audio") add(gesture.video.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  return bases;
}

function snapDetailAudioDelta(bases, delta) {
  const editor = detailAudioEditor;
  if (!editor.magnetic) return delta;
  const width = Math.max(editor.canvas.getBoundingClientRect().width, 1);
  const threshold = Math.max(0.05, 10 / detailAudioViewport(editor, width).pixelsPerSecond);
  const points = [0];
  editor.videoClips.forEach((clip) => {
    if (bases.has(clip.id)) return;
    points.push(clip.start, clip.start + clip.duration);
  });
  let best = delta;
  let bestDistance = threshold;
  const movingVideo = editor.videoClips.filter(clip => bases.has(clip.id));
  bases.forEach((start, id) => {
    const clip = [...editor.audioClips, ...editor.videoClips].find((item) => item.id === id);
    if (!clip) return;
    if (movingVideo.length && !movingVideo.includes(clip)) return;
    [start + delta, start + clip.duration + delta].forEach((edge) => {
      points.forEach((point) => {
        const distance = Math.abs(edge - point);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = delta + (point - edge);
        }
      });
    });
  });
  return best;
}

function handleDetailAudioKey(event) {
  const editor = detailAudioEditor;
  if (!editor || editor.panel.querySelector("dialog[open]")) return;
  const typing = event.target?.closest("textarea, [contenteditable='true'], input:not([type='range']):not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit'])");
  if ((event.code === "Space" || event.key === " ") && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) {
      if (editor.running) { stopDetailTimeline(editor); syncDetailAudioPreview(); }
      else startDetailTimeline(editor);
    }
    return;
  }
  if (event.target?.closest("input, textarea, [contenteditable='true']")) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "z") {
    event.preventDefault();
    event.stopPropagation();
    restoreDetailAudioHistory(event.shiftKey);
  } else if ((event.ctrlKey || event.metaKey) && key === "c") {
    event.preventDefault();
    copyDetailAudioSelection(false);
  } else if ((event.ctrlKey || event.metaKey) && key === "x") {
    event.preventDefault();
    copyDetailAudioSelection(true);
  } else if ((event.ctrlKey || event.metaKey) && key === "v") {
    event.preventDefault();
    pasteDetailAudioClipboard();
  } else if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    deleteDetailAudioSelection();
  } else if (event.key === "Escape") {
    editor.selection = null;
    editor.trimFocus = null;
    editor.selectedClipIds = [];
    drawDetailAudioEditor();
  }
}

function copyDetailAudioSelection(remove) {
  const range = detailAudioSelectionRange();
  const editor = detailAudioEditor;
  if (!editor) return;
  let copies;
  let start;
  if (range) {
    copies = sliceDetailClips(editor.audioClips, editor.videoClips, range.start, range.end);
    start = range.start;
  } else if (editor.target === "audio") {
    const selected = new Set(editor.selectedClipIds || []);
    const audio = editor.audioClips.filter(clip => selected.has(clip.id));
    if (!audio.length) return;
    copies = { audio: audio.map(clip => ({ ...clip, id: detailAudioClipId(), preview: null })), video: [] };
    start = Math.min(...audio.map(clip => clip.start));
  } else return;
  editor.clipboard = {
    audio: copies.audio,
    video: copies.video,
    start,
  };
  if (remove) deleteDetailAudioSelection();
}

function pasteDetailAudioClipboard() {
  const editor = detailAudioEditor;
  const clipboard = editor?.clipboard;
  if (!clipboard) return;
  const historyBefore = captureDetailAudioHistory(editor);
  const at = detailAudioNow();
  const groups = new Map();
  const regroup = (group) => {
    if (!group) return "";
    if (!groups.has(group)) groups.set(group, detailAudioClipId());
    return groups.get(group);
  };
  let nextLabel = nextDetailVIndex(editor);
  const labels = new Map();
  const labelFor = (clip) => {
    const key = clip.group || `v${clip.vIndex || clip.id}`;
    if (!labels.has(key)) {
      labels.set(key, nextLabel);
      nextLabel += 1;
    }
    return labels.get(key);
  };
  clipboard.audio.forEach((clip) => {
    const copy = { ...clip, trackId: editor.activeAudioTrack || 1, id: detailAudioClipId(), preview: null, vIndex: labelFor(clip), group: regroup(clip.group), start: Math.max(0, clip.start - clipboard.start + at) };
    editor.audioClips.push(copy);
  });
  clipboard.video.forEach((clip) => {
    const copy = { ...clip, trackId: editor.activeAudioTrack || 1, id: detailAudioClipId(), vIndex: labelFor(clip), group: regroup(clip.group), start: Math.max(0, clip.start - clipboard.start + at) };
    editor.videoClips.push(copy);
  });
  refreshDetailTimeline(editor);
  recordDetailAudioHistory(editor, historyBefore);
  syncDetailAudioPreview();
  drawDetailAudioEditor();
}

function deleteDetailAudioSelection() {
  const range = detailAudioSelectionRange();
  const editor = detailAudioEditor;
  if (!editor || editor.gesture || editor.saving) return;
  const selected = new Set(editor.selectedClipIds);
  if (!range && !selected.size) return;
  const historyBefore = captureDetailAudioHistory(editor);
  editor.previewNodes.forEach(node => node.element.pause());
  if (range) {
    if (editor.target !== "video") editor.audioClips = editor.audioClips.flatMap(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1) ? removeDetailClipRange([clip], range.start, range.end) : [clip]);
    if (editor.target !== "audio") editor.videoClips = editor.videoClips.flatMap(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1) ? removeDetailClipRange([clip], range.start, range.end) : [clip]);
  } else {
    if (editor.target !== "video") editor.audioClips = editor.audioClips.filter(clip => !selected.has(clip.id));
    if (editor.target !== "audio") editor.videoClips = editor.videoClips.filter(clip => !selected.has(clip.id));
  }
  editor.selection = null;
  editor.trimFocus = null;
  editor.selectedClipIds = [];
  refreshDetailTimeline(editor);
  recordDetailAudioHistory(editor, historyBefore);
  syncDetailAudioPreview();
  drawDetailAudioEditor();
}

function removeDetailClipRange(clips, start, end) {
  const next = [];
  clips.forEach((clip) => {
    const clipEnd = clip.start + clip.duration;
    if (clipEnd <= start || clip.start >= end) {
      next.push(clip);
      return;
    }
    if (clip.start < start) next.push({ ...clip, duration: start - clip.start });
    if (clipEnd > end) {
      next.push({
        ...clip,
        id: detailAudioClipId(),
        preview: null,
        start: end,
        inPoint: clip.inPoint + (end - clip.start),
        duration: clipEnd - end,
      });
    }
  });
  return next;
}

async function addDetailAudioFromDialog() {
  const editor = detailAudioEditor;
  if (!editor) return;
  const destination = await chooseDetailAudioAttachmentTrack(editor);
  if (!destination || detailAudioEditor !== editor) return;
  const selected = await detailAudioNative().pickAudioFiles();
  if (!selected || selected.cancelled) return;
  if (detailAudioEditor !== editor) return;
  const trackId = destination === "new" ? addDetailAudioTrack(editor) : 1;
  await addDetailAudioPaths(selected.paths, detailAudioNow(), {trackId});
}

function chooseDetailAudioAttachmentTrack(editor) {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "audio_edit_track_dialog";
    dialog.innerHTML = `<p>Where would you like to add the file?</p><div><button type="button" data-destination="original">Original Track</button><button type="button" data-destination="new">New Track</button><button type="button" data-destination="cancel">Cancel</button></div>`;
    editor.panel.append(dialog);
    let result = null;
    dialog.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
      result = button.dataset.destination === "cancel" ? null : button.dataset.destination;
      dialog.close();
    }));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); }, {once:true});
    dialog.showModal();
  });
}

async function addDetailAudioFromMedia(raw, time, trackId = 1) {
  const payload = JSON.parse(raw);
  const info = await detailAudioNative().audioPeaks(payload);
  if (!info?.path) throw new Error("파일을 찾지 못했습니다.");
  if (!info.hasAudio && !detailAudioIsVideo(info.path)) throw new Error("이 영상에는 오디오가 없습니다.");
  await addDetailAudioPaths([info.path], time, { mediaUrl: payload.url || "", trackId });
}

document.addEventListener("dragstart", (event) => {
  const thumb = event.target?.closest?.(".i_detail_thumb_video, .b_detail_thumb_video");
  if (!thumb || thumb.dataset.buildJobId || !event.dataTransfer) return;
  const prefix = thumb.classList.contains("i_detail_thumb") ? "i" : "b";
  let post = selectedLibraryPost();
  if (post?.is_job_post) post = post.base_post;
  const item = (post?.items || []).find((entry) => mediaItemKey(entry) === thumb.dataset.libraryItemId);
  if (!item || detailItemType(item) !== "video") return;
  const url = detailMediaUrlForItem(prefix, item, post);
  if (!url) return;
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData("application/x-gc-detail-attach", JSON.stringify({
    provider: prefix === "i" ? "imagine" : "build",
    url,
  }));
});

async function addDetailAudioPaths(paths, time, options = {}) {
  const editor = detailAudioEditor;
  if (!editor) return;
  const trackId = options.trackId || editor.activeAudioTrack || 1;
  editor.activeAudioTrack = trackId;
  editor.target = paths.some(detailAudioIsVideo) ? "both" : "audio";
  let cursor = Math.max(0, time);
  for (const filePath of paths) {
    const info = await detailAudioNative().localAudioPeaks({ path: filePath });
    const file = await detailAudioNative().readAudioFile({ path: filePath, includeVideo: !options.mediaUrl });
    if (detailAudioEditor !== editor) return;
    const hasAudio = info.hasAudio !== false && file.hasAudio !== false;
    let blobUrl = "";
    if (hasAudio && file.bytes) {
      const bytes = detailAudioBytes(file.bytes);
      if (bytes.length) {
        blobUrl = URL.createObjectURL(new Blob([bytes], { type: file.mime || "audio/mpeg" }));
        editor.blobUrls.push(blobUrl);
      }
    }
    let mediaUrl = options.mediaUrl || "";
    if (!mediaUrl && file.videoBytes) {
      const videoBytes = detailAudioBytes(file.videoBytes);
      if (videoBytes.length) {
        mediaUrl = URL.createObjectURL(new Blob([videoBytes], { type: file.videoMime || "video/mp4" }));
        editor.blobUrls.push(mediaUrl);
      }
    }
    cursor = placeDetailAttachment(editor, {
      path: file.path || info.path || filePath,
      duration: Number(info.duration) || 0,
      fps: Number(info.fps) || 0,
      frameCount: info.frameCount,
      peaks: info.peaks || [],
      hasAudio: Boolean(blobUrl),
      trackId,
    }, blobUrl, cursor, mediaUrl);
  }
  refreshDetailTimeline(editor);
  syncDetailAudioPreview();
  drawDetailAudioEditor();
}

function detailAudioNow() {
  const editor = detailAudioEditor;
  if (!editor) return 0;
  if (detailTimelineCustom(editor)) return editor.time || 0;
  return editor.video.currentTime || 0;
}

function seekDetailAudioTime(time) {
  const editor = detailAudioEditor;
  if (!editor) return;
  const next = Math.max(0, time);
  editor.time = Math.min(detailPlayEnd(editor), next);
  editor.holdClock = false;
  if (detailTimelineCustom(editor)) {
    presentDetailTimeline(editor, editor.running);
    syncDetailAudioPreview();
    drawDetailAudioEditor();
    paintDetailTimelineChrome(editor);
    return;
  }
  const media = editor.video.duration || 0;
  editor.video.currentTime = media ? Math.min(media, editor.time) : editor.time;
}

function detailAudioBytes(value) {
  if (!value) return new Uint8Array();
  if (value instanceof Uint8Array) return value;
  return new Uint8Array(value.data || value);
}

function detailAudioIsVideo(filePath) {
  return /\.(mp4|mov|m4v|mkv|webm|avi)(\?|$)/i.test(String(filePath || ""));
}

function placeDetailAttachment(editor, file, blobUrl, time, mediaUrl) {
  const length = Number(file.duration) || 0;
  if (length < 0.04) return time;
  const isVideo = detailAudioIsVideo(file.path);
  const trackId = file.trackId || 1;
  if (!file.hasAudio && !isVideo) return time;
  const historyBefore = captureDetailAudioHistory(editor);
  const trackClips = editor.audioClips.filter(clip => detailAudioTrackId(clip) === trackId);
  const end = [...trackClips, ...editor.videoClips.filter(clip => detailAudioTrackId(clip) === trackId)].reduce((value, clip) => Math.max(value, clip.start + clip.duration), 0);
  const start = end > 0 ? end + 2 : 0;
  const vIndex = nextDetailVIndex(editor);
  const group = detailAudioClipId();
  if (file.hasAudio && blobUrl) {
    const clip = makeDetailAudioClip(file.path, start, length, file.peaks, length);
    clip.blobUrl = blobUrl;
    clip.group = group;
    clip.vIndex = vIndex;
    clip.trackId = trackId;
    editor.audioClips.push(clip);
  }
  if (isVideo) {
    const clip = makeDetailVideoClip(start, 0, length, file.path, length);
    clip.group = group;
    clip.trackId = trackId;
    clip.mediaUrl = mediaUrl || "";
    clip.fps = Number(file.fps) || 0;
    clip.frameCount = file.frameCount;
    clip.vIndex = vIndex;
    editor.videoClips.push(clip);
  }
  refreshDetailTimeline(editor);
  recordDetailAudioHistory(editor, historyBefore);
  return start + length;
}

function detailClipEnd(editor) {
  let end = 0;
  [...editor.audioClips, ...editor.videoClips].forEach((clip) => {
    end = Math.max(end, clip.start + clip.duration);
  });
  return end;
}

function detailPlayEnd(editor) {
  return Math.max(0.04, ...editor.videoClips.map(clip => clip.start + clip.duration));
}

function nextDetailVIndex(editor) {
  let max = 0;
  [...editor.audioClips, ...editor.videoClips].forEach((clip) => {
    max = Math.max(max, Number(clip.vIndex) || 0);
  });
  return max + 1;
}

function assignFreshDetailVIndexes(editor, clips) {
  let next = nextDetailVIndex(editor);
  const labels = new Map();
  clips.forEach((clip) => {
    const key = clip.group || `v${clip.vIndex || clip.id}`;
    if (!labels.has(key)) {
      labels.set(key, next);
      next += 1;
    }
    clip.vIndex = labels.get(key);
  });
}

function refreshDetailTimeline(editor) {
  const end = Math.max(0.04, detailClipEnd(editor));
  editor.duration = Math.max(editor.duration || 0, end);
  if (detailTimelineCustom(editor)) engageDetailTimeline(editor);
}

function detailTimelineCustom(editor) {
  return Boolean(editor);
}

function detailTimelineRate(editor) {
  const value = Number(editor.player.querySelector(".video-rate")?.value || 1);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function detailVideoClipAt(editor, time) {
  for (let index = editor.videoClips.length - 1; index >= 0; index -= 1) {
    const clip = editor.videoClips[index];
    if (time >= clip.start && time < clip.start + clip.duration) return clip;
  }
  return null;
}

function engageDetailTimeline(editor) {
  if (!editor.controlsBound) {
    if (editor.previousLoop == null) editor.previousLoop = editor.video.loop;
    editor.video.loop = false;
    editor.onPlayClick = (event) => {
      if (detailAudioEditor !== editor || !detailTimelineCustom(editor)) return;
      if (!event.target.closest(".video-play")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (editor.running) stopDetailTimeline(editor);
      else startDetailTimeline(editor);
    };
    editor.onSeek = (event) => {
      if (detailAudioEditor !== editor || !detailTimelineCustom(editor)) return;
      event.stopImmediatePropagation();
      const seek = editor.player.querySelector(".video-seek");
      seekDetailAudioTime((Number(seek?.value) || 0) / 1000 * detailPlayEnd(editor));
    };
    editor.player.addEventListener("click", editor.onPlayClick, true);
    const seek = editor.player.querySelector(".video-seek");
    seek?.addEventListener("input", editor.onSeek, true);
    seek?.addEventListener("change", editor.onSeek, true);
    editor.controlsBound = true;
  }
  if (!editor.running && !editor.video.paused) {
    editor.time = editor.video.currentTime || editor.time || 0;
    startDetailTimeline(editor);
    return;
  }
  presentDetailTimeline(editor, editor.running);
}

function startDetailTimeline(editor) {
  const atEnd = (time) => time >= detailPlayEnd(editor) - 0.000001;
  if (atEnd(editor.time || 0)) editor.time = 0;
  editor.running = true;
  editor.video.loop = false;
  cancelAnimationFrame(editor.frame || 0);
  editor.lastTick = performance.now();
  presentDetailTimeline(editor, true);
  const loop = (now) => {
    if (detailAudioEditor !== editor || !editor.running) return;
    const playEnd = detailPlayEnd(editor);
    const clip = editor.activeClip;
    const element = clip ? editor.shownPicture : null;
    const rate = detailTimelineRate(editor);
    if (editor.pendingPicture) {
      presentDetailTimeline(editor, true);
    } else if (clip && element && element.readyState < 2) {
      element.play().catch(() => {});
    } else if (clip && element && (element.ended || element.currentTime - clip.inPoint >= clip.duration - 0.000001)) {
      editor.time = clip.start + clip.duration + 0.000001;
      if (editor.time >= playEnd - 0.000001) editor.time = 0;
      presentDetailTimeline(editor, true);
    } else if (!clip || !element || element.paused) {
      const delta = Math.min(0.1, (now - editor.lastTick) / 1000) * rate;
      editor.time += delta;
      if (editor.time >= playEnd) editor.time = 0;
      presentDetailTimeline(editor, true);
    } else {
      const local = element.currentTime - clip.inPoint;
      if (local >= clip.duration - 0.000001 || element.ended) {
        editor.time = clip.start + clip.duration + 0.000001;
        if (editor.time >= playEnd - 0.000001) editor.time = 0;
        presentDetailTimeline(editor, true);
      } else if (local >= 0) editor.time = clip.start + local;
    }
    editor.lastTick = now;
    syncDetailAudioPreview();
    drawDetailAudioEditor();
    paintDetailTimelineChrome(editor);
    editor.frame = requestAnimationFrame(loop);
  };
  editor.frame = requestAnimationFrame(loop);
  paintDetailTimelineChrome(editor);
}

function stopDetailTimeline(editor) {
  editor.running = false;
  cancelAnimationFrame(editor.frame || 0);
  editor.video.pause();
  editor.picture?.pause();
  editor.sparePicture?.pause();
  editor.previewNodes?.forEach(node => node.element.pause());
  paintDetailTimelineChrome(editor);
}

function prepareDetailPicture(element, url, local) {
  if (url && element.dataset.src !== url) {
    element.pause();
    element.dataset.src = url;
    element.src = url;
  }
  if (element.error) return false;
  if (element.readyState < 1) return false;
  if (Math.abs((element.currentTime || 0) - local) > 0.001) {
    try { element.currentTime = local; } catch (error) { return false; }
  }
  return !element.seeking && element.readyState >= 2;
}

function prewarmDetailPicture(editor, clip, element) {
  const end = clip.start + clip.duration;
  const next = detailVideoClipAt(editor, end + 1e-8);
  if (!next || next === clip || Math.abs(next.start - end) >= 1e-7) return;
  if (next.source === "original") {
    if (element !== editor.video) prepareDetailPicture(editor.video, "", next.inPoint);
  } else if (next.mediaUrl) {
    const idle = element === editor.picture ? editor.sparePicture : editor.picture;
    prepareDetailPicture(idle, next.mediaUrl, next.inPoint);
  }
}

function presentDetailTimeline(editor, playing) {
  const time = Math.max(0, Math.min(editor.time || 0, Math.max(detailPlayEnd(editor) - 0.000001, 0)));
  editor.time = time;
  const focused = !playing && focusedDetailTrim(editor);
  const clip = focused && time >= focused.start && time < focused.start + focused.duration
    ? focused : detailVideoClipAt(editor, time);
  const external = Boolean(clip && clip.source && clip.source !== "original");
  const pictures = [editor.picture, editor.sparePicture];
  const previous = editor.shownPicture;
  editor.pendingPicture = false;
  if (!clip || (external && !clip.mediaUrl)) {
    for (const element of pictures) {
      element.pause();
      element.classList.remove("is-shown");
    }
    editor.video.pause();
    editor.video.classList.add("audio_edit_source_hidden");
    if (editor.black) editor.black.hidden = false;
    editor.activeClip = null;
    editor.shownPicture = null;
    return;
  }
  const local = clip.inPoint + time - clip.start;
  const element = external
    ? (pictures.find(candidate => candidate.dataset.src === clip.mediaUrl && !candidate.error)
      || pictures.find(candidate => candidate !== previous))
    : editor.video;
  const switching = editor.activeClip !== clip || previous !== element;
  if (switching || !playing || Math.abs(element.currentTime - local) > 0.18) {
    if (!prepareDetailPicture(element, external ? clip.mediaUrl : "", local)) {
      previous?.pause();
      editor.pendingPicture = !element.error;
      if (editor.pendingPicture) return;
      editor.activeClip = null;
      editor.shownPicture = null;
      for (const picture of pictures) picture.classList.remove("is-shown");
      editor.video.classList.add("audio_edit_source_hidden");
      if (editor.black) editor.black.hidden = false;
      return;
    }
  }
  for (const picture of pictures) picture.classList.toggle("is-shown", picture === element);
  editor.video.classList.toggle("audio_edit_source_hidden", external);
  if (editor.black) editor.black.hidden = true;
  if (previous !== element) previous?.pause();
  editor.activeClip = clip;
  editor.shownPicture = element;
  element.loop = false;
  element.playbackRate = detailTimelineRate(editor);
  if (playing) element.play().catch(() => {});
  else element.pause();
  prewarmDetailPicture(editor, clip, element);
}

function paintDetailTimelineChrome(editor) {
  if (!editor || !detailTimelineCustom(editor)) return;
  const current = editor.player.querySelector("[data-current]");
  const duration = editor.player.querySelector("[data-duration]");
  const seek = editor.player.querySelector(".video-seek");
  const play = editor.player.querySelector(".video-play");
  if (current && typeof formatVideoTime === "function") current.textContent = formatVideoTime(editor.time || 0);
  if (duration && typeof formatVideoTime === "function") duration.textContent = formatVideoTime(detailPlayEnd(editor));
  if (seek) {
    const ratio = Math.max(0, Math.min(1, (editor.time || 0) / detailPlayEnd(editor)));
    if (document.activeElement !== seek) seek.value = String(Math.round(ratio * 1000));
    seek.style.setProperty("--range-progress", `${ratio * 100}%`);
  }
  if (typeof setDetailVideoButtonIcon === "function") {
    setDetailVideoButtonIcon(play, editor.running ? "pause" : "play", editor.running ? "Pause" : "Play");
  }
}

function snapDetailAudioTime(time, ignoreIds = null) {
  const editor = detailAudioEditor;
  if (!editor?.magnetic) return Math.max(0, time);
  const width = Math.max(editor.canvas.getBoundingClientRect().width, 1);
  const threshold = Math.max(0.05, 10 / detailAudioViewport(editor, width).pixelsPerSecond);
  const points = [0];
  editor.videoClips.forEach((clip) => {
    if (ignoreIds?.has(clip.id)) return;
    points.push(clip.start, clip.start + clip.duration);
  });
  let best = Math.max(0, time);
  let bestDistance = threshold;
  points.forEach((point) => {
    const distance = Math.abs(time - point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  });
  return Math.max(0, best);
}

function detailAudioGuides(editor, viewport) {
  const guides = [];
  const seen = new Set();
  const add = (clip) => {
    const key = `${clip.group || clip.id}:${clip.start.toFixed(3)}:${clip.duration.toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    guides.push({
      clip,
      left: viewport.toX(clip.start),
      span: Math.max(1, clip.duration * viewport.pixelsPerSecond),
    });
  };
  editor.audioClips.forEach(add);
  editor.videoClips.forEach((clip) => {
    const paired = clip.group && editor.audioClips.some((item) => item.group === clip.group);
    const sameOriginal = (!clip.source || clip.source === "original")
      && editor.audioClips.some((item) => item.source === "original" && Math.abs(item.start - clip.start) < 0.04 && Math.abs(item.duration - clip.duration) < 0.04);
    if (!paired && !sameOriginal) add(clip);
  });
  return guides;
}

function detailEditableAudioGuides(editor, viewport) {
  return detailAudioGuides({
    ...editor,
    audioClips: editor.target === "video" ? [] : editor.audioClips,
    videoClips: editor.target === "audio" ? [] : editor.videoClips,
  }, viewport);
}

function detailAudioHandleRects(guide, height) {
  const handleW = 6;
  const handleH = 14;
  const y = Math.max(0, (height - handleH) / 2);
  const leftX = guide.left + 1;
  const rightX = Math.max(leftX + handleW + 2, guide.left + guide.span - 1 - handleW);
  return [
    { edge: "start", x: leftX, y, w: handleW, h: handleH, clip: guide.clip },
    { edge: "end", x: rightX, y, w: handleW, h: handleH, clip: guide.clip },
  ];
}

function detailAudioHandleAt(event) {
  const editor = detailAudioEditor;
  if (!editor?.canvas) return null;
  const rect = editor.canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const viewport = detailAudioViewport(editor, rect.width);
  const trackId = detailAudioTrackAt(event);
  const rowHeight = rect.height / detailAudioTracks(editor).length;
  const y = event.clientY - rect.top - detailAudioTracks(editor).indexOf(trackId) * rowHeight;
  const range = trackId === (editor.activeAudioTrack || 1) ? detailAudioSelectionRange() : null;
  const rangeHandles = range ? detailAudioHandleRects({
    left: viewport.toX(range.start),
    span: (range.end - range.start) * viewport.pixelsPerSecond,
  }, rowHeight).map(handle => ({ ...handle, selection: true })) : [];
  const selected = editor.selection?.materialized ? new Set(editor.selection.clipIds) : new Set();
  const view = {...editor, audioClips:editor.audioClips.filter(clip => detailAudioTrackId(clip) === trackId), videoClips:editor.videoClips.filter(clip => detailAudioTrackId(clip) === trackId)};
  const handles = [...rangeHandles, ...detailEditableAudioGuides(view, viewport)
    .filter(guide => !selected.has(guide.clip.id))
    .flatMap((guide) => detailAudioHandleRects(guide, rowHeight))];
  return handles.find((handle) => x >= handle.x - 4 && x <= handle.x + handle.w + 4 && y >= handle.y - 4 && y <= handle.y + handle.h + 4) || null;
}

function detailAudioClipAtTime(time, trackId = detailAudioEditor?.activeAudioTrack || 1) {
  const editor = detailAudioEditor;
  if (!editor) return null;
  const clips = [];
  if (editor.target !== "video") clips.push(...editor.audioClips.filter(clip => detailAudioTrackId(clip) === trackId));
  if (editor.target !== "audio") clips.push(...editor.videoClips.filter(clip => detailAudioTrackId(clip) === trackId));
  for (let index = clips.length - 1; index >= 0; index -= 1) {
    const clip = clips[index];
    if (time >= clip.start && time < clip.start + clip.duration) return clip;
  }
  return null;
}

function detailAudioEdgeAt(time) {
  const editor = detailAudioEditor;
  if (!editor?.duration) return null;
  const width = Math.max(editor.canvas.getBoundingClientRect().width, 1);
  const threshold = Math.max(0.05, 8 / detailAudioViewport(editor, width).pixelsPerSecond);
  const clips = [];
  if (editor.target !== "video") clips.push(...editor.audioClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  if (editor.target !== "audio") clips.push(...editor.videoClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  let best = null;
  let bestDistance = threshold;
  clips.forEach((clip) => {
    [[clip.start, "start"], [clip.start + clip.duration, "end"]].forEach(([edge, name]) => {
      const distance = Math.abs(time - edge);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { clip, edge: name };
      }
    });
  });
  return best;
}

function detailAudioTrimIds(clip) {
  const editor = detailAudioEditor;
  if (editor.target === "audio") {
    return editor.audioClips.some(item => item.id === clip.id && detailAudioTrackId(item) === (editor.activeAudioTrack || 1)) ? [clip.id] : [];
  }
  const allowed = [];
  if (editor.target !== "video") allowed.push(...editor.audioClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  if (editor.target !== "audio") allowed.push(...editor.videoClips.filter(clip => detailAudioTrackId(clip) === (editor.activeAudioTrack || 1)));
  if (!allowed.some((item) => item.id === clip.id) && !(clip.group && allowed.some((item) => item.group === clip.group))) return [];
  if (!clip.group) return [clip.id];
  return allowed.filter((item) => item.group === clip.group).map((item) => item.id);
}

function detailAudioTrimBases(clip) {
  const ids = new Set(detailAudioTrimIds(clip));
  const bases = new Map();
  [...detailAudioEditor.audioClips, ...detailAudioEditor.videoClips].forEach((item) => {
    if (!ids.has(item.id)) return;
    bases.set(item.id, { start: item.start, inPoint: item.inPoint, duration: item.duration });
  });
  return bases;
}

function focusedDetailTrim(editor) {
  const focus = editor.trimFocus;
  if (!focus || editor.target === "audio" || !editor.selectedClipIds.includes(focus.id)) return null;
  return editor.videoClips.find(c => c.id === focus.id && detailAudioTrackId(c) === (editor.activeAudioTrack || 1));
}

function detailTrimFps(editor, clip) {
  return Number(clip.fps) || Number(editor.info?.fps) || 24;
}

function previewDetailTrim(editor, clip, edge) {
  // Seek inside the retained frame, never into the adjacent clip.
  const half = Math.min(clip.duration / 2, 0.5 / detailTrimFps(editor, clip));
  const boundary = clip.start + (edge === "end" ? clip.duration : 0);
  const view = detailAudioViewport(editor, editor.canvas.getBoundingClientRect().width);
  if (boundary < view.start || boundary > view.start + view.span) {
    editor.timelineStart = Math.max(0, boundary - view.span / 2);
  }
  seekDetailAudioTime(boundary + (edge === "end" ? -half : half));
}

function handleDetailTrimKey(event) {
  const editor = detailAudioEditor;
  if (!editor || editor.gesture || editor.saving || event.defaultPrevented || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key) ||
      event.target?.closest?.("input, textarea, select, [contenteditable=true], dialog") || editor.panel.querySelector("dialog[open]")) return;
  const clip = focusedDetailTrim(editor);
  if (!clip) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (editor.running) stopDetailTimeline(editor);
  const before = captureDetailAudioHistory(editor);
  const steps = (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 5 : 1);
  applyDetailAudioTrim({
    trimIds: detailAudioTrimIds(clip), trimBases: detailAudioTrimBases(clip),
    trimEdge: editor.trimFocus.edge, steps,
  }, null);
  recordDetailAudioHistory(editor, before);
  drawDetailAudioEditor();
}

function applyDetailAudioTrim(gesture, time) {
  const editor = detailAudioEditor;
  const ids = new Set(gesture.trimIds);
  const video = editor.videoClips.find(c => ids.has(c.id) && gesture.trimBases.has(c.id));
  if (video) {
    const fps = detailTrimFps(editor, video);
    const base = gesture.trimBases.get(video.id);
    const front = gesture.trimEdge === "start";
    const source = base.inPoint + (front ? 0 : base.duration);
    const offset = base.start - base.inPoint;
    const media = video.mediaDuration || base.inPoint + base.duration;
    const total = video.frameCount || Math.round(media * fps);
    const toFrame = t => Math.min(total, Math.ceil(t * fps - 1e-7));
    const frame = gesture.steps != null
      ? toFrame(source) + gesture.steps
      : Math.round((snapDetailAudioTime(time, ids) - offset) * fps);
    const min = front ? Math.max(0, Math.ceil(-offset * fps - 1e-7)) : toFrame(base.inPoint) + 1;
    const max = front ? toFrame(base.inPoint + base.duration) - 1 : total;
    if (min > max) return;
    const next = Math.max(min, Math.min(max, frame));
    const boundary = next === total ? media : next / fps;
    const delta = next === toFrame(source) ? 0 : boundary - source;
    for (const item of [...editor.videoClips, ...editor.audioClips]) {
      const original = gesture.trimBases.get(item.id);
      if (!ids.has(item.id) || !original) continue;
      // A paired audio track may already have been trimmed independently.
      const limit = item.mediaDuration || original.inPoint + original.duration;
      const minimum = Math.min(original.duration, 1 / fps);
      if (front) {
        const shift = item === video ? delta : Math.max(-original.start, -original.inPoint, Math.min(delta, original.duration - minimum));
        item.start = Math.max(0, original.start + shift);
        item.inPoint = Math.max(0, original.inPoint + shift);
        item.duration = original.duration - shift;
      } else {
        item.duration = item === video ? original.duration + delta
          : Math.max(minimum, Math.min(limit - original.inPoint, original.duration + delta));
      }
    }
    if (gesture.steps != null) editor.duration = Math.max(editor.duration, detailClipEnd(editor));
    previewDetailTrim(editor, video, gesture.trimEdge);
  } else editor.audioClips.forEach((clip) => {
    if (!ids.has(clip.id)) return;
    const base = gesture.trimBases.get(clip.id);
    if (!base) return;
    const media = clip.mediaDuration || (base.inPoint + base.duration);
    if (gesture.trimEdge === "start") {
      let start = snapDetailAudioTime(time, ids);
      start = Math.max(base.start - base.inPoint, Math.min(base.start + base.duration - 0.04, start));
      const delta = start - base.start;
      clip.start = start;
      clip.inPoint = base.inPoint + delta;
      clip.duration = base.duration - delta;
    } else {
      let end = snapDetailAudioTime(time, ids);
      end = Math.max(base.start + 0.04, Math.min(base.start + (media - base.inPoint), end));
      clip.duration = end - base.start;
    }
  });
  if (gesture.inside && editor.selection) {
    const clips = [...editor.audioClips, ...editor.videoClips].filter(clip => ids.has(clip.id));
    if (clips.length) {
      editor.selection.start = Math.min(...clips.map(clip => clip.start));
      editor.selection.end = Math.max(...clips.map(clip => clip.start + clip.duration));
    }
  }
  drawDetailAudioEditor();
}

function detailAudioAmplitude(editor, time, duration) {
  let amplitude = 0;
  editor.audioClips.forEach((clip) => {
    if (time < clip.start || time >= clip.start + clip.duration) return;
    const sourceTime = clip.inPoint + (time - clip.start);
    const ratio = sourceTime / Math.max(clip.mediaDuration || duration, 0.001);
    const peaks = clip.peaks || [];
    if (!peaks.length) return;
    const scaled = Math.min(peaks.length - 1, Math.max(0, ratio * (peaks.length - 1)));
    const index = Math.floor(scaled);
    const next = Math.min(peaks.length - 1, index + 1);
    const mix = scaled - index;
    amplitude += ((peaks[index] || 0) * (1 - mix) + (peaks[next] || 0) * mix) * (clip.gain || 1);
  });
  return amplitude;
}

function smoothDetailAudioSeries(values) {
  let current = values.slice();
  for (let pass = 0; pass < 2; pass += 1) {
    const source = current;
    current = source.map((value, index) => {
      const left = source[Math.max(0, index - 1)];
      const right = source[Math.min(source.length - 1, index + 1)];
      return left * 0.25 + value * 0.5 + right * 0.25;
    });
  }
  return current;
}

function drawDetailAudioWave(context, editor, rect, viewport) {
  editor.audioClips.forEach((clip) => drawDetailAudioClipWave(context, clip, rect, viewport, editor.waveformZoom));
}

function drawDetailAudioClipWave(context, clip, rect, viewport, waveformZoom) {
  if (!clip.peaks?.length || clip.duration <= 0) return;
  const left = viewport.toX(clip.start);
  const width = Math.max(1, clip.duration * viewport.pixelsPerSecond);
  if (left >= rect.width || left + width <= 0) return;
  const step = 3;
  // Keep enough offscreen samples for smoothing at either edge of the view.
  const first = Math.max(0, (Math.floor(-left / step) - 2) * step);
  const lastX = Math.min(width, rect.width - left + 2 * step);
  const samples = [];
  const span = Math.max(0.001, clip.mediaDuration || clip.duration);
  const gain = Math.min(4, Math.max(0, clip.gain ?? 1));
  for (let x = first; x <= lastX; x += step) {
    const local = clip.inPoint + (x / width) * clip.duration;
    const index = Math.min(clip.peaks.length - 1, Math.max(0, Math.floor((local / span) * clip.peaks.length)));
    samples.push(Math.min(1, (clip.peaks[index] || 0) * gain));
  }
  const sampleX = index => left + Math.min(width, first + index * step);
  const smooth = smoothDetailAudioSeries(samples);
  const mid = rect.height / 2;
  const maxHeight = rect.height * 0.42;
  const heightAt = (amplitude) => Math.min(maxHeight, Math.max(0, amplitude * maxHeight * waveformZoom));
  context.beginPath();
  smooth.forEach((amplitude, index) => {
    const x = sampleX(index);
    const y = mid - heightAt(amplitude);
    if (index === 0) {
      context.moveTo(x, y);
      return;
    }
    const previousX = sampleX(index - 1);
    const previousY = mid - heightAt(smooth[index - 1]);
    context.quadraticCurveTo(previousX, previousY, (previousX + x) / 2, (previousY + y) / 2);
  });
  const last = smooth.length - 1;
  context.lineTo(sampleX(last), mid + heightAt(smooth[last] || 0));
  for (let index = last - 1; index >= 0; index -= 1) {
    const x = sampleX(index);
    const y = mid + heightAt(smooth[index]);
    const previousX = sampleX(index + 1);
    const previousY = mid + heightAt(smooth[index + 1]);
    context.quadraticCurveTo(previousX, previousY, (previousX + x) / 2, (previousY + y) / 2);
  }
  context.closePath();
  context.fillStyle = "#c4c4c4";
  context.fill();
  context.fillStyle = "#fff";
  context.fillRect(left, mid - 0.3, width, 0.6);
}

function drawDetailVLabels(context, editor, rect, viewport) {
  const labeled = new Set();
  const draw = (clip) => {
    const index = Number(clip.vIndex) || 0;
    if (!index || labeled.has(index)) return;
    labeled.add(index);
    const left = viewport.toX(clip.start);
    const span = Math.max(1, clip.duration * viewport.pixelsPerSecond);
    context.save();
    context.beginPath();
    context.rect(left, 0, span, rect.height);
    context.clip();
    context.font = "700 11px Inter, ui-sans-serif, system-ui, Segoe UI, sans-serif";
    context.fillStyle = "#fff";
    context.textBaseline = "top";
    context.fillText(`V${index}`, left + 30, 4);
    context.restore();
  };
  editor.audioClips.forEach(draw);
  editor.videoClips.forEach((clip) => {
    if (editor.audioClips.some((item) => item.vIndex === clip.vIndex)) return;
    draw(clip);
  });
}

function drawDetailAudioEditor() {
  const editor = detailAudioEditor;
  if (!editor?.canvas?.isConnected) return;
  const canvas = editor.canvas;
  const tracks = detailAudioTracks(editor);
  canvas.style.height = `${55 * tracks.length}px`;
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const context = canvas.getContext("2d");
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);
  const rowHeight = rect.height / tracks.length;
  editor.panel.querySelector(".audio_edit_shield").style.bottom = `${55 * tracks.length}px`;
  tracks.forEach((trackId, index) => {
    context.save();
    context.translate(0, index * rowHeight);
    context.beginPath();
    context.rect(0, 0, rect.width, rowHeight);
    context.clip();
    drawDetailAudioTrack(context, editor, {width:rect.width, height:rowHeight}, trackId);
    context.fillStyle = "#fff";
    context.font = "700 11px Inter, ui-sans-serif, system-ui, Segoe UI, sans-serif";
    context.textBaseline = "top";
    context.fillText(editor.videoClips.some(clip => detailAudioTrackId(clip) === trackId) ? `V/A${trackId}` : `A${trackId}`, 4, 4);
    context.fillStyle = trackId === (editor.activeAudioTrack || 1) ? "#fff" : "rgba(255,255,255,.5)";
    context.fillRect(0, rowHeight - 1, rect.width, 1);
    context.restore();
  });
  editor.panel.querySelectorAll(".audio_edit_target button[data-target]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.target === editor.target);
  });
  editor.panel.querySelector(".audio_edit_undo").disabled = !editor.undoStack.length || Boolean(editor.gesture) || Boolean(editor.saving);
  editor.panel.querySelector(".audio_edit_redo").disabled = !editor.redoStack.length || Boolean(editor.gesture) || Boolean(editor.saving);
  const time = detailAudioNow();
  const cover = detailVideoClipAt(editor, time);
  if (editor.black && !editor.pendingPicture) editor.black.hidden = Boolean(cover?.mediaUrl || (cover && cover.source === "original")) || !editor.duration;
}

function drawDetailAudioTrack(context, editor, rect, trackId) {
  const view = {...editor, audioClips:editor.audioClips.filter(clip => detailAudioTrackId(clip) === trackId), videoClips:editor.videoClips.filter(clip => detailAudioTrackId(clip) === trackId)};
  const viewport = detailAudioViewport(editor, rect.width);
  const range = trackId === (editor.activeAudioTrack || 1) ? detailAudioSelectionRange() : null;
  const selected = editor.selection?.materialized ? new Set(editor.selection.clipIds) : new Set();
  const guides = detailEditableAudioGuides(view, viewport).filter(guide => !selected.has(guide.clip.id));
  detailAudioGuides(view, viewport).forEach((guide) => {
    context.fillStyle = "rgba(0, 0, 0, 0.55)";
    context.fillRect(guide.left, 0, guide.span, rect.height);
  });
  drawDetailAudioWave(context, view, rect, viewport);
  view.videoClips.forEach((clip) => {
    const x = viewport.toX(clip.start);
    const width = clip.duration * viewport.pixelsPerSecond;
    context.fillStyle = clip.source && clip.source !== "original" ? "rgba(196, 196, 196, 0.9)" : "rgba(255, 255, 255, 0.85)";
    context.fillRect(x, rect.height - 3, Math.max(1, width), 2);
  });
  guides.forEach((guide) => {
    context.fillStyle = "#fff";
    context.fillRect(guide.left, 0, 1, rect.height);
    context.fillRect(guide.left + guide.span - 1, 0, 1, rect.height);
    detailAudioHandleRects(guide, rect.height).forEach((handle) => {
      context.fillRect(handle.x, handle.y, handle.w, handle.h);
    });
  });
  if (range) {
    const left = viewport.toX(range.start);
    const width = (range.end - range.start) * viewport.pixelsPerSecond;
    context.save();
    context.strokeStyle = "#fff";
    context.lineWidth = 1;
    context.setLineDash([2, 3]);
    context.beginPath();
    context.moveTo(left + 0.5, 0);
    context.lineTo(left + 0.5, rect.height);
    context.moveTo(left + width - 0.5, 0);
    context.lineTo(left + width - 0.5, rect.height);
    context.stroke();
    context.restore();
    context.fillStyle = "#fff";
    detailAudioHandleRects({ left, span: width }, rect.height).forEach((handle) => {
      context.fillRect(handle.x, handle.y, handle.w, handle.h);
    });
  }
  const playhead = viewport.toX(detailAudioNow());
  context.fillStyle = "#fff";
  context.fillRect(playhead, 0, 1.5, rect.height);
  drawDetailVLabels(context, view, rect, viewport);
  const focused = focusedDetailTrim(editor);
  if (focused && detailAudioTrackId(focused) === trackId) {
    const guide = {left:viewport.toX(focused.start), span:focused.duration * viewport.pixelsPerSecond};
    const right = editor.trimFocus.edge === "end";
    const handle = detailAudioHandleRects(guide, rect.height)[right ? 1 : 0];
    context.fillStyle = "#ffda44";
    context.fillRect(guide.left + (right ? guide.span - 2 : 0), 0, 2, rect.height);
    context.fillRect(handle.x, handle.y, handle.w, handle.h);
  }
}

function syncDetailAudioPreview() {
  const editor = detailAudioEditor;
  if (!editor) return;
  const time = detailAudioNow();
  syncDetailAudioPicture(editor, time);
  const untouched = !editor.originalAudioUrl && audioTrackUntouched(editor) && videoTrackUntouched(editor);
  editor.video.muted = untouched ? editor.previousMuted : true;
  if (untouched) {
    editor.previewNodes?.forEach((node) => node.element.pause());
    return;
  }
  const context = editor.audioContext || new (window.AudioContext || window.webkitAudioContext)();
  editor.audioContext = context;
  if (context.state === "suspended") context.resume().catch(() => {});
  const activeClips = new Map();
  [...editor.audioClips].reverse().forEach(clip => {
    const trackId = detailAudioTrackId(clip);
    if (!activeClips.has(trackId) && time >= clip.start && time < clip.start + clip.duration) activeClips.set(trackId, clip);
  });
  const playing = detailTimelineCustom(editor) ? editor.running && !editor.pendingPicture : !editor.video.paused;
  editor.audioClips.forEach((clip) => {
    const node = ensureDetailAudioNode(editor, clip, context);
    if (!node) return;
    const local = time - clip.start;
    const active = playing && clip === activeClips.get(detailAudioTrackId(clip));
    node.gain.gain.value = clip.gain || 0;
    if (!active) {
      node.element.pause();
      return;
    }
    const sourceTime = clip.inPoint + local;
    if (node.element.paused) {
      node.element.currentTime = sourceTime;
      node.element.play().catch(() => {});
    } else if (Math.abs(node.element.currentTime - sourceTime) > 0.25) {
      node.element.currentTime = sourceTime;
    }
  });
}

function syncDetailAudioPicture(editor, time) {
  if (detailTimelineCustom(editor)) return;
  const picture = editor.picture;
  if (!picture) return;
  const clip = editor.videoClips.find((item) => item.source && item.source !== "original" && item.mediaUrl && time >= item.start && time < item.start + item.duration);
  if (!clip) {
    picture.classList.remove("is-shown");
    picture.pause();
    editor.video.classList.remove("audio_edit_source_hidden");
    return;
  }
  if (picture.dataset.src !== clip.mediaUrl) {
    picture.dataset.src = clip.mediaUrl;
    picture.src = clip.mediaUrl;
  }
  picture.classList.add("is-shown");
  editor.video.classList.add("audio_edit_source_hidden");
  const sourceTime = clip.inPoint + (time - clip.start);
  if (editor.video.paused) {
    picture.pause();
    if (Math.abs((picture.currentTime || 0) - sourceTime) > 0.08) picture.currentTime = sourceTime;
    return;
  }
  if (picture.paused) {
    picture.currentTime = sourceTime;
    picture.play().catch(() => {});
  } else if (Math.abs((picture.currentTime || 0) - sourceTime) > 0.25) {
    picture.currentTime = sourceTime;
  }
}

function ensureDetailAudioNode(editor, clip, context) {
  if (clip.preview) return clip.preview;
  const url = clip.blobUrl || (clip.source === "original" ? editor.mediaUrl : "");
  if (!url) return null;
  const element = new Audio(url);
  element.preload = "auto";
  const source = context.createMediaElementSource(element);
  const gain = context.createGain();
  source.connect(gain).connect(context.destination);
  clip.preview = { element, gain };
  editor.previewNodes.push(clip.preview);
  return clip.preview;
}

function audioTrackUntouched(editor) {
  const clip = editor.audioClips[0];
  const media = editor.mediaDuration || editor.duration;
  return editor.audioClips.length === 1
    && clip.source === "original"
    && clip.start < 1e-7
    && clip.inPoint < 1e-7
    && Math.abs(clip.gain - 1) < 0.02
    && Math.abs(clip.duration - media) < 1e-7;
}

function videoTrackUntouched(editor) {
  const clip = editor.videoClips[0];
  const media = editor.mediaDuration || editor.duration;
  return editor.videoClips.length === 1
    && (!clip.source || clip.source === "original")
    && clip.start < 1e-7
    && clip.inPoint < 1e-7
    && Math.abs(clip.duration - media) < 1e-7;
}

function chooseVideoEditSaveFolder() {
  return new Promise((resolve) => {
    if (typeof openMoveToCollectionDialog !== "function") {
      resolve(null);
      return;
    }
    openMoveToCollectionDialog({
      saveMode: true,
      onSave: (folder) => resolve(folder?.postPath ? folder : null),
    });
  });
}

async function saveDetailAudioEditor() {
  const editor = detailAudioEditor;
  if (!editor || editor.saving) return;
  editor.saving = true;
  try {
    const localSource = new URL(editor.payload.url, window.location.href).pathname === "/api/media";
    const folder = localSource ? null : await chooseVideoEditSaveFolder();
    if ((!localSource && !folder?.postPath) || detailAudioEditor !== editor) return;
    const result = await detailAudioNative().saveAudioEdit({
      provider: editor.payload.provider,
      url: editor.payload.url,
      destinationPath: folder?.postPath || "",
      audioClips: detailPriorityAudioClips(editor.audioClips).map(serializeDetailAudioClip),
      videoClips: editor.videoClips.map((clip) => ({
        start: clip.start,
        inPoint: clip.inPoint,
        duration: clip.duration,
        source: clip.source || "original",
      })),
    });
    if (!result || result.cancelled) return;
    const data = await qApi("/api/library/register-saved-video", {
      post_path: result.postPath,
      file_name: result.fileName,
      source_item_id: typeof mediaItemKey === "function" ? mediaItemKey(editor.payload.item) : "",
      width: result.width,
      height: result.height,
    });
    applyLibrarySnapshot(data);
    toast(`저장했습니다: ${result.fileName}`);
  } finally {
    editor.saving = false;
  }
}

function detailPriorityAudioClips(clips) {
  let result = [];
  clips.forEach((clip) => {
    result = result.flatMap(previous => detailAudioTrackId(previous) === detailAudioTrackId(clip) ? removeDetailClipRange([previous], clip.start, clip.start + clip.duration) : [previous]);
    result.push({ ...clip });
  });
  return result;
}

function serializeDetailAudioClip(clip) {
  return {
    trackId: detailAudioTrackId(clip),
    start: clip.start,
    inPoint: clip.inPoint,
    duration: clip.duration,
    gain: clip.gain,
    source: clip.source,
  };
}
