/**
 * `FiltersPanel` — orchestrator for the right-side filters panel (formerly
 * `FilterService`). Wires together state, image loading, manifest fetch,
 * grouped archive layouts, search box, and tab switching.
 *
 * **Public surface preserved on `window.FilterService`** (class name is
 * kept as `FilterService` for compat with classic-script consumers):
 *   - `init()`, `reset()`
 *   - `openPanelWithMode(mode)`              — used by panel-resize trapezium
 *   - `invalidateBioArchiveFilterLayouts()`  — used by EventManager when the
 *                                              user switches bio archives
 *   - `stateManager`                         — pending selection state
 *   - `updateButtonStates()`                 — chip selection visuals
 *
 * Clear button handlers are owned by `load-out/mountEventSystemFilters.js`
 * (Confirm retired — chips apply live). This class only wires the toggle
 * and close buttons (everything else is rebound by mount after we run).
 *
 * The legacy `FilterPanelHelpers` / `FilterButtonSetupHelpers` indirection
 * has been removed: every helper is now a direct ES import. Inline fallback
 * classes for `FilterStateManager` / `FilterImageService` have also been
 * removed since script-load order guarantees both are available.
 */

import { FilterStateManager } from "./state/FilterSelectionState.js";
import { FilterImageService } from "./images/FilterImageLoader.js";
import { loadFilterManifest } from "./manifest/loadFilterManifest.js";
import {
  orderHeroOrNpcIdsByArchive,
  orderFactionsByArchive,
} from "./manifest/storyArchiveFilterOrder.js";
import { wireFilterTabs } from "./tabs/wireFilterTabs.js";
import { updateFilterTabCounts } from "./counts/updateFilterTabCounts.js";
import {
  syncFiltersModeDisclaimer,
  wireFiltersModeDisclaimerLiveUpdates,
} from "./filtersModeDisclaimer.js";
import {
  buildCountryFilterUsageMap,
  getCountryEventMatchCount,
} from "./counts/countryFilterUsage.js";
import { createFilterButtonsGrid } from "./buttons/createFilterButtonsGrid.js?v=8";
import {
  invalidateArchiveLayoutFileCaches,
  ensureArchiveLayoutSnapshotsForFilter,
} from "./buttons/archive-layouts/archiveLayoutSnapshots.js";
import { wireFilterPanelToggleAndClose } from "./wiring/wireFilterPanelToggleAndClose.js";
import {
  bindFilterSearchInputOnce,
  applyFilterChipSearch,
} from "./wiring/wireFiltersSearchBox.js";
import { createPanelExclusivityObserver } from "./panel/panelExclusivityObserver.js";
import { closeEventInfoPanelIfOpen } from "../interface-shared/closeEventInfoPanelIfOpen.js";
import { restoreEventImageOverlayAfterSidePanel } from "./panel/panelSideImageOverlaySync.js";
import { dismissAllPanelsExcept } from "../interface-shared/dismissAllPanelsExcept.js";
import {
  adoptLegacyMusicContentIntoSharedPanel,
  getPanelModeFor,
  setPanelModeFor,
} from "./panel/sharedPanelMode.js";
import { beginSideChromePanelTween } from "../../universal-features/atlas-header/SidePanelsTrapChrome.js";

class FilterService {
  constructor(
    stateManager = null,
    imageService = null,
    globeController = null,
    soundManager = null,
  ) {
    this.initialized = false;
    this.heroes = [];
    this.factions = [];
    this.npcs = [];
    this.countries = [];
    this.countryUsageMap = new Map();
    this.currentFilterType = "heroes";
    this.buttonCache = {
      heroes: null,
      factions: null,
      npcs: null,
      countries: null,
      music: null,
    };

    this.stateManager = stateManager || new FilterStateManager();
    this.imageService = imageService || new FilterImageService();
    this.globeController = globeController || window.globeController;
    this.soundManager = soundManager || window.SoundEffectsManager;

    /* DOM elements bind in `init()`. */
    this.filtersButton = null;
    this.filtersPanel = null;
    this.filtersPanelClose = null;
    this.filtersGrid = null;
    this.clearFiltersBtn = null;
    this.confirmFiltersBtn = null;
    this.heroesTab = null;
    this.factionsTab = null;
    this.npcsTab = null;
    this.countriesTab = null;
    this.filtersMenuSearchInput = null;
    this.panelMode = "filters";
    this._exclusivity = createPanelExclusivityObserver();
    this._onAtlasBioArchivesRefreshedForFilters = null;
    /** @type {{ timer: ReturnType<typeof setTimeout>, onEnd: (e: TransitionEvent) => void } | null} */
    this._closeAnim = null;
  }

  /** Cancel an in-flight width-close so a quick reopen is not stomped by finishClose. */
  cancelPendingCloseAnimation() {
    const panel = this.filtersPanel;
    const pending = this._closeAnim;
    this._closeAnim = null;
    if (pending) {
      clearTimeout(pending.timer);
      if (panel && pending.onEnd) {
        panel.removeEventListener("transitionend", pending.onEnd);
      }
    }
    panel?.classList.remove("panel--closing");
  }

  /**
   * Initialize the filters panel. Returns a promise that resolves once
   * the manifest fetch + initial button wiring are complete, so callers
   * (notably the boot sequence) can `await` the panel being fully
   * populated before dropping the loading overlay.
   */
  async init() {
    if (this.initialized) return;

    this.filtersButton = document.getElementById("filtersToggle");
    this.filtersPanel = document.getElementById("filtersPanel");
    this.filtersPanelClose = document.getElementById("filtersPanelClose");
    this.filtersGrid = document.getElementById("filtersGrid");
    this.clearFiltersBtn = document.getElementById("clearFiltersBtn");
    this.confirmFiltersBtn = document.getElementById("confirmFiltersBtn");
    this.heroesTab = document.getElementById("heroesTab");
    this.factionsTab = document.getElementById("factionsTab");
    this.npcsTab = document.getElementById("npcsTab");
    this.countriesTab = document.getElementById("countriesTab");
    this.filtersMenuSearchInput = document.getElementById("filtersMenuSearch");

    /* Panel DOM may not exist yet if event system hasn't mounted — bail
           silently and let the next init() call try again. */
    if (!this.filtersPanel || !this.filtersGrid) return;

    this.initialized = true;
    this.setPanelMode("filters");
    this._exclusivity.start();

    this.resetToConfirmedFilters();

    await this.loadManifest();
    this._wireTabs();
    this._wireButtons();
    this._wireSearchBox();
    this._wireBioArchiveRefreshListener();
    wireFiltersModeDisclaimerLiveUpdates();
    syncFiltersModeDisclaimer();
  }

  reset() {
    this._exclusivity.stop();
    if (this._onAtlasBioArchivesRefreshedForFilters) {
      try {
        window.removeEventListener(
          "atlas-bio-archives-refreshed",
          this._onAtlasBioArchivesRefreshedForFilters,
        );
      } catch (_) {}
      this._onAtlasBioArchivesRefreshedForFilters = null;
    }
    this.initialized = false;
    this.filtersButton = null;
    this.filtersPanel = null;
    this.filtersPanelClose = null;
    this.filtersGrid = null;
    this.clearFiltersBtn = null;
    this.confirmFiltersBtn = null;
    this.heroesTab = null;
    this.factionsTab = null;
    this.npcsTab = null;
    this.countriesTab = null;
    this.filtersMenuSearchInput = null;
    this.panelMode = "filters";
    this.buttonCache = {
      heroes: null,
      factions: null,
      npcs: null,
      countries: null,
      music: null,
    };
  }

  /* ------------------------------ Panel mode ----------------------------- */

  setPanelMode(mode) {
    this.panelMode = setPanelModeFor(this.filtersPanel, mode);
  }

  getPanelMode() {
    return getPanelModeFor(this.filtersPanel, this.panelMode);
  }

  openPanelWithMode(mode) {
    const nextMode = mode === "music" ? "music" : "filters";
    this.cancelPendingCloseAnimation();
    if (nextMode === "music") {
      adoptLegacyMusicContentIntoSharedPanel(this.filtersPanel);
      this.setPanelMode("music");
      if (!this.filtersPanel?.classList.contains("open")) {
        closeEventInfoPanelIfOpen();
        this.closeOtherPanels();
        this.filtersPanel?.classList.add("open");
      }
      document.getElementById("filtersToggle")?.classList.remove("active");
      document.getElementById("musicToggle")?.classList.add("active");
      return;
    }
    this.setPanelMode("filters");
    if (this.filtersPanel?.classList.contains("open")) {
      document.getElementById("filtersToggle")?.classList.add("active");
      document.getElementById("musicToggle")?.classList.remove("active");
      syncFiltersModeDisclaimer();
      return;
    }
    this.openPanel();
  }

  /* ------------------------------ State + scene -------------------------- */

  getSceneModel() {
    const globeController =
      this.globeController ||
      (typeof window !== "undefined" ? window.globeController : null);
    return globeController?.sceneModel || null;
  }

  /** Standalone (Event System) mode owns `window.standaloneActiveFilters`. */
  isStandaloneMode() {
    return (
      typeof window !== "undefined" &&
      window.standaloneActiveFilters instanceof Set
    );
  }

  resetToConfirmedFilters() {
    if (window.standaloneActiveFilters) {
      this.stateManager.selectedFilters = new Set(
        window.standaloneActiveFilters,
      );
    } else {
      this.stateManager.selectedFilters.clear();
    }
    this.updateButtonStates();
    this.updateFilterCounts();
  }

  updateButtonStates() {
    if (!this.filtersGrid) return;
    const allButtons = this.filtersGrid.querySelectorAll(".filter-btn");
    allButtons.forEach((btn) => {
      const filterKey = btn.dataset.filterKey;
      if (!filterKey) return;
      const selected = this.stateManager.has(filterKey);
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    window.syncFiltersPanelTrapIcon?.();
  }

  /* ------------------------------ Manifest ------------------------------- */

  /**
   * @param {{ skipPaint?: boolean, paintType?: string }} [opts]
   */
  async loadManifest(opts = {}) {
    /* Cached chips reference stale dataset.filterKey values after manifest edits. */
    this.buttonCache.heroes = null;
    this.buttonCache.factions = null;
    this.buttonCache.npcs = null;
    this.buttonCache.countries = null;
    invalidateArchiveLayoutFileCaches();

    const paintType = opts.paintType || this.currentFilterType || "heroes";
    const result = await loadFilterManifest(
      (items, type, folder) => {
        this.currentFilterType = type;
        this.createFilterButtons(items, type, folder);
      },
      () => this.updateFilterCounts(),
      (items, type, folder) => this.preloadImages(items, type, folder),
      { skipPaint: opts.skipPaint === true, paintType },
    );
    this.heroes = result.heroes;
    this.factions = result.factions;
    this.npcs = result.npcs || [];
    this._initCountryFilterItems();
    this.refreshCountryFilterUsage();
  }

  /**
   * Activate a Filters tab and rebuild its chip grid from live roster arrays.
   * @param {'heroes'|'factions'|'npcs'|'countries'} type
   */
  activateFilterType(type) {
    const t = String(type || "heroes");
    const folder = {
      heroes: "src/assets/images/Filters/Heroes",
      factions: "src/assets/images/Filters/Factions",
      npcs: "src/assets/images/Filters/NPCs",
      countries: "src/assets/images/Filters/Flags",
    };
    const items = {
      heroes: this.heroes,
      factions: this.factions,
      npcs: this.npcs,
      countries: this.countries,
    };
    const tabs = {
      heroes: this.heroesTab,
      factions: this.factionsTab,
      npcs: this.npcsTab,
      countries: this.countriesTab,
    };
    Object.values(tabs).forEach((tab) => {
      if (!tab) return;
      tab.classList.remove("active");
      tab.setAttribute("aria-selected", "false");
    });
    const active = tabs[t];
    if (active) {
      active.classList.add("active");
      active.setAttribute("aria-selected", "true");
    }
    this.currentFilterType = t;
    this.buttonCache[t] = null;
    void this.createFilterButtons(items[t] || [], t, folder[t]);
    this._applyCurrentCategorySearch();
    this.updateButtonStates();
    void this.updateFilterCounts();
  }

  /**
   * After Gallery promote/demote: sync rosters, one manifest fetch, one paint.
   * @param {{ direction: 'promote'|'demote', heroNames?: string[], npcNames?: string[] }} opts
   */
  async applyEntityKindTransferRosters(opts = {}) {
    const direction = opts.direction === "demote" ? "demote" : "promote";
    const heroNames = Array.isArray(opts.heroNames) ? opts.heroNames.map(String) : null;
    const npcNames = Array.isArray(opts.npcNames) ? opts.npcNames.map(String) : null;

    this.buttonCache.heroes = null;
    this.buttonCache.factions = null;
    this.buttonCache.npcs = null;
    invalidateArchiveLayoutFileCaches();

    if (heroNames?.length) {
      this.heroes = orderHeroOrNpcIdsByArchive(
        [...new Set([...(this.heroes || []), ...heroNames])],
        heroNames,
      );
    }
    if (npcNames?.length) {
      this.npcs = orderHeroOrNpcIdsByArchive(
        [...new Set([...(this.npcs || []), ...npcNames])],
        npcNames,
      );
    }
    /* Drop the entity from the opposite roster immediately (before manifest). */
    if (direction === "promote" && heroNames?.length) {
      const keep = new Set(heroNames);
      this.npcs = (this.npcs || []).filter((id) => !keep.has(String(id)));
    } else if (direction === "demote" && npcNames?.length) {
      const keep = new Set(npcNames);
      this.heroes = (this.heroes || []).filter((id) => !keep.has(String(id)));
    }

    const dest = direction === "promote" ? "heroes" : "npcs";
    this.activateFilterType(dest);

    try {
      await this.loadManifest({ skipPaint: true });
      if (heroNames?.length) {
        this.heroes = orderHeroOrNpcIdsByArchive(this.heroes || [], heroNames);
      }
      if (npcNames?.length) {
        this.npcs = orderHeroOrNpcIdsByArchive(this.npcs || [], npcNames);
      }
      if (direction === "promote" && heroNames?.length) {
        const keep = new Set(heroNames);
        this.npcs = (this.npcs || []).filter((id) => !keep.has(String(id)));
      } else if (direction === "demote" && npcNames?.length) {
        const keep = new Set(npcNames);
        this.heroes = (this.heroes || []).filter((id) => !keep.has(String(id)));
      }
      this.activateFilterType(dest);
    } catch (_) {
      /* keep the optimistic paint */
    }
  }

  /**
   * Recompute per-flag event usage from the current timeline store.
   */
  _rebuildCountryUsageMap() {
    const events =
      typeof window !== "undefined" && window.EventDataService?.events
        ? window.EventDataService.events
        : [];
    this.countryUsageMap = buildCountryFilterUsageMap(events);
  }

  /**
   * Recompute per-flag event usage from the current timeline store and refresh
   * country chip visibility (call after events load or save).
   * Tier bands (Primary / Occasional / Unvisited) depend on counts, so the
   * countries chip board is rebuilt rather than only patching datasets.
   */
  refreshCountryFilterUsage() {
    this._rebuildCountryUsageMap();
    this.buttonCache.countries = null;
    if (this.currentFilterType === "countries" && this.filtersGrid) {
      void this.createFilterButtons(
        this.countries,
        "countries",
        "src/assets/images/Filters/Flags",
      );
      return;
    }
    this._syncCountryUsageOnCachedButtons();
  }

  _syncCountryUsageOnCachedButtons() {
    const roots = this.buttonCache.countries;
    if (!Array.isArray(roots)) return;
    for (const root of roots) {
      if (!(root instanceof HTMLElement)) continue;
      root.querySelectorAll(".filter-btn").forEach((btn) => {
        const filterKey = btn.dataset.filterKey;
        if (!filterKey || !filterKey.startsWith("country:")) return;
        const flagFile = filterKey.slice("country:".length).trim();
        const n = String(
          getCountryEventMatchCount(this.countryUsageMap, flagFile),
        );
        btn.dataset.eventMatchCount = n;
        const wrap = btn.closest(".filters-chip-wrap");
        if (wrap) wrap.dataset.eventMatchCount = n;
      });
    }
  }

  _countriesWithUsageCounts() {
    return this.countries.map((item) => ({
      ...item,
      eventMatchCount: getCountryEventMatchCount(
        this.countryUsageMap,
        item.flagFile,
      ),
    }));
  }

  _initCountryFilterItems() {
    const map =
      typeof window !== "undefined" ? window.FLAG_FILE_BY_COMMON : null;
    if (!map) {
      this.countries = [];
      return;
    }
    this.countries = Object.keys(map)
      .map((commonName) => ({ commonName, flagFile: map[commonName] }))
      .sort((a, b) => a.commonName.localeCompare(b.commonName));
  }

  /* ------------------------------ Counts + grid -------------------------- */

  updateFilterCounts() {
    updateFilterTabCounts(this.stateManager);
  }

  preloadImages(items, type, folder) {
    this.imageService.preloadImages(items, type, folder);
  }

  /**
   * Build the chip grid for the active tab. Hero / faction / NPC tabs always pass
   * the archive-grouping flag so chips follow archive role, faction type, or NPC
   * category order regardless of which archive is open in the Event Manager.
   */
  async createFilterButtons(items, type, folder) {
    const buildId = (this._filterButtonsBuildId =
      (this._filterButtonsBuildId || 0) + 1);
    let list = items;
    if (type === "countries") {
      this._rebuildCountryUsageMap();
      list = this._countriesWithUsageCounts();
    }
    const groupFactionsByArchiveType = type === "factions";
    const groupHeroesByArchiveRole = type === "heroes";
    const groupNpcsByArchiveCategory = type === "npcs";
    if (groupFactionsByArchiveType)
      await ensureArchiveLayoutSnapshotsForFilter("factions");
    if (groupHeroesByArchiveRole)
      await ensureArchiveLayoutSnapshotsForFilter("heroes");
    if (groupNpcsByArchiveCategory)
      await ensureArchiveLayoutSnapshotsForFilter("npcs");

    if (buildId !== this._filterButtonsBuildId) return;

    await createFilterButtonsGrid(
      list,
      type,
      folder,
      this.filtersGrid,
      this.buttonCache,
      this.stateManager,
      this.imageService,
      this.soundManager,
      this.heroes,
      this.factions,
      this.npcs,
      this.countries,
      (itemsPre, typePre, folderPre) =>
        this.preloadImages(itemsPre, typePre, folderPre),
      () => this.updateFilterCounts(),
      groupFactionsByArchiveType,
      groupHeroesByArchiveRole,
      groupNpcsByArchiveCategory,
    );

    if (buildId !== this._filterButtonsBuildId) return;
    this._applyCurrentCategorySearch();
  }

  /**
   * Bio-archive switch (e.g. user toggled Heroes <-> Factions archive in the
   * Event Manager). Drop cached chip DOM + snapshot files so the next chip
   * build re-reads the right archive data.
   */
  invalidateBioArchiveFilterLayouts() {
    invalidateArchiveLayoutFileCaches();
    this.buttonCache.factions = null;
    this.buttonCache.heroes = null;
    this.buttonCache.npcs = null;
    if (!this.initialized || !this.filtersGrid) return;
    const t = this.currentFilterType;
    if (t === "factions") {
      void this.createFilterButtons(
        this.factions,
        "factions",
        "src/assets/images/Filters/Factions",
      );
    } else if (t === "heroes") {
      void this.createFilterButtons(
        this.heroes,
        "heroes",
        "src/assets/images/Filters/Heroes",
      );
    } else if (t === "npcs") {
      void this.createFilterButtons(
        this.npcs,
        "npcs",
        "src/assets/images/Filters/NPCs",
      );
    } else {
      return;
    }
    this._applyCurrentCategorySearch();
    this.updateButtonStates();
    void this.updateFilterCounts();
  }

  /* ------------------------------ Panel open / close --------------------- */

  closeOtherPanels() {
    dismissAllPanelsExcept("filtersPanel");
  }

  openPanel() {
    closeEventInfoPanelIfOpen();
    this.cancelPendingCloseAnimation();

    /* Open the shell first so width/chrome respond on the same click tick. */
    this.filtersPanel.classList.add("open");
    this.filtersButton?.classList.add("active");
    beginSideChromePanelTween();

    /* Reset the pending selection to the confirmed snapshot every time we open. */
    if (this.isStandaloneMode() && window.standaloneActiveFilters) {
      this.stateManager.selectedFilters = new Set(
        window.standaloneActiveFilters,
      );
    } else {
      this.stateManager.resetToConfirmed();
    }

    const tabFolder = {
      heroes: "src/assets/images/Filters/Heroes",
      factions: "src/assets/images/Filters/Factions",
      npcs: "src/assets/images/Filters/NPCs",
      countries: "src/assets/images/Filters/Flags",
    };
    const tabItems = {
      heroes: this.heroes,
      factions: this.factions,
      npcs: this.npcs,
      countries: this.countries,
    };
    const t = this.currentFilterType;

    /*
     * Defer grid rebuild until after the open chrome paints — sync createFilterButtons
     * on the click tick stole frames from the width/drawbridge ease (esp. under World).
     */
    const fillOpenContent = () => {
      if (!this.filtersPanel?.classList.contains("open")) return;
      void this.createFilterButtons(
        tabItems[t] || this.npcs,
        t,
        tabFolder[t] || tabFolder.npcs,
      );
      this.updateButtonStates();
      this.updateFilterCounts();
      syncFiltersModeDisclaimer();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        requestAnimationFrame(fillOpenContent);
      });
    } else {
      fillOpenContent();
    }
  }

  closePanel() {
    const panel = this.filtersPanel;
    if (!panel?.classList.contains("open")) {
      /* Already closing or closed — don't treat as a fresh close or reset mode mid-animation. */
      if (!panel?.classList.contains("panel--closing")) {
        this.filtersButton?.classList.remove("active");
        document.getElementById("musicToggle")?.classList.remove("active");
        this.setPanelMode("filters");
      }
      return;
    }

    this.cancelPendingCloseAnimation();
    panel.classList.add("panel--closing");
    panel.classList.remove("open");
    this.filtersButton?.classList.remove("active");
    document.getElementById("musicToggle")?.classList.remove("active");
    beginSideChromePanelTween();

    const finishClose = () => {
      if (this._closeAnim?.onEnd !== onTransitionEnd) return;
      this._closeAnim = null;
      /* Reopened during the close animation — leave mode/content alone. */
      if (panel.classList.contains("open")) {
        panel.classList.remove("panel--closing");
        return;
      }
      if (!panel.classList.contains("panel--closing")) return;
      panel.classList.remove("panel--closing");
      this.setPanelMode("filters");
      restoreEventImageOverlayAfterSidePanel();
      /* After bridge + width settle — never during the close tween. */
      window.setTimeout(() => {
        window.globeController?.requestStageLayoutSync?.();
      }, 80);
    };

    const onTransitionEnd = (event) => {
      if (event.target !== panel) return;
      if (
        event.propertyName !== "width" &&
        event.propertyName !== "min-width" &&
        event.propertyName !== "max-width" &&
        event.propertyName !== "flex-basis"
      ) {
        return;
      }
      panel.removeEventListener("transitionend", onTransitionEnd);
      if (this._closeAnim) clearTimeout(this._closeAnim.timer);
      finishClose();
    };

    const fallbackTimer = setTimeout(() => {
      panel.removeEventListener("transitionend", onTransitionEnd);
      finishClose();
    }, 400);
    this._closeAnim = { timer: fallbackTimer, onEnd: onTransitionEnd };
    panel.addEventListener("transitionend", onTransitionEnd);
  }

  togglePanel() {
    const isOpening = !this.filtersPanel.classList.contains("open");
    if (isOpening) {
      this.closeOtherPanels();
      this.openPanel();
    } else {
      this.resetToConfirmedFilters();
      this.closePanel();
    }
  }

  /* ------------------------------ Internal wiring ------------------------ */

  _wireTabs() {
    wireFilterTabs(
      this.heroesTab,
      this.factionsTab,
      this.npcsTab,
      this.countriesTab,
      () => this.heroes,
      () => this.factions,
      () => this.npcs,
      () => this.countries,
      (items, type, folder) => {
        this.currentFilterType = type;
        this.createFilterButtons(items, type, folder);
      },
      () => this.updateFilterCounts(),
    );
  }

  _wireButtons() {
    wireFilterPanelToggleAndClose(this.filtersPanel, {
      filtersButton: this.filtersButton,
      filtersPanelClose: this.filtersPanelClose,
      soundManager: this.soundManager,
      getPanelMode: () => this.getPanelMode(),
      setPanelMode: (m) => this.setPanelMode(m),
      togglePanel: () => this.togglePanel(),
      resetToConfirmedFilters: () => this.resetToConfirmedFilters(),
      closePanel: () => this.closePanel(),
    });
  }

  _wireSearchBox() {
    bindFilterSearchInputOnce(
      this.filtersMenuSearchInput,
      () => this.currentFilterType,
      () => this.filtersGrid,
    );
  }

  _applyCurrentCategorySearch() {
    applyFilterChipSearch(
      this.filtersMenuSearchInput ||
        document.getElementById("filtersMenuSearch"),
      this.filtersGrid || document.getElementById("filtersGrid"),
      this.currentFilterType,
    );
  }

  _wireBioArchiveRefreshListener() {
    if (this._onAtlasBioArchivesRefreshedForFilters) return;
    this._onAtlasBioArchivesRefreshedForFilters = (ev) => {
      const d = ev && ev.detail ? ev.detail : {};
      const orderNames = Array.isArray(d.orderNames) ? d.orderNames : null;
      const archives = Array.isArray(d.archives) ? d.archives : [];

      const repaintCurrentFilterTab = () => {
        const folder = {
          heroes: "src/assets/images/Filters/Heroes",
          factions: "src/assets/images/Filters/Factions",
          npcs: "src/assets/images/Filters/NPCs",
          countries: "src/assets/images/Filters/Flags",
        };
        const items = {
          heroes: this.heroes,
          factions: this.factions,
          npcs: this.npcs,
          countries: this.countries,
        };
        const t = this.currentFilterType || "heroes";
        this.createFilterButtons(items[t] || [], t, folder[t]);
        this._applyCurrentCategorySearch();
        this.updateButtonStates();
      };

      this.buttonCache.heroes = null;
      this.buttonCache.factions = null;
      this.buttonCache.npcs = null;
      invalidateArchiveLayoutFileCaches();

      /* Kind transfer owns its own single paint via applyEntityKindTransferRosters. */
      if (d.skipFiltersReload) {
        return;
      }

      /* Kind transfer / imports that move entities across archives. */
      if (d.reloadManifest) {
        const paintType = this.currentFilterType || "heroes";
        this.loadManifest({ paintType }).then(() => repaintCurrentFilterTab());
        return;
      }

      const orderByArchive =
        d.orderByArchive && typeof d.orderByArchive === "object"
          ? d.orderByArchive
          : null;

      if (orderByArchive && archives.length) {
        for (const arch of archives) {
          const names = Array.isArray(orderByArchive[arch])
            ? orderByArchive[arch]
            : null;
          if (!names || !names.length) continue;
          if (arch === "heroes") {
            const merged = [
              ...new Set([...(this.heroes || []), ...names].map(String)),
            ];
            this.heroes = orderHeroOrNpcIdsByArchive(merged, names);
          } else if (arch === "npcs") {
            const merged = [
              ...new Set([...(this.npcs || []), ...names].map(String)),
            ];
            this.npcs = orderHeroOrNpcIdsByArchive(merged, names);
          } else if (arch === "factions") {
            this.factions = orderFactionsByArchive(this.factions, names);
          }
        }
        repaintCurrentFilterTab();
        return;
      }

      if (orderNames && orderNames.length && archives.length === 1) {
        const arch = archives[0];
        if (arch === "heroes") {
          this.heroes = orderHeroOrNpcIdsByArchive(this.heroes, orderNames);
        } else if (arch === "npcs") {
          this.npcs = orderHeroOrNpcIdsByArchive(this.npcs, orderNames);
        } else if (arch === "factions") {
          this.factions = orderFactionsByArchive(this.factions, orderNames);
        }
        repaintCurrentFilterTab();
        return;
      }

      this.loadManifest({ paintType: this.currentFilterType || "heroes" }).then(
        () => repaintCurrentFilterTab(),
      );
    };
    window.addEventListener(
      "atlas-bio-archives-refreshed",
      this._onAtlasBioArchivesRefreshedForFilters,
    );
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = FilterService;
}
if (typeof window !== "undefined") {
  window.FilterService = new FilterService();
}

export { FilterService };
export default FilterService;
