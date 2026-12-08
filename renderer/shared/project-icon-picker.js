import { createMonogramBadgeEl, createProjectIconEl } from "./project-icons.js";

const SEARCH_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="7.25" cy="7.25" r="4.5" stroke="currentColor" stroke-width="1.4"/><path d="m10.75 10.75 2.75 2.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M3.5 8.4 6.6 11.4 12.5 4.8" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function fileBaseName(filePath) {
  const s = String(filePath || "").replace(/\\/g, "/");
  const idx = s.lastIndexOf("/");
  return idx >= 0 ? s.slice(idx + 1) : s;
}

function buildFilePreviewUrl(worktree, filePath) {
  return `/__mod__/project-icon?mode=file&root=${encodeURIComponent(worktree)}&file=${encodeURIComponent(filePath)}`;
}

function formatImageCount(count, lang) {
  if (lang === "en") return count === 1 ? "1 image" : `${count} images`;
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} изображение`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} изображения`;
  return `${count} изображений`;
}

/**
 * Mounts the gogigrav-style project icon picker inside DialogEditProject.
 * Returns `{ save(), destroy() }`.
 */
export function mountProjectIconPicker(container, { worktree, getProjectName, getLang } = {}) {
  const api = typeof window !== "undefined" ? window.multitoolMod : null;
  const lang = () => (typeof getLang === "function" && getLang() === "en" ? "en" : "ru");
  const t = (ru, en) => (lang() === "en" ? en : ru);
  const projectName = () => {
    const raw = typeof getProjectName === "function" ? getProjectName() : "";
    return raw && String(raw).trim() ? String(raw).trim() : fileBaseName(worktree) || "Project";
  };

  let destroyed = false;
  let initialOverride = "";
  let selectedOverride = "";
  let selectedPreviewUrl = null;
  let autoResolvedPath = null;
  let autoResolvedUrl = null;
  let allFiles = [];
  let matches = [];
  let activeIdx = 0;
  let filesReady = false;
  let filesError = "";

  const root = document.createElement("div");
  root.className = "mtm-proj-picker";
  root.setAttribute("data-mtm-project-icon-picker", "true");

  // Header row: label + "Use automatic" button
  const head = document.createElement("div");
  head.className = "mtm-proj-picker-head";

  const label = document.createElement("span");
  label.className = "mtm-proj-picker-label";
  label.textContent = t("Иконка", "Icon");

  const autoBtn = document.createElement("button");
  autoBtn.type = "button";
  autoBtn.className = "mtm-proj-picker-auto-btn";
  autoBtn.textContent = t("Автоматически", "Use automatic");
  autoBtn.disabled = true;

  head.appendChild(label);
  head.appendChild(autoBtn);

  // Current preview row
  const currentRow = document.createElement("div");
  currentRow.className = "mtm-proj-picker-current";

  const previewSlot = document.createElement("span");
  previewSlot.className = "mtm-proj-picker-preview";

  const currentMeta = document.createElement("div");
  currentMeta.className = "mtm-proj-picker-current-meta";

  const currentPrimary = document.createElement("div");
  currentPrimary.className = "mtm-proj-picker-current-primary";

  const currentSecondary = document.createElement("div");
  currentSecondary.className = "mtm-proj-picker-current-secondary";

  currentMeta.appendChild(currentPrimary);
  currentMeta.appendChild(currentSecondary);
  currentRow.appendChild(previewSlot);
  currentRow.appendChild(currentMeta);

  // Search box
  const searchWrap = document.createElement("div");
  searchWrap.className = "mtm-proj-picker-search";
  const searchIcon = document.createElement("span");
  searchIcon.className = "mtm-proj-picker-search-icon";
  searchIcon.innerHTML = SEARCH_SVG;

  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.className = "mtm-proj-picker-input";
  searchInput.placeholder = t("Поиск изображений в проекте…", "Search image files…");
  searchInput.autocomplete = "off";
  searchInput.spellcheck = false;

  searchWrap.appendChild(searchIcon);
  searchWrap.appendChild(searchInput);

  // List of project images
  const listEl = document.createElement("div");
  listEl.className = "mtm-proj-picker-list";
  listEl.setAttribute("role", "listbox");
  listEl.setAttribute("aria-label", t("Изображения проекта", "Project images"));

  // Footer row: count + Browse button
  const footer = document.createElement("div");
  footer.className = "mtm-proj-picker-footer";

  const statusEl = document.createElement("span");
  statusEl.className = "mtm-proj-picker-status";
  statusEl.textContent = t("Индексация изображений…", "Indexing project images…");

  const browseBtn = document.createElement("button");
  browseBtn.type = "button";
  browseBtn.className = "mtm-proj-picker-browse-btn";
  browseBtn.textContent = t("Обзор…", "Browse…");

  footer.appendChild(statusEl);
  footer.appendChild(browseBtn);

  // Error line
  const errorEl = document.createElement("div");
  errorEl.className = "mtm-proj-picker-error";
  errorEl.hidden = true;

  root.appendChild(head);
  root.appendChild(currentRow);
  root.appendChild(searchWrap);
  root.appendChild(listEl);
  root.appendChild(footer);
  root.appendChild(errorEl);
  container.appendChild(root);

  function setError(msg) {
    if (msg) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
  }

  function renderPreview() {
    if (destroyed) return;
    const isCustom = Boolean(selectedOverride);
    autoBtn.disabled = !isCustom;

    const previewUrl = isCustom ? selectedPreviewUrl : autoResolvedUrl;
    const iconNode = createProjectIconEl(
      { worktree, name: projectName(), icon: null },
      24,
      { urlOverride: previewUrl }
    );
    previewSlot.replaceChildren(iconNode);

    if (isCustom) {
      currentPrimary.textContent = fileBaseName(selectedOverride);
      currentSecondary.textContent = selectedOverride;
      currentSecondary.title = selectedOverride;
    } else {
      currentPrimary.textContent = t("Автоматически", "Automatic");
      if (autoResolvedPath) {
        const sub = `${t("Найдено", "Detected")}: ${autoResolvedPath}`;
        currentSecondary.textContent = sub;
        currentSecondary.title = autoResolvedPath;
      } else {
        currentSecondary.textContent = t("Монограмма по названию", "Monogram from project name");
        currentSecondary.title = "";
      }
    }
  }

  function updateRowSelectionState() {
    const rows = listEl.querySelectorAll(".mtm-proj-picker-row");
    rows.forEach((row, idx) => {
      const focused = idx === activeIdx;
      const file = matches[idx];
      const chosen = Boolean(selectedOverride && file === selectedOverride);
      row.classList.toggle("mtm-proj-picker-row-focused", focused);
      row.classList.toggle("mtm-proj-picker-row-selected", chosen);
      row.setAttribute("aria-selected", chosen ? "true" : "false");
    });
    const focusedRow = rows[activeIdx];
    focusedRow?.scrollIntoView?.({ block: "nearest" });
  }

  function selectFile(filePath, previewUrl = null) {
    setError("");
    selectedOverride = typeof filePath === "string" ? filePath.trim() : "";
    if (!selectedOverride) {
      selectedPreviewUrl = null;
    } else {
      selectedPreviewUrl = previewUrl || buildFilePreviewUrl(worktree, selectedOverride);
    }
    renderPreview();
    updateRowSelectionState();
  }

  function renderList() {
    if (destroyed) return;
    const needle = searchInput.value.trim().replace(/\\/g, "/").toLowerCase();
    matches = needle
      ? allFiles.filter((file) => file.toLowerCase().includes(needle))
      : allFiles.slice();

    listEl.replaceChildren();
    activeIdx = matches.length > 0 ? 0 : -1;

    if (!filesReady) {
      statusEl.textContent = t("Индексация изображений…", "Indexing project images…");
      const empty = document.createElement("div");
      empty.className = "mtm-proj-picker-empty";
      empty.textContent = statusEl.textContent;
      listEl.appendChild(empty);
      return;
    }

    if (filesError) {
      statusEl.textContent = filesError;
      const empty = document.createElement("div");
      empty.className = "mtm-proj-picker-empty";
      empty.textContent = filesError;
      listEl.appendChild(empty);
      return;
    }

    if (allFiles.length === 0) {
      statusEl.textContent = t("Изображения в проекте не найдены", "No image files found");
      const empty = document.createElement("div");
      empty.className = "mtm-proj-picker-empty";
      empty.textContent = statusEl.textContent;
      listEl.appendChild(empty);
      return;
    }

    if (matches.length === 0) {
      statusEl.textContent = t("Нет совпадений", "No matching images");
      const empty = document.createElement("div");
      empty.className = "mtm-proj-picker-empty";
      empty.textContent = statusEl.textContent;
      listEl.appendChild(empty);
      return;
    }

    statusEl.textContent = formatImageCount(matches.length, lang());

    const frag = document.createDocumentFragment();
    matches.forEach((file, idx) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "mtm-proj-picker-row";
      row.setAttribute("role", "option");
      const chosen = Boolean(selectedOverride && file === selectedOverride);
      if (chosen) row.classList.add("mtm-proj-picker-row-selected");
      if (idx === activeIdx) row.classList.add("mtm-proj-picker-row-focused");
      row.setAttribute("aria-selected", chosen ? "true" : "false");

      const thumbWrap = document.createElement("span");
      thumbWrap.className = "mtm-proj-picker-thumb";
      const img = document.createElement("img");
      img.className = "mtm-proj-icon-img";
      img.loading = "lazy";
      img.decoding = "async";
      img.width = 20;
      img.height = 20;
      img.alt = "";
      img.src = buildFilePreviewUrl(worktree, file);
      img.addEventListener("error", () => {
        if (img.parentNode) {
          img.replaceWith(createMonogramBadgeEl(fileBaseName(file), 20));
        }
      }, { once: true });
      thumbWrap.appendChild(img);

      const textCol = document.createElement("span");
      textCol.className = "mtm-proj-picker-row-text";
      const nameEl = document.createElement("span");
      nameEl.className = "mtm-proj-picker-row-name";
      nameEl.textContent = fileBaseName(file);
      const pathEl = document.createElement("span");
      pathEl.className = "mtm-proj-picker-row-path";
      pathEl.textContent = file;
      pathEl.title = file;
      textCol.appendChild(nameEl);
      textCol.appendChild(pathEl);

      const checkEl = document.createElement("span");
      checkEl.className = "mtm-proj-picker-row-check";
      checkEl.innerHTML = CHECK_SVG;

      row.appendChild(thumbWrap);
      row.appendChild(textCol);
      row.appendChild(checkEl);

      row.addEventListener("mouseenter", () => {
        activeIdx = idx;
        updateRowSelectionState();
      });
      row.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        activeIdx = idx;
        selectFile(file);
      });

      frag.appendChild(row);
    });

    listEl.appendChild(frag);
  }

  autoBtn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    selectFile("");
  });

  browseBtn.addEventListener("click", async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!api?.chooseProjectIconFile) return;
    setError("");
    browseBtn.disabled = true;
    try {
      const res = await api.chooseProjectIconFile(worktree);
      if (destroyed || !res || res.canceled) return;
      if (res.ok === false) {
        setError(res.error || t("Не удалось использовать выбранный файл как иконку", "Cannot use selected file as icon"));
        return;
      }
      if (res.path) {
        selectFile(res.path, res.previewUrl || null);
      }
    } catch (err) {
      if (!destroyed) {
        setError(err?.message || t("Не удалось выбрать файл", "Failed to choose file"));
      }
    } finally {
      if (!destroyed) browseBtn.disabled = false;
    }
  });

  searchInput.addEventListener("input", () => {
    renderList();
  });

  searchInput.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (matches.length > 0) {
        activeIdx = (activeIdx + 1) % matches.length;
        updateRowSelectionState();
      }
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (matches.length > 0) {
        activeIdx = activeIdx <= 0 ? matches.length - 1 : activeIdx - 1;
        updateRowSelectionState();
      }
    } else if (ev.key === "Enter") {
      if (activeIdx >= 0 && matches[activeIdx]) {
        ev.preventDefault();
        ev.stopPropagation();
        selectFile(matches[activeIdx]);
      }
    }
  });

  // Initial state render
  renderPreview();
  renderList();

  // Load current configured & automatic resolution
  if (worktree && api?.resolveProjectIcon) {
    Promise.all([
      api.resolveProjectIcon(worktree),
      api.resolveProjectIcon(worktree, "")
    ])
      .then(([currentRes, autoRes]) => {
        if (destroyed) return;
        if (autoRes && autoRes.found) {
          autoResolvedPath = autoRes.resolvedPath || null;
          autoResolvedUrl = autoRes.url || null;
        }
        if (currentRes) {
          initialOverride = typeof currentRes.override === "string" ? currentRes.override : "";
          selectedOverride = initialOverride;
          selectedPreviewUrl = initialOverride && currentRes.found ? currentRes.url : null;
        }
        renderPreview();
        updateRowSelectionState();
      })
      .catch(() => {
      });
  }

  // Index project image files
  if (worktree && api?.listProjectImages) {
    api
      .listProjectImages(worktree)
      .then((res) => {
        if (destroyed) return;
        filesReady = true;
        if (res?.ok && Array.isArray(res.files)) {
          allFiles = res.files;
          filesError = "";
        } else {
          allFiles = [];
          filesError = res?.error || "";
        }
        renderList();
      })
      .catch((err) => {
        if (destroyed) return;
        filesReady = true;
        allFiles = [];
        filesError = err?.message || "";
        renderList();
      });
  } else {
    filesReady = true;
    renderList();
  }

  return {
    async save() {
      if (destroyed || !worktree || !api?.setProjectIcon) {
        return { ok: true, unchanged: true };
      }
      if (selectedOverride === initialOverride) {
        return { ok: true, unchanged: true };
      }
      setError("");
      try {
        const res = await api.setProjectIcon(worktree, selectedOverride);
        if (!res || res.ok === false) {
          setError(res?.error || t("Не удалось сохранить иконку", "Failed to save icon"));
          return { ok: false };
        }
        initialOverride = selectedOverride;
        return { ok: true };
      } catch (err) {
        setError(err?.message || t("Не удалось сохранить иконку", "Failed to save icon"));
        return { ok: false };
      }
    },
    destroy() {
      destroyed = true;
    }
  };
}
