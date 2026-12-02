// Screen routing and account/usage overlays

function activeNavButtonId() {
  return navButtons.find((button) => button.classList.contains("active"))?.id || "";
}

function showAccountScreen(show, options = {}) {
  const visible = Boolean(show);
  const accountScreen = document.getElementById("account");
  screen_state.account_visible = visible;
  if (accountScreen) accountScreen.hidden = !visible;
  workspace?.classList.toggle("show_account", visible);
  document.getElementById("accountButton")?.classList.toggle("active", visible);
  if (visible) {
    closePromptSave();
    renderAccounts();
    accountScreen?.focus({ preventScroll: true });
    if (options.pushHistory) writeBrowserHistory(screen_state.current_screen, activeNavButtonId());
  } else if (!options.skipHistory && history.state?.grokStudioQ && history.state.accountVisible) {
    history.replaceState(
      browserHistoryState(screen_state.current_screen, activeNavButtonId()),
      "",
      browserHistoryUrl(screen_state.current_screen),
    );
  }
}

function openScreen(screenId, activeButtonId = "", options = {}) {
  if (screenId === "prompt_main") {
    screenId = "i_main";
    activeButtonId = "i_imagine_nav_btn";
  }
  const previousScreenId = screen_state.current_screen;
  const openingDetail = screenId === "i_detail" || screenId === "b_detail";
  if (typeof focusLibraryView === "function") focusLibraryView({ keepMedia: openingDetail });
  if (!openingDetail && (previousScreenId === "i_detail" || previousScreenId === "b_detail")) {
    document.querySelectorAll(".i_detail_media video, .b_detail_media video").forEach((video) => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    });
  }
  if (screenId === "b_t2i_view_main") {
    library_state.bMainView = "t2i";
    screenId = "b_main";
    activeButtonId = activeButtonId || "b_build_btn";
  }
  showAccountScreen(false, { skipHistory: true });
  closePromptSave();
  screen_state.current_screen = screenId;
  if (
    screenId === "i_discover_main"
    && previousScreenId !== "i_discover_main"
    && typeof prepareImagineDiscoverQuietReconcile === "function"
  ) {
    prepareImagineDiscoverQuietReconcile();
  }
  if (typeof syncBuildVideoMergeContext === "function") syncBuildVideoMergeContext();

  for (const screen of screens) {
    screen.hidden = screen.id !== screenId;
  }
  if (typeof syncFastLocalPreviewVisibility === "function") syncFastLocalPreviewVisibility();
  pauseHiddenDetailVideos();

  for (const id of screenIds) {
    workspace?.classList.toggle(`${id}_open`, id === screenId);
  }

  for (const button of navButtons) {
    button.classList.toggle("active", button.id === activeButtonId);
  }

  if (["i_main", "i_discover_main", "b_main", "b_t2i_view_main", "collection_main", "2nd_main", "reference_main"].includes(screenId)) {
    screen_state.current_main = screenId;
  }

  if (activeButtonId.startsWith("i_")) screen_state.current_i_nav_btn = activeButtonId;
  if (activeButtonId.startsWith("b_")) screen_state.current_b_nav_btn = activeButtonId;

  setComposerProvider(providerForScreen(screenId, activeButtonId));
  setComposerMode(modeForNavButton(activeButtonId) || composerState.mode);
  if (screenId !== "i_detail" && screenId !== "b_detail" && typeof clearDetailAutoComposerAttachments === "function") {
    clearDetailAutoComposerAttachments();
  }
  if ((screenId === "i_detail" || screenId === "b_detail") && typeof syncDetailAttachmentForComposerTray === "function") {
    syncDetailAttachmentForComposerTray().catch((error) => console.warn(error));
  }
  if (screenId === "2nd_main") renderSecondMain();
  if (screenId === "reference_main") {
    renderReferenceCards();
    loadReferenceCards().catch((error) => showErrorPanel("Reference load failed", error.message));
  }
  if (screenId === "i_detail" || screenId === "b_detail") syncComposerPromptFromDetail();
  if (screenId === "b_detail") refreshBuildDetailFromDisk().catch((error) => console.warn(error));
  if (screenId === "i_detail" || screenId === "b_detail") playActiveDetailVideoIfSelected();
  if (screenId === "i_detail" || screenId === "b_detail") updateDetailPostNavigationButtons();
  if (screenId === "collection_main") scheduleCollectionRows();
  if (!openingDetail && screenId === "i_main" && typeof renderSourceCards === "function") renderSourceCards("imagine");
  if (!openingDetail && screenId === "b_main") {
    if (typeof renderSourceCards === "function") renderSourceCards("build");
    if (previousScreenId !== "b_main" && typeof refreshBuildJobs === "function") {
      refreshBuildJobs().catch((error) => console.warn(error));
    }
  }
  if (screenId === "i_discover_main" && typeof renderImagineDiscoverCards === "function") renderImagineDiscoverCards();
  if (typeof scheduleScreenVirtualCardList === "function") scheduleScreenVirtualCardList(screenId);
  if (typeof syncCardSelectionControls === "function") syncCardSelectionControls();
  const historyOptions = (
    previousScreenId === screenId
    && (screenId === "i_detail" || screenId === "b_detail")
    && !options.skipHistory
  ) ? { ...options, replaceHistory: true } : options;
  writeBrowserHistory(screenId, activeButtonId, historyOptions);
}

function usagePopupFeatures(width = 560, height = 760) {
  const left = Math.max(0, Math.round((window.screenX || 0) + ((window.outerWidth || width) - width) / 2));
  const top = Math.max(0, Math.round((window.screenY || 0) + ((window.outerHeight || height) - height) / 2));
  return `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
}

function activeImagineUsagePayload() {
  const accountId = account_state.imagine?.active_id || "";
  const accounts = account_state.imagine?.accounts || [];
  const account = accounts.find((item) => item.id === accountId) || accounts[0];
  if (!account) return null;
  return {
    account_id: account.id,
    account_email: account.email || "",
    store_id: account.store_id || "",
    cookies: validImagineCookies(account),
  };
}

async function openUsagePage() {
  const payload = activeImagineUsagePayload();
  const account = payload ? { id: payload.account_id } : null;
  if (account && window.grokChameleonNative?.openImagineUsage) {
    await window.grokChameleonNative.openImagineUsage(payload);
    return;
  }
  if (library_state.apiReady && payload?.account_id) {
    await qApi("/api/imagine/usage-page", { account_id: payload.account_id });
    return;
  }
  window.open("https://grok.com/?_s=usage", "grokUsagePage", usagePopupFeatures());
}
