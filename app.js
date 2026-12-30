(function () {
  "use strict";

  const COLLECTION_KEY = "board-game-shelf.collection.v1";
  const SCORES_KEY = "board-game-shelf.scores.v1";
  const RESULTS_KEY = "board-game-shelf.results.v1";
  const GROUPS_KEY = "board-game-shelf.groups.v1";
  const COLLECTION_TABLE = "board_game_shelf_collections";
  const BUNDLED_EXPANSIONS_URL = "./Board%20Game%20Expansions%28Sheet1%29.csv";
  const initialGames = Array.isArray(window.BOARD_GAME_SHELF_GAMES) ? window.BOARD_GAME_SHELF_GAMES : [];
  const artwork = Array.isArray(window.BOARD_GAME_SHELF_ART) ? window.BOARD_GAME_SHELF_ART : [];
  const supabaseConfig = window.BOARD_GAME_SHELF_SUPABASE_CONFIG;
  const supabaseClient = window.supabase && supabaseConfig && location.protocol !== "file:"
    ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.publishableKey)
    : null;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  let currentUser = null;
  let syncPhase = supabaseClient ? "checking" : "local";
  let authRequestId = 0;
  let activeSyncPromise = null;
  let activeSyncUserId = null;
  let bundledExpansionCsvPromise = null;
  const state = {
    games: loadCollection(),
    players: loadPlayers(),
    results: loadResults(),
    groups: loadGroups(),
    visibleGames: [],
    wheelGames: [],
    wheelRotation: 0,
    spinning: false,
    spinTimer: 0,
    toastTimer: 0
  };

  function loadCollection() {
    try {
      const saved = localStorage.getItem(COLLECTION_KEY);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
        throw new Error("Saved collection is not a list.");
      }
    } catch (error) {
      console.error("Could not load the saved collection.", error);
      showToast("Saved collection could not be read. Showing the included spreadsheet.");
    }
    return initialGames;
  }

  function loadPlayers() {
    try {
      const saved = localStorage.getItem(SCORES_KEY);
      if (saved === null) return [];
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
      throw new Error("Saved players are not a list.");
    } catch (error) {
      console.error("Could not load saved scores.", error);
      showToast("Saved scores could not be read.");
      return [];
    }
  }

  function loadResults() {
    try {
      const saved = localStorage.getItem(RESULTS_KEY);
      if (saved === null) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed) || !parsed.every((result) =>
        result
        && typeof result.gameName === "string"
        && (result.winnerId === null || typeof result.winnerId === "string")
        && (result.winnerName === null || typeof result.winnerName === "string")
        && (result.groupId === undefined || result.groupId === null || typeof result.groupId === "string")
      )) {
        throw new Error("Saved game results are not valid.");
      }
      return parsed;
    } catch (error) {
      console.error("Could not load saved game results.", error);
      showToast("Saved game stats could not be read.");
      return [];
    }
  }

  function loadGroups() {
    try {
      const saved = localStorage.getItem(GROUPS_KEY);
      if (saved === null) return [];
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.every((group) =>
        group
        && typeof group.id === "string"
        && typeof group.name === "string"
        && Array.isArray(group.playerIds)
        && group.playerIds.every((id) => typeof id === "string")
      )) return parsed;
      throw new Error("Saved player groups are not valid.");
    } catch (error) {
      console.error("Could not load saved player groups.", error);
      showToast("Saved player groups could not be read.");
      return [];
    }
  }

  function persistCollectionLocally() {
    try {
      localStorage.setItem(COLLECTION_KEY, JSON.stringify(state.games));
      return true;
    } catch (error) {
      console.error("Could not save the collection.", error);
      showToast("Could not save the collection on this device.");
      return false;
    }
  }

  async function persistCollection() {
    persistCollectionLocally();
    if (!currentUser) return;
    if (syncPhase !== "ready") throw new Error("Cloud sync is not ready. Sign in again before updating the library.");

    syncPhase = "saving";
    updateSyncInterface();
    try {
      const { error } = await supabaseClient
        .from(COLLECTION_TABLE)
        .upsert({ user_id: currentUser.id, games: state.games, updated_at: new Date().toISOString() });
      if (error) throw error;
      syncPhase = "ready";
      updateSyncInterface();
    } catch (error) {
      console.error("Could not save the collection to Supabase.", error);
      syncPhase = "error";
      updateSyncInterface();
      throw new Error("The library was saved on this device, but cloud sync failed. Try again when connected.");
    }
  }

  function persistPlayers() {
    try {
      localStorage.setItem(SCORES_KEY, JSON.stringify(state.players));
    } catch (error) {
      console.error("Could not save scores.", error);
      showToast("Could not save scores on this device.");
    }
  }

  function persistResults() {
    try {
      localStorage.setItem(RESULTS_KEY, JSON.stringify(state.results));
      return true;
    } catch (error) {
      console.error("Could not save game results.", error);
      showToast("Could not save game stats on this device.");
      return false;
    }
  }

  function persistGroups() {
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(state.groups));
      return true;
    } catch (error) {
      console.error("Could not save player groups.", error);
      showToast("Could not save player groups on this device.");
      return false;
    }
  }

  function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3300);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    })[character]);
  }

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((word) => word && !["the", "a", "an"].includes(word))
      .join(" ");
  }

  function findArtwork(gameName, explicitArtwork, candidates = artwork) {
    if (typeof explicitArtwork === "string" && explicitArtwork.startsWith("Game%20Images/")) {
      return { name: explicitArtwork, url: explicitArtwork };
    }
    const name = normalize(gameName);
    let best = null;
    let bestScore = 0;
    for (const item of candidates) {
      const fileName = item.name.replace(/\.[^.]+$/, "");
      const normalizedFile = normalize(fileName);
      let score = normalizedFile === name ? 100 : 0;
      if (score === 0) {
        const nameWords = name.split(" ");
        const fileWords = normalizedFile.split(" ");
        const common = nameWords.filter((word) => fileWords.includes(word)).length;
        const ratio = common / Math.max(nameWords.length, fileWords.length);
        const prefix = nameWords[0] === fileWords[0] ? 0.08 : 0;
        score = ratio + prefix;
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return bestScore >= 0.66 ? best : null;
  }

  function formatRange(min, max, suffix) {
    const lower = Number(min);
    const upper = Number(max);
    const hasLower = Number.isFinite(lower) && lower > 0;
    const hasUpper = Number.isFinite(upper) && upper > 0;
    if (!hasLower && !hasUpper) return "Not listed";
    if (!hasLower) return `Up to ${upper}${suffix}`;
    if (!hasUpper || lower === upper) return `${lower}${suffix}`;
    return `${lower}–${upper}${suffix}`;
  }

  function parseCsvRows(text, rowType) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    const source = text.replace(/^\uFEFF/, "");
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (quoted) {
        if (character === "\"" && source[index + 1] === "\"") {
          cell += "\"";
          index += 1;
        } else if (character === "\"") {
          quoted = false;
        } else {
          cell += character;
        }
      } else if (character === "\"" && cell.length === 0) {
        quoted = true;
      } else if (character === ",") {
        row.push(cell);
        cell = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && source[index + 1] === "\n") index += 1;
        row.push(cell);
        if (row.some((value) => value.trim() !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += character;
      }
    }
    if (quoted) throw new Error("The CSV has an unclosed quoted field.");
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
    }
    if (rows.length < 2) throw new Error(`The spreadsheet must contain a header and at least one ${rowType}.`);
    return rows;
  }

  function parseCsv(text) {
    const rows = parseCsvRows(text, "game");
    const headers = rows[0].map((header) => header.trim().toLowerCase());
    const column = (aliases) => headers.findIndex((header) => aliases.includes(header));
    const indices = {
      name: column(["game name", "name", "title"]),
      playersMin: column(["players from", "minimum players", "players min"]),
      playersMax: column(["players up to", "maximum players", "players max"]),
      boxTimeMin: column(["box play time from (minutes)", "box play time from", "play time from (minutes)"]),
      boxTimeMax: column(["box play time up to (minutes)", "box play time up to", "play time up to (minutes)"]),
      actualTimeMin: column(["actual play time from (minutes)", "actual play time from"]),
      actualTimeMax: column(["actual play time up to (minutes)", "actual play time up to"]),
      complexity: column(["complexity", "weight"]),
      description: column(["description"]),
      notes: column(["your notes", "notes"])
    };
    if (indices.name < 0) throw new Error('Could not find a "Game Name" column.');

    const numberAt = (values, index) => {
      if (index < 0 || !values[index] || !values[index].trim()) return null;
      const value = Number(values[index]);
      return Number.isFinite(value) ? value : null;
    };
    const games = rows.slice(1).map((values) => {
      const field = (index) => index < 0 ? "" : (values[index] || "").trim();
      const title = field(indices.name);
      if (!title) return null;
      const actualMin = numberAt(values, indices.actualTimeMin);
      const actualMax = numberAt(values, indices.actualTimeMax);
      return {
        name: title,
        playersMin: numberAt(values, indices.playersMin),
        playersMax: numberAt(values, indices.playersMax),
        playTimeMin: actualMin || numberAt(values, indices.boxTimeMin),
        playTimeMax: actualMax || numberAt(values, indices.boxTimeMax),
        complexity: numberAt(values, indices.complexity),
        description: field(indices.description),
        notes: field(indices.notes)
      };
    }).filter(Boolean);
    if (!games.length) throw new Error("No games with a name were found in the spreadsheet.");
    return games;
  }

  function parseExpansionCsv(text, games) {
    const rows = parseCsvRows(text, "expansion");
    const headers = rows[0].map((header) => header.trim().toLowerCase());
    const column = (aliases) => headers.findIndex((header) => aliases.includes(header));
    const indices = {
      name: column(["expansion name", "expansion", "name"]),
      baseGame: column(["base game", "game name", "game"]),
      playersMaxChange: column(["max players change", "players max change", "max players increase"]),
      complexityChange: column(["complexity change", "complexity increase"]),
      notes: column(["notes", "your notes"])
    };
    if (indices.name < 0 || indices.baseGame < 0) {
      throw new Error('The expansion spreadsheet needs "Expansion Name" and "Base Game" columns.');
    }

    const field = (values, index) => index < 0 ? "" : (values[index] || "").trim();
    const numberAt = (values, index, rowNumber, columnName) => {
      const value = field(values, index);
      if (!value) return 0;
      const number = Number(value);
      if (!Number.isFinite(number)) {
        throw new Error(`Expansion row ${rowNumber} has an invalid ${columnName} value.`);
      }
      return number;
    };

    const usedIds = new Set();
    const expansions = rows.slice(1).map((values, index) => {
      const rowNumber = index + 2;
      const name = field(values, indices.name);
      const baseGameName = field(values, indices.baseGame);
      if (!name && !field(values, indices.playersMaxChange) && !field(values, indices.complexityChange) && !field(values, indices.notes)) {
        return null;
      }
      if (!name) {
        throw new Error(`Expansion row ${rowNumber} has changes or notes but no expansion name.`);
      }
      if (!baseGameName) {
        throw new Error(`Expansion row ${rowNumber} needs an expansion name and base game.`);
      }
      const game = games.find((item) => normalize(item.name) === normalize(baseGameName));
      if (!game) throw new Error(`Expansion row ${rowNumber} refers to a base game not in your library: ${baseGameName}.`);

      const id = `${normalize(game.name)}::${normalize(name)}`;
      if (usedIds.has(id)) throw new Error(`Expansion row ${rowNumber} duplicates ${name} for ${game.name}.`);
      usedIds.add(id);
      return {
        game,
        expansion: {
          id,
          name,
          maxPlayersChange: numberAt(values, indices.playersMaxChange, rowNumber, "max players change"),
          complexityChange: numberAt(values, indices.complexityChange, rowNumber, "complexity change"),
          notes: field(values, indices.notes),
          enabled: false
        }
      };
    }).filter(Boolean);
    if (!expansions.length) throw new Error("No named expansions were found in the spreadsheet.");
    return expansions;
  }

  function getEffectiveGameStats(game) {
    const enabledExpansions = (game.expansions || []).filter((expansion) => expansion.enabled);
    const maxPlayersChange = enabledExpansions.reduce((total, expansion) => total + expansion.maxPlayersChange, 0);
    const complexityChange = enabledExpansions.reduce((total, expansion) => total + expansion.complexityChange, 0);
    return {
      playersMin: game.playersMin,
      playersMax: game.playersMax == null ? null : game.playersMax + maxPlayersChange,
      complexity: game.complexity == null
        ? null
        : Math.min(5, Math.max(1, Math.round((game.complexity + complexityChange) * 100) / 100))
    };
  }

  function applyExpansionRows(imported) {
    const previousExpansions = new Map();
    state.games.forEach((game) => {
      (game.expansions || []).forEach((expansion) => previousExpansions.set(expansion.id, expansion.enabled));
    });
    state.games.forEach((game) => { game.expansions = []; });
    imported.forEach(({ game, expansion }) => {
      expansion.enabled = previousExpansions.get(expansion.id) || false;
      game.expansions.push(expansion);
    });
  }

  function activateView(viewName) {
    $$(".tab").forEach((tab) => {
      const active = tab.dataset.view === viewName;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-current", active ? "page" : "false");
    });
    $$(".view").forEach((view) => {
      const active = view.id === `view-${viewName}`;
      view.classList.toggle("active", active);
      view.hidden = !active;
    });
    if (viewName === "wheel") renderWheel();
    if (viewName === "scores") renderScores();
  }

  function gameCard(game) {
    const stats = getEffectiveGameStats(game);
    const cover = findArtwork(game.name, game.artworkUrl);
    const imageMarkup = cover
      ? `<img loading="lazy" src="${escapeHtml(cover.url)}" alt="${escapeHtml(game.name)} box art">`
      : `<div class="cover-fallback">${escapeHtml(game.name)}</div>`;
    return `<article class="game-card" tabindex="0" role="button" data-game="${escapeHtml(game.name)}" aria-label="View details for ${escapeHtml(game.name)}">
      <div class="cover-wrap">${imageMarkup}${game.playedBefore ? `<span class="played-badge">Played</span>` : ""}</div>
      <h3 class="game-name">${escapeHtml(game.name)}</h3>
      <p class="game-meta">${escapeHtml(formatRange(stats.playersMin, stats.playersMax, " players"))} · ${escapeHtml(formatRange(game.playTimeMin, game.playTimeMax, " min"))}</p>
    </article>`;
  }

  function layoutGameCard(card, ratio) {
    const grid = $("#game-shelves");
    const gridStyle = window.getComputedStyle(grid);
    const columnCount = Number(gridStyle.getPropertyValue("--masonry-columns")) || 18;
    const baseSpan = Number(gridStyle.getPropertyValue("--tile-base-span")) || 3;
    const span = ratio < 0.82 ? baseSpan : ratio < 1.25 ? baseSpan + 1 : ratio < 1.65 ? baseSpan + 2 : baseSpan + 3;
    const previousSpan = Number(card.dataset.tileSpan);
    card.dataset.tileSpan = String(span);
    card.style.gridColumnEnd = `span ${span}`;
    const cover = card.querySelector(".cover-wrap");
    cover.style.aspectRatio = String(ratio);
    return previousSpan !== span;
  }

  function reflowShelves() {
    const grid = $("#game-shelves");
    const columnCount = Number(window.getComputedStyle(grid).getPropertyValue("--masonry-columns")) || 18;
    const cards = Array.from(grid.querySelectorAll(".game-card"));
    const shelves = [];
    let shelf = [];
    let remainingColumns = columnCount;
    cards.forEach((card) => {
      const span = Number(card.dataset.tileSpan) || 1;
      if (shelf.length > 0 && span > remainingColumns) {
        shelves.push(shelf);
        shelf = [];
        remainingColumns = columnCount;
      }
      shelf.push(card);
      remainingColumns -= span;
    });
    if (shelf.length > 0) shelves.push(shelf);

    grid.replaceChildren();
    shelves.forEach((cardsOnShelf) => {
      const shelfRow = document.createElement("div");
      shelfRow.className = "game-shelf-row";
      cardsOnShelf.forEach((card) => shelfRow.appendChild(card));
      const rail = document.createElement("div");
      rail.className = "shelf-rail";
      rail.setAttribute("aria-hidden", "true");
      shelfRow.appendChild(rail);
      grid.appendChild(shelfRow);
    });
  }

  let shelfReflowFrame = 0;
  function scheduleShelfReflow() {
    if (shelfReflowFrame) return;
    shelfReflowFrame = window.requestAnimationFrame(() => {
      shelfReflowFrame = 0;
      reflowShelves();
    });
  }

  function renderCollection() {
    const query = normalize($("#search-input").value);
    const sortBy = $("#sort-select").value;
    const filtered = state.games.filter((game) => !query || normalize(`${game.name} ${game.description} ${game.notes}`).includes(query));
    filtered.sort((left, right) => {
      if (sortBy === "players") return (getEffectiveGameStats(left).playersMin || 0) - (getEffectiveGameStats(right).playersMin || 0) || left.name.localeCompare(right.name);
      if (sortBy === "time") return (left.playTimeMax || Infinity) - (right.playTimeMax || Infinity) || left.name.localeCompare(right.name);
      if (sortBy === "complexity") return (getEffectiveGameStats(left).complexity || Infinity) - (getEffectiveGameStats(right).complexity || Infinity) || left.name.localeCompare(right.name);
      return left.name.localeCompare(right.name);
    });
    state.visibleGames = filtered;
    $("#game-shelves").innerHTML = filtered.map(gameCard).join("");
    $("#empty-state").hidden = filtered.length !== 0;
    $("#result-count").textContent = `${filtered.length} ${filtered.length === 1 ? "GAME" : "GAMES"}`;
    $("#total-count").textContent = state.games.length;
    $("#solo-count").textContent = state.games.filter((game) => game.playersMin === 1).length;
    $("#quick-count").textContent = state.games.filter((game) => game.playTimeMax > 0 && game.playTimeMax < 30).length;
    const cards = $$("#game-shelves .game-card");
    cards.forEach((card) => layoutGameCard(card, 0.78));
    reflowShelves();
    cards.forEach((card) => {
      const open = () => showGame(state.games.find((game) => game.name === card.dataset.game));
      card.addEventListener("click", open);
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      });
      const image = card.querySelector("img");
      const applyImageLayout = () => {
        const ratio = image && image.naturalWidth && image.naturalHeight
          ? image.naturalWidth / image.naturalHeight
          : 0.78;
        if (layoutGameCard(card, ratio)) scheduleShelfReflow();
      };
      if (image) {
        image.addEventListener("load", applyImageLayout, { once: true });
        if (image.complete && image.naturalWidth > 0) applyImageLayout();
        else layoutGameCard(card, 0.78);
      } else {
        layoutGameCard(card, 0.78);
      }
    });
  }

  let resizeFrame = 0;
  window.addEventListener("resize", () => {
    window.cancelAnimationFrame(resizeFrame);
    resizeFrame = window.requestAnimationFrame(() => {
      $$("#game-shelves .game-card").forEach((card) => {
        const image = card.querySelector("img");
        const ratio = image && image.naturalWidth && image.naturalHeight
          ? image.naturalWidth / image.naturalHeight
          : 0.78;
        layoutGameCard(card, ratio);
      });
      reflowShelves();
    });
  });

  function showGame(game) {
    if (!game) return;
    const stats = getEffectiveGameStats(game);
    const cover = findArtwork(game.name, game.artworkUrl);
    const coverMarkup = cover
      ? `<img src="${escapeHtml(cover.url)}" alt="${escapeHtml(game.name)} box art">`
      : `<div class="cover-fallback">${escapeHtml(game.name)}</div>`;
    $("#dialog-content").innerHTML = `<div class="dialog-layout">
      <div class="dialog-cover">${coverMarkup}</div>
      <div class="dialog-details">
        <p class="eyebrow">ON YOUR SHELF</p>
        <h2 id="dialog-game-title">${escapeHtml(game.name)}</h2>
        <p id="dialog-game-description" class="description">${escapeHtml(game.description || "No description has been added yet.")}</p>
        <div class="detail-grid">
          <div class="detail"><span>PLAYERS</span><strong id="dialog-players">${escapeHtml(formatRange(stats.playersMin, stats.playersMax, ""))}</strong></div>
          <div class="detail"><span>PLAY TIME</span><strong>${escapeHtml(formatRange(game.playTimeMin, game.playTimeMax, " min"))}</strong></div>
          <div class="detail"><span>COMPLEXITY</span><strong id="dialog-complexity">${stats.complexity == null ? "Not listed" : `${escapeHtml(stats.complexity)} / 5`}</strong></div>
        </div>
        <label class="played-toggle">
          <input id="played-before-toggle" type="checkbox"${game.playedBefore ? " checked" : ""}>
          <span>We’ve played this game before</span>
        </label>
        ${(game.expansions || []).length ? `<section class="expansion-toggles" aria-labelledby="dialog-expansions-title">
          <h3 id="dialog-expansions-title">Owned expansions</h3>
          <p>Turn expansions on to apply their player and complexity changes.</p>
          ${(game.expansions || []).map((expansion) => `<label class="expansion-toggle">
            <input type="checkbox" data-expansion-id="${escapeHtml(expansion.id)}"${expansion.enabled ? " checked" : ""}>
            <span class="expansion-toggle-copy"><strong>${escapeHtml(expansion.name)}</strong>${expansion.notes ? `<small>${escapeHtml(expansion.notes)}</small>` : ""}</span>
            <span class="expansion-changes">${expansion.maxPlayersChange ? `${expansion.maxPlayersChange > 0 ? "+" : ""}${escapeHtml(expansion.maxPlayersChange)} players` : ""}${expansion.maxPlayersChange && expansion.complexityChange ? " · " : ""}${expansion.complexityChange ? `${expansion.complexityChange > 0 ? "+" : ""}${escapeHtml(expansion.complexityChange)} complexity` : ""}</span>
          </label>`).join("")}
        </section>` : ""}
        ${game.notes ? `<div class="notes-block"><span class="eyebrow">YOUR NOTES</span><p>${escapeHtml(game.notes)}</p></div>` : ""}
      </div>
    </div>`;
    $("#game-dialog").showModal();
    $("#played-before-toggle").addEventListener("change", async (event) => {
      game.playedBefore = event.currentTarget.checked;
      renderCollection();
      try {
        await persistCollection();
        showToast(game.playedBefore ? `Marked ${game.name} as played.` : `Marked ${game.name} as not played yet.`);
      } catch (error) {
        console.error("Could not sync the played status.", error);
        showToast(error instanceof Error ? error.message : "Could not sync the played status.");
      }
    });
    $$("#dialog-content .expansion-toggle input").forEach((input) => {
      input.addEventListener("change", async (event) => {
        const expansion = game.expansions.find((item) => item.id === event.currentTarget.dataset.expansionId);
        if (!expansion) return;
        expansion.enabled = event.currentTarget.checked;
        const updatedStats = getEffectiveGameStats(game);
        $("#dialog-players").textContent = formatRange(updatedStats.playersMin, updatedStats.playersMax, "");
        $("#dialog-complexity").textContent = updatedStats.complexity == null ? "Not listed" : `${updatedStats.complexity} / 5`;
        renderCollection();
        renderWheel();
        try {
          await persistCollection();
          showToast(`${expansion.name} ${expansion.enabled ? "enabled" : "disabled"} for ${game.name}.`);
        } catch (error) {
          console.error("Could not sync the expansion setting.", error);
          showToast(error instanceof Error ? error.message : "Could not sync the expansion setting.");
        }
      });
    });
  }

  function readNumber(id) {
    const value = $(`#${id}`).value.trim();
    if (!value) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function renderWheel() {
    const minPlayers = readNumber("players-min");
    const maxPlayers = readNumber("players-max");
    const maxTime = readNumber("time-max");
    const maxComplexity = readNumber("complexity-max");
    const playedFilter = $("#played-filter").value;
    state.wheelGames = state.games.filter((game) => {
      const stats = getEffectiveGameStats(game);
      if (minPlayers !== null && stats.playersMax !== null && stats.playersMax < minPlayers) return false;
      if (maxPlayers !== null && stats.playersMin !== null && stats.playersMin > maxPlayers) return false;
      const longestPlayTime = game.playTimeMax !== null ? game.playTimeMax : game.playTimeMin;
      if (maxTime !== null && longestPlayTime !== null && longestPlayTime > maxTime) return false;
      if (maxComplexity !== null && stats.complexity !== null && stats.complexity > maxComplexity) return false;
      if (playedFilter === "played" && !game.playedBefore) return false;
      if (playedFilter === "unplayed" && game.playedBefore) return false;
      return true;
    });
    $("#wheel-count").textContent = state.wheelGames.length;
    $("#wheel-empty").hidden = state.wheelGames.length > 0;
    $("#spin-button").disabled = state.wheelGames.length === 0 || state.spinning;
    const disk = $("#wheel-disk");
    if (state.wheelGames.length > 0) {
      const slice = 360 / state.wheelGames.length;
      const colors = ["#76866c", "#c98561", "#d4b37b", "#586d5b", "#bf9a76", "#8d795c", "#748d84", "#ba7051"];
      const stops = state.wheelGames.map((_, index) => `${colors[index % colors.length]} ${index * slice}deg ${(index + 1) * slice}deg`);
      disk.style.background = `conic-gradient(${stops.join(",")})`;
      disk.classList.remove("empty");
    } else {
      disk.style.background = "";
    }
  }

  function spinWheel() {
    if (state.spinning || state.wheelGames.length === 0) return;
    const selected = Math.floor(Math.random() * state.wheelGames.length);
    const slice = 360 / state.wheelGames.length;
    const targetAngle = 360 - (selected * slice + slice / 2);
    const currentAngle = ((state.wheelRotation % 360) + 360) % 360;
    const alignment = (targetAngle - currentAngle + 360) % 360;
    const target = state.wheelRotation + 360 * 5 + alignment;
    const disk = $("#wheel-disk");
    const button = $("#spin-button");
    state.spinning = true;
    state.resultGame = state.wheelGames[selected];
    button.disabled = true;
    $("#wheel-status").textContent = "THE FATES ARE DECIDING";
    $("#wheel-result").classList.remove("winner");
    $("#wheel-result-title").textContent = "What are we playing?";
    state.wheelRotation = target;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        disk.style.transform = `rotate(${target}deg)`;
      });
    });
    window.clearTimeout(state.spinTimer);
    state.spinTimer = window.setTimeout(() => {
      state.spinning = false;
      button.disabled = false;
      $("#wheel-status").textContent = "THE CHOICE IS MADE";
      $("#wheel-result").classList.add("winner");
      $("#wheel-result-title").textContent = state.resultGame.name;
      button.blur();
    }, 4650);
  }

  function renderScores() {
    const selectedGame = $("#result-game").value;
    const selectedGroup = $("#result-group").value;
    const selectedWinner = $("#result-winner").value;
    const selectedStatsGroup = $("#stats-group").value;
    const editingGroup = $("#group-select").value;
    const games = [...state.games].sort((a, b) => a.name.localeCompare(b.name));
    const groups = [...state.groups].sort((a, b) => a.name.localeCompare(b.name));
    $("#result-game").innerHTML = `<option value="">Choose a game…</option>${games.map((game) =>
      `<option value="${escapeHtml(game.name)}">${escapeHtml(game.name)}</option>`
    ).join("")}`;
    $("#result-game").value = games.some((game) => game.name === selectedGame) ? selectedGame : "";
    const validSelectedGroup = groups.some((group) => group.id === selectedGroup) ? selectedGroup : "";
    $("#result-group").innerHTML = `<option value="">No group — all-time only</option>${groups.map((group) =>
      `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name)}</option>`
    ).join("")}`;
    $("#result-group").value = validSelectedGroup;
    const selectedPlayerIds = validSelectedGroup
      ? groups.find((group) => group.id === validSelectedGroup).playerIds
      : state.players.map((player) => player.id);
    const eligiblePlayers = state.players.filter((player) => selectedPlayerIds.includes(player.id));
    $("#result-winner").innerHTML = `<option value="">No winner recorded</option>${eligiblePlayers
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((player) => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`)
      .join("")}`;
    $("#result-winner").value = eligiblePlayers.some((player) => player.id === selectedWinner) ? selectedWinner : "";

    $("#stats-group").innerHTML = `<option value="">All groups</option>${groups.map((group) =>
      `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name)}</option>`
    ).join("")}`;
    const statsGroup = groups.some((group) => group.id === selectedStatsGroup) ? selectedStatsGroup : "";
    $("#stats-group").value = statsGroup;

    $("#group-select").innerHTML = `<option value="">Create a new group…</option>${groups.map((group) =>
      `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name)}</option>`
    ).join("")}`;
    const groupBeingEdited = groups.find((group) => group.id === editingGroup);
    $("#group-select").value = groupBeingEdited ? groupBeingEdited.id : "";
    $("#group-name").value = groupBeingEdited ? groupBeingEdited.name : "";
    const sortedPlayers = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
    $("#group-members").innerHTML = sortedPlayers.length
      ? sortedPlayers.map((player) => `<label class="group-member">
          <input type="checkbox" value="${escapeHtml(player.id)}"${groupBeingEdited && groupBeingEdited.playerIds.includes(player.id) ? " checked" : ""}>
          <span>${escapeHtml(player.name)}</span>
        </label>`).join("")
      : `<span class="group-empty">Add players first.</span>`;
    $("#save-group-button").textContent = groupBeingEdited ? "Save group" : "Create group";
    $("#delete-group-button").disabled = !groupBeingEdited;

    const totalWins = (player) => {
      const savedWins = Number.isFinite(Number(player.legacyWins)) ? Number(player.legacyWins) : Number(player.wins) || 0;
      return savedWins + state.results.filter((result) => result.winnerId === player.id).length;
    };
    const ranked = [...state.players].sort((a, b) => totalWins(b) - totalWins(a) || a.name.localeCompare(b.name));
    $("#scores-empty").hidden = ranked.length > 0;
    $("#leaderboard").innerHTML = ranked.map((player, index) => `<div class="player-row">
      <span class="player-rank">${String(index + 1).padStart(2, "0")}</span>
      <span class="player-name">${escapeHtml(player.name)}</span>
      <span class="win-count"><strong>${totalWins(player)}</strong><span>${totalWins(player) === 1 ? "WIN" : "WINS"}</span></span>
      <span class="score-actions">
        <button class="remove-player" type="button" data-player="${escapeHtml(player.id)}" aria-label="Remove ${escapeHtml(player.name)}">×</button>
      </span>
    </div>`).join("");
    $$("#leaderboard button").forEach((button) => {
      button.addEventListener("click", () => removePlayer(button.dataset.player));
    });

    const scopedResults = statsGroup
      ? state.results.filter((result) => result.groupId === statsGroup)
      : state.results;
    const statsByGame = new Map();
    scopedResults.forEach((result) => {
      if (!statsByGame.has(result.gameName)) {
        statsByGame.set(result.gameName, { plays: 0, wins: new Map() });
      }
      const stats = statsByGame.get(result.gameName);
      stats.plays += 1;
      if (result.winnerName) {
        const winnerKey = result.winnerId || `name:${result.winnerName}`;
        const winner = stats.wins.get(winnerKey) || { name: result.winnerName, wins: 0 };
        winner.wins += 1;
        stats.wins.set(winnerKey, winner);
      }
    });
    const gameStats = [...statsByGame.entries()].sort((a, b) => b[1].plays - a[1].plays || a[0].localeCompare(b[0]));
    $("#recorded-play-count").textContent = scopedResults.length;
    $("#game-stats-empty").hidden = gameStats.length > 0;
    $("#game-stats").innerHTML = gameStats.map(([gameName, stats]) => {
      const winners = [...stats.wins.values()].sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name));
      const winnerMarkup = winners.length
        ? winners.map((winner) => `<span class="winner-chip">${escapeHtml(winner.name)} <b>${winner.wins}</b></span>`).join("")
        : `<span class="no-winner">No winner recorded</span>`;
      return `<div class="game-stat-row">
        <span class="game-stat-name">${escapeHtml(gameName)}</span>
        <span class="game-stat-plays"><strong>${stats.plays}</strong><small>${stats.plays === 1 ? "PLAY" : "PLAYS"}</small></span>
        <div class="game-winner-list">${winnerMarkup}</div>
      </div>`;
    }).join("");
  }

  function removePlayer(id) {
    const player = state.players.find((item) => item.id === id);
    if (!player) return;
    state.players = state.players.filter((item) => item.id !== id);
    state.groups.forEach((group) => {
      group.playerIds = group.playerIds.filter((playerId) => playerId !== id);
    });
    persistPlayers();
    persistGroups();
    renderScores();
  }

  function isValidGameList(games) {
    return Array.isArray(games) && games.length > 0 && games.every((game) => game && typeof game.name === "string" && game.name.length > 0);
  }

  function updateSyncInterface() {
    const accountButton = $("#account-button");
    const busy = syncPhase === "checking" || syncPhase === "saving";
    const collectionLocked = busy || Boolean(currentUser && syncPhase !== "ready");
    $("#import-button").disabled = collectionLocked;
    $("#expansions-button").disabled = collectionLocked;
    $("#artwork-button").disabled = collectionLocked;

    if (!supabaseClient) {
      accountButton.disabled = true;
      accountButton.textContent = "Sign-in requires Pages";
      $("#sync-caption").textContent = location.protocol === "file:" ? "Open the Pages URL to sync" : "Saved on this device";
      return;
    }

    accountButton.disabled = busy;
    if (syncPhase === "checking") {
      accountButton.textContent = "Connecting…";
      $("#sync-caption").textContent = "Connecting to your cloud shelf";
    } else if (syncPhase === "saving") {
      accountButton.textContent = "Syncing…";
      $("#sync-caption").textContent = "Saving your cloud library";
    } else if (currentUser) {
      accountButton.textContent = "Sign out";
      $("#sync-caption").textContent = syncPhase === "ready"
        ? `${state.games.length} games synced`
        : "Cloud sync needs attention";
    } else {
      accountButton.textContent = "Sign in to sync";
      $("#sync-caption").textContent = "Saved on this device";
    }
  }

  async function syncAuthenticatedUser(user, forceRefresh = false) {
    if (!forceRefresh && activeSyncUserId === user.id && syncPhase === "ready") return true;
    if (activeSyncUserId === user.id && activeSyncPromise) return activeSyncPromise;

    const requestId = ++authRequestId;
    activeSyncUserId = user.id;
    currentUser = user;
    syncPhase = "checking";
    updateSyncInterface();

    activeSyncPromise = (async () => {
      try {
        const { data, error } = await supabaseClient
          .from(COLLECTION_TABLE)
          .select("games")
          .eq("user_id", user.id)
          .maybeSingle();
        if (error) throw error;
        if (requestId !== authRequestId || currentUser?.id !== user.id) return false;

        if (data) {
          if (!isValidGameList(data.games)) throw new Error("The cloud library does not contain a valid game list.");
          state.games = data.games;
          persistCollectionLocally();
          renderCollection();
          renderWheel();
        } else {
          if (!isValidGameList(state.games)) throw new Error("This device has no valid library to seed the empty cloud collection.");
          const { error: insertError } = await supabaseClient
            .from(COLLECTION_TABLE)
            .insert({ user_id: user.id, games: state.games });
          if (insertError) throw insertError;
        }

        await loadBundledExpansions();
        if (requestId !== authRequestId || currentUser?.id !== user.id) return false;
        syncPhase = "ready";
        updateSyncInterface();
        return true;
      } catch (error) {
        console.error("Could not sync the library with Supabase.", error);
        if (requestId === authRequestId && currentUser?.id === user.id) {
          syncPhase = "error";
          updateSyncInterface();
          showToast("Cloud sync failed. Check the Supabase table, policies, and connection.");
        }
        return false;
      } finally {
        if (requestId === authRequestId) activeSyncPromise = null;
      }
    })();
    return activeSyncPromise;
  }

  function disconnectCloudUser() {
    authRequestId += 1;
    currentUser = null;
    activeSyncUserId = null;
    activeSyncPromise = null;
    syncPhase = "signed-out";
    updateSyncInterface();
  }

  function initializeCloudSync() {
    updateSyncInterface();
    if (!supabaseClient) {
      if (location.protocol !== "file:") loadBundledExpansions();
      return;
    }

    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        disconnectCloudUser();
      } else if (session && session.user && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        window.setTimeout(() => { syncAuthenticatedUser(session.user); }, 0);
      }
    });

    supabaseClient.auth.getSession().then(async ({ data, error }) => {
      if (error) throw error;
      if (data.session && data.session.user) {
        return syncAuthenticatedUser(data.session.user);
      }
      syncPhase = "signed-out";
      await loadBundledExpansions();
      updateSyncInterface();
      return null;
    }).catch((error) => {
      console.error("Could not check the Supabase sign-in session.", error);
      syncPhase = "error";
      updateSyncInterface();
      showToast("Could not check your cloud sign-in. The library remains on this device.");
    });
  }

  function setAuthMessage(message) {
    $("#auth-message").textContent = message;
  }

  async function signIn(event) {
    event.preventDefault();
    setAuthMessage("");
    const button = $("#auth-form").querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email: $("#auth-email").value.trim(),
        password: $("#auth-password").value
      });
      if (error) throw error;
      if (!data.user) throw new Error("Supabase did not return a signed-in user.");
      const synced = await syncAuthenticatedUser(data.user);
      if (synced) $("#auth-dialog").close();
      else setAuthMessage("You signed in, but the cloud library could not be loaded. Check the Supabase setup and try again.");
    } catch (error) {
      console.error("Could not sign in to Supabase.", error);
      setAuthMessage(error instanceof Error ? error.message : "Could not sign in.");
    } finally {
      button.disabled = false;
    }
  }

  async function createCloudAccount() {
    if (!$("#auth-form").reportValidity()) return;
    setAuthMessage("");
    const button = $("#create-account-button");
    button.disabled = true;
    try {
      const { data, error } = await supabaseClient.auth.signUp({
        email: $("#auth-email").value.trim(),
        password: $("#auth-password").value,
        options: { emailRedirectTo: window.location.href.split("#")[0] }
      });
      if (error) throw error;
      if (data.session && data.user) {
        const synced = await syncAuthenticatedUser(data.user);
        if (synced) $("#auth-dialog").close();
        else setAuthMessage("Your account was created, but the cloud library could not be loaded. Check the Supabase setup.");
      } else {
        setAuthMessage("Account created. Check your email to confirm it, then sign in here.");
      }
    } catch (error) {
      console.error("Could not create a Supabase account.", error);
      setAuthMessage(error instanceof Error ? error.message : "Could not create the account.");
    } finally {
      button.disabled = false;
    }
  }

  async function signOutFromCloud() {
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
      disconnectCloudUser();
    } catch (error) {
      console.error("Could not sign out from Supabase.", error);
      showToast(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  async function importCsv(file) {
    if (!file) return;
    try {
      const games = parseCsv(await file.text());
      if (!isValidGameList(games)) throw new Error("The spreadsheet does not contain a valid game list.");
      const previousGames = new Map(state.games.map((game) => [normalize(game.name), game]));
      games.forEach((game) => {
        const previousGame = previousGames.get(normalize(game.name));
        game.playedBefore = Boolean(previousGame && previousGame.playedBefore);
        game.expansions = previousGame && Array.isArray(previousGame.expansions) ? previousGame.expansions : [];
      });
      state.games = games;
      await persistCollection();
      renderCollection();
      renderWheel();
      showToast(`Updated your shelf with ${games.length} games.`);
    } catch (error) {
      console.error("Could not import the spreadsheet.", error);
      showToast(error instanceof Error ? error.message : "Could not import that spreadsheet.");
    } finally {
      $("#csv-input").value = "";
    }
  }

  async function importExpansionsCsv(file) {
    if (!file) return;
    try {
      const imported = parseExpansionCsv(await file.text(), state.games);
      applyExpansionRows(imported);
      await persistCollection();
      renderCollection();
      renderWheel();
      showToast(`Updated ${imported.length} expansions across your games.`);
    } catch (error) {
      console.error("Could not import the expansion spreadsheet.", error);
      showToast(error instanceof Error ? error.message : "Could not import that expansion spreadsheet.");
    } finally {
      $("#expansions-input").value = "";
    }
  }

  async function loadBundledExpansions() {
    if (location.protocol === "file:") return;
    try {
      if (!bundledExpansionCsvPromise) {
        bundledExpansionCsvPromise = fetch(BUNDLED_EXPANSIONS_URL).then((response) => {
          if (!response.ok) throw new Error(`Could not load the bundled expansion spreadsheet (${response.status}).`);
          return response.text();
        });
      }
      const imported = parseExpansionCsv(await bundledExpansionCsvPromise, state.games);
      applyExpansionRows(imported);
      persistCollectionLocally();
      renderCollection();
      renderWheel();
    } catch (error) {
      console.error("Could not load the bundled expansion spreadsheet.", error);
      showToast("Could not load bundled expansions. You can still use Update expansions.");
    }
  }

  function getArtworkUrl(file) {
    const relativePath = (file.webkitRelativePath || "").replace(/\\/g, "/");
    const pathParts = relativePath ? relativePath.split("/").filter(Boolean) : [file.name];
    const artworkFolderIndex = pathParts.findIndex((part) => part.toLowerCase() === "game images");
    const artworkPath = artworkFolderIndex >= 0
      ? ["Game Images", ...pathParts.slice(artworkFolderIndex + 1)]
      : ["Game Images", ...(pathParts.length > 1 ? pathParts.slice(1) : pathParts)];
    return artworkPath.map((part) => encodeURIComponent(part)).join("/");
  }

  async function matchArtworkFromFolder(files) {
    const candidates = Array.from(files)
      .filter((file) => /\.(avif|gif|jpe?g|png|webp)$/i.test(file.name))
      .map((file) => ({ name: file.name, url: getArtworkUrl(file) }));
    if (!candidates.length) {
      showToast("No supported artwork images were found in that folder.");
      return;
    }

    let matched = 0;
    let missing = 0;
    state.games.forEach((game) => {
      if (findArtwork(game.name, game.artworkUrl)) return;
      missing += 1;
      const cover = findArtwork(game.name, null, candidates);
      if (!cover) return;
      game.artworkUrl = cover.url;
      matched += 1;
    });

    await persistCollection();
    renderCollection();
    renderWheel();
    showToast(`Matched artwork to ${matched} of ${missing} games that needed covers.`);
  }

  $$(".tab").forEach((tab) => tab.addEventListener("click", () => activateView(tab.dataset.view)));
  $("#search-input").addEventListener("input", renderCollection);
  $("#sort-select").addEventListener("change", renderCollection);
  $("#import-button").addEventListener("click", () => $("#csv-input").click());
  $("#csv-input").addEventListener("change", (event) => importCsv(event.target.files[0]));
  $("#expansions-button").addEventListener("click", () => $("#expansions-input").click());
  $("#expansions-input").addEventListener("change", (event) => importExpansionsCsv(event.target.files[0]));
  $("#artwork-input").addEventListener("change", (event) => {
    if (event.target.files.length) {
      matchArtworkFromFolder(event.target.files).catch((error) => {
        console.error("Could not sync matched artwork.", error);
        showToast(error instanceof Error ? error.message : "Could not save the artwork matches.");
      });
    }
    event.target.value = "";
  });
  $("#artwork-button").addEventListener("click", () => $("#artwork-input").click());
  $("#account-button").addEventListener("click", () => {
    if (currentUser) {
      signOutFromCloud();
    } else if (supabaseClient) {
      setAuthMessage("");
      $("#auth-dialog").showModal();
    }
  });
  $("#auth-form").addEventListener("submit", signIn);
  $("#create-account-button").addEventListener("click", createCloudAccount);
  $(".auth-close").addEventListener("click", () => $("#auth-dialog").close());
  $("#auth-dialog").addEventListener("click", (event) => {
    if (event.target === $("#auth-dialog")) $("#auth-dialog").close();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && currentUser && syncPhase === "ready") {
      syncAuthenticatedUser(currentUser, true);
    }
  });
  $("#spin-button").addEventListener("click", spinWheel);
  ["players-min", "players-max", "time-max", "complexity-max", "played-filter"].forEach((id) => {
    $(`#${id}`).addEventListener("input", renderWheel);
    $(`#${id}`).addEventListener("change", renderWheel);
  });
  $("#clear-filters").addEventListener("click", () => {
    ["players-min", "players-max", "time-max", "complexity-max", "played-filter"].forEach((id) => { $(`#${id}`).value = ""; });
    renderWheel();
  });
  $("#player-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("#player-name").value.trim();
    if (!name) return;
    if (state.players.some((player) => player.name.toLowerCase() === name.toLowerCase())) {
      showToast("That player is already on the scoreboard.");
      return;
    }
    state.players.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, wins: 0 });
    persistPlayers();
    renderScores();
    event.currentTarget.reset();
    $("#player-name").focus();
  });
  $("#group-select").addEventListener("change", renderScores);
  $("#group-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("#group-name").value.trim();
    if (!name) return;
    const editingId = $("#group-select").value;
    if (state.groups.some((group) => group.id !== editingId && group.name.toLowerCase() === name.toLowerCase())) {
      showToast("A group with that name already exists.");
      return;
    }

    const playerIds = Array.from($("#group-members").querySelectorAll("input:checked"))
      .map((input) => input.value)
      .filter((id) => state.players.some((player) => player.id === id));
    const previousGroups = state.groups.map((group) => ({ ...group, playerIds: [...group.playerIds] }));
    if (editingId) {
      const group = state.groups.find((item) => item.id === editingId);
      if (!group) return;
      group.name = name;
      group.playerIds = playerIds;
    } else {
      state.groups.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        playerIds
      });
    }

    if (!persistGroups()) {
      state.groups = previousGroups;
      return;
    }
    renderScores();
    showToast(editingId ? `Updated the ${name} group.` : `Created the ${name} group.`);
  });
  $("#delete-group-button").addEventListener("click", () => {
    const groupId = $("#group-select").value;
    const group = state.groups.find((item) => item.id === groupId);
    if (!group || !window.confirm(`Delete the ${group.name} group? Its past sessions will remain in all-time stats only.`)) return;

    const previousGroups = state.groups;
    const previousResults = state.results;
    state.groups = state.groups.filter((item) => item.id !== groupId);
    state.results = state.results.map((result) => result.groupId === groupId
      ? { ...result, groupId: null }
      : result);
    if (!persistResults()) {
      state.groups = previousGroups;
      state.results = previousResults;
      return;
    }
    if (!persistGroups()) {
      state.groups = previousGroups;
      state.results = previousResults;
      persistResults();
      return;
    }
    renderScores();
    showToast(`Deleted the ${group.name} group. Its sessions remain in all-time stats.`);
  });
  $("#result-group").addEventListener("change", renderScores);
  $("#stats-group").addEventListener("change", renderScores);
  $("#result-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const game = state.games.find((item) => item.name === $("#result-game").value);
    if (!game) {
      showToast("Choose a game to record.");
      return;
    }
    const winnerId = $("#result-winner").value;
    const winner = winnerId ? state.players.find((player) => player.id === winnerId) : null;
    const groupId = $("#result-group").value || null;
    const selectedGroup = groupId ? state.groups.find((item) => item.id === groupId) : null;
    if (groupId && !selectedGroup) {
      showToast("Choose a valid group or leave the group unselected.");
      return;
    }
    if (winnerId && (!winner || (selectedGroup && !selectedGroup.playerIds.includes(winner.id)))) {
      showToast("Choose a player in the selected group, or leave winner blank.");
      return;
    }
    const result = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      gameName: game.name,
      groupId,
      winnerId: winner ? winner.id : null,
      winnerName: winner ? winner.name : null,
      recordedAt: new Date().toISOString()
    };
    state.results.push(result);
    if (!persistResults()) {
      state.results.pop();
      return;
    }
    event.currentTarget.reset();
    renderScores();
    showToast(winner ? `Recorded ${winner.name}'s win in ${game.name}.` : `Recorded a play of ${game.name}.`);
  });
  $("#game-dialog").addEventListener("click", (event) => {
    if (event.target === $("#game-dialog")) $("#game-dialog").close();
  });
  $(".dialog-close").addEventListener("click", () => $("#game-dialog").close());
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("#game-dialog").open) $("#game-dialog").close();
  });

  renderCollection();
  renderWheel();
  renderScores();
  initializeCloudSync();
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js").catch((error) => {
        console.warn("Offline app support could not be enabled.", error);
      });
    });
  }
}());
