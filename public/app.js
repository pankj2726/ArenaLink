(() => {
  "use strict";

  const state = {
    uiToken: null,
    ownerConfigured: false,
    activeScreen: "unlock",
    selectedConvId: null,
    handoff: null,
  };

  const $ = (id) => document.getElementById(id);

  function showBanner(msg, kind = "ok") {
    const el = $("banner");
    el.textContent = msg;
    el.className = `banner ${kind}`;
    el.classList.remove("hidden");
  }

  function clearBanner() {
    $("banner").classList.add("hidden");
  }

  async function api(path, options = {}) {
    const headers = Object.assign(
      { "Content-Type": "application/json" },
      options.headers || {}
    );
    if (state.uiToken) {
      headers.Authorization = `Bearer ${state.uiToken}`;
    }
    const res = await fetch(path, {
      ...options,
      headers,
    });
    const contentType = res.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await res.json()
      : await res.text();
    if (!res.ok) {
      const msg =
        payload && typeof payload === "object" && payload.error
          ? payload.error.message
          : `Request failed (${res.status}).`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return payload;
  }

  function setUnlockedUI(unlocked) {
    const chip = $("vault-chip");
    chip.textContent = unlocked ? "Vault: unlocked" : "Vault: locked";
    chip.className = unlocked ? "chip chip-ok" : "chip";
    $("btn-lock-top").classList.toggle("hidden", !unlocked);
    $("main-nav").classList.toggle("hidden", !unlocked);
  }

  function showScreen(name) {
    clearBanner();
    state.activeScreen = name;
    document.querySelectorAll(".screen").forEach((sec) => {
      sec.classList.toggle("hidden", sec.id !== `screen-${name}`);
    });
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.screen === name);
    });
    if (name === "home") loadHome();
    else if (name === "direct") loadDirect();
    else if (name === "battle") loadBattles();
    else if (name === "import") loadImports();
    else if (name === "keys") loadKeys();
    else if (name === "clients") loadClients();
    else if (name === "sync") loadSync();
    else if (name === "settings") loadSettings();
  }

  function escapeEl(tag, text, className) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  function openTokenSheet(title, desc, value) {
    $("sheet-title").textContent = title;
    $("sheet-desc").textContent = desc;
    $("sheet-token").textContent = value;
    $("sheet-backdrop").classList.remove("hidden");
    $("btn-sheet-close").focus();
  }

  function closeSheet() {
    $("sheet-backdrop").classList.add("hidden");
    $("sheet-token").textContent = "";
  }

  async function loadHandoff() {
    try {
      const info = await api("/v1/arena/handoff");
      state.handoff = info;
      document.querySelectorAll(".arena-notice").forEach((el) => {
        el.textContent = info.notice;
      });
      const link = $("arena-handoff-link");
      link.href = info.url;
      link.textContent = `Open ${info.source_label}`;
      link.classList.remove("hidden");
    } catch {
      // ignore
    }
  }

  async function initStatus() {
    await loadHandoff();
    const status = await api("/v1/status");
    state.ownerConfigured = status.owner_configured;
    if (state.ownerConfigured) {
      $("unlock-heading").textContent = "Unlock vault";
      $("unlock-desc").textContent =
        "Enter your owner passphrase to unlock the encrypted vault in memory.";
      $("field-confirm").classList.add("hidden");
      $("btn-unlock-submit").textContent = "Unlock";
    } else {
      $("unlock-heading").textContent = "Create owner passphrase";
      $("unlock-desc").textContent =
        "Choose a passphrase of at least 12 characters. It derives the vault key in memory using scrypt and is never stored.";
      $("field-confirm").classList.remove("hidden");
      $("btn-unlock-submit").textContent = "Create and unlock";
    }
    setUnlockedUI(Boolean(state.uiToken));
    showScreen(state.uiToken ? "home" : "unlock");
  }

  async function handleUnlockSubmit(ev) {
    ev.preventDefault();
    const errEl = $("error-passphrase");
    errEl.classList.add("hidden");
    const passphrase = $("input-passphrase").value;
    const confirmVal = $("input-passphrase-confirm").value;

    try {
      if (!state.ownerConfigured) {
        if (passphrase.length < 12) {
          throw new Error("Passphrase must be at least 12 characters. Try again.");
        }
        if (passphrase !== confirmVal) {
          throw new Error("Passphrase did not match. Try again.");
        }
        await api("/v1/owner/setup", {
          method: "POST",
          body: JSON.stringify({ passphrase }),
        });
        state.ownerConfigured = true;
      }
      const res = await api("/v1/vault/unlock", {
        method: "POST",
        body: JSON.stringify({ passphrase }),
      });
      state.uiToken = res.ui_token;
      $("input-passphrase").value = "";
      $("input-passphrase-confirm").value = "";
      setUnlockedUI(true);
      showScreen("home");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    }
  }

  async function lockVault() {
    try {
      await api("/v1/vault/lock", { method: "POST" });
    } catch {
      // ignore
    }
    state.uiToken = null;
    state.selectedConvId = null;
    setUnlockedUI(false);
    await initStatus();
    showBanner("Vault locked. Derived key cleared from memory.", "ok");
  }

  // ---- Home ----
  async function loadHome() {
    try {
      const [status, providers, usage] = await Promise.all([
        api("/v1/status"),
        api("/v1/providers"),
        api("/v1/usage?days=7"),
      ]);
      $("home-version").textContent = `v${status.version}`;
      $("home-host").textContent = `${status.configured_host}:${status.configured_port}`;
      $("home-vault-state").textContent = status.vault === "unlocked" ? "Unlocked" : "Locked";
      $("home-kdf").textContent = `scrypt N=${status.scrypt_n || 32768}${status.last_derivation_ms !== null ? ` (${status.last_derivation_ms}ms)` : ""}`;
      $("home-workspace-stat").textContent = String(
        status.prompts_count + status.imports_count + status.battles_count
      );
      $("home-workspace-detail").textContent = `${status.prompts_count} prompts · ${status.imports_count} imports · ${status.battles_count} battles`;

      const pList = $("home-providers-list");
      pList.innerHTML = "";
      providers.forEach((p) => {
        const row = document.createElement("div");
        row.className = "item-row row-between";
        const left = document.createElement("div");
        left.appendChild(escapeEl("strong", p.name));
        left.appendChild(
          escapeEl(
            "div",
            p.connection_method === "manual"
              ? "Manual only — no API connections"
              : `${p.connections_count} connection(s)`,
            "hint"
          )
        );
        const chip = escapeEl("span", p.connection_method, "chip");
        row.appendChild(left);
        row.appendChild(chip);
        pList.appendChild(row);
      });

      $("home-usage-requests").textContent = String(usage.totals.requests);
      $("home-usage-limits").textContent = String(usage.totals.limit_events);
      $("home-usage-in").textContent = String(usage.totals.input_tokens);
      $("home-usage-out").textContent = String(usage.totals.output_tokens);
    } catch (err) {
      showBanner(err.message, "err");
    }
  }

  // ---- Direct ----
  async function loadDirect() {
    await Promise.all([loadConversations(), loadPrompts($("prompt-search").value)]);
  }

  async function loadConversations() {
    const list = $("conv-list");
    list.innerHTML = "";
    const convs = await api("/v1/conversations");
    if (convs.length === 0) {
      list.appendChild(escapeEl("p", "No local conversations yet.", "muted"));
      $("conv-detail").classList.add("hidden");
      return;
    }
    convs.forEach((c) => {
      const row = document.createElement("div");
      row.className = "item-row row-between";
      const btn = escapeEl("button", c.title, "btn btn-secondary btn-sm");
      btn.type = "button";
      btn.addEventListener("click", () => selectConversation(c.id));
      row.appendChild(btn);
      row.appendChild(escapeEl("span", `${c.message_count} msg`, "chip"));
      list.appendChild(row);
    });
    if (state.selectedConvId && convs.some((c) => c.id === state.selectedConvId)) {
      await selectConversation(state.selectedConvId);
    }
  }

  async function selectConversation(id) {
    state.selectedConvId = id;
    const conv = await api(`/v1/conversations/${id}`);
    $("conv-detail").classList.remove("hidden");
    $("conv-detail-title").textContent = conv.title;
    const box = $("conv-messages");
    box.innerHTML = "";
    if (conv.messages.length === 0) {
      box.appendChild(escapeEl("p", "No messages saved in this conversation.", "muted"));
    } else {
      conv.messages.forEach((m) => {
        const el = document.createElement("div");
        el.className = "item-row";
        el.appendChild(escapeEl("div", m.role.toUpperCase(), "label-mono"));
        el.appendChild(escapeEl("div", m.content, "pre-wrap"));
        box.appendChild(el);
      });
    }
  }

  async function loadPrompts(q = "") {
    const list = $("prompt-list");
    list.innerHTML = "";
    const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
    const prompts = await api(`/v1/prompts${qs}`);
    if (prompts.length === 0) {
      list.appendChild(escapeEl("p", "No prompts match your filter.", "muted"));
      return;
    }
    prompts.forEach((p) => {
      const row = document.createElement("div");
      row.className = "item-row";
      const head = document.createElement("div");
      head.className = "row-between";
      head.appendChild(escapeEl("strong", p.title));
      const del = escapeEl("button", "Delete", "btn btn-danger btn-sm");
      del.type = "button";
      del.addEventListener("click", async () => {
        await api(`/v1/prompts/${p.id}`, { method: "DELETE" });
        loadPrompts($("prompt-search").value);
      });
      head.appendChild(del);
      row.appendChild(head);
      row.appendChild(escapeEl("div", p.body, "pre-wrap spacer-top"));
      list.appendChild(row);
    });
  }

  // ---- Imports ----
  async function loadImports() {
    const list = $("import-list");
    list.innerHTML = "";
    const rows = await api("/v1/imports");
    if (rows.length === 0) {
      list.appendChild(escapeEl("p", "No manual imports saved yet.", "muted"));
      return;
    }
    rows.forEach((r) => {
      const card = document.createElement("div");
      card.className = "item-row";
      const head = document.createElement("div");
      head.className = "row-between";
      head.appendChild(escapeEl("strong", r.source_label));
      head.appendChild(escapeEl("span", r.model_label || "unlabeled model", "chip"));
      card.appendChild(head);
      card.appendChild(
        escapeEl("p", r.text.length > 260 ? `${r.text.slice(0, 260)}…` : r.text, "pre-wrap spacer-top")
      );
      list.appendChild(card);
    });
  }

  // ---- Battles ----
  async function loadBattles() {
    const [imports, battles, board] = await Promise.all([
      api("/v1/imports"),
      api("/v1/battles"),
      api("/v1/leaderboard"),
    ]);

    const selA = $("battle-imp-a");
    const selB = $("battle-imp-b");
    selA.innerHTML = "";
    selB.innerHTML = "";
    if (imports.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Save imports first";
      selA.appendChild(opt.cloneNode(true));
      selB.appendChild(opt);
    } else {
      imports.forEach((r, idx) => {
        const label = `${r.source_label}${r.model_label ? ` (${r.model_label})` : ""} — ${r.id.slice(0, 8)}`;
        const oa = document.createElement("option");
        oa.value = r.id;
        oa.textContent = label;
        const ob = oa.cloneNode(true);
        if (idx === 1) ob.selected = true;
        selA.appendChild(oa);
        selB.appendChild(ob);
      });
    }

    const list = $("battle-list");
    list.innerHTML = "";
    battles.forEach((b) => {
      const card = document.createElement("div");
      card.className = "card";
      const head = document.createElement("div");
      head.className = "row-between";
      head.appendChild(escapeEl("h4", b.prompt));
      head.appendChild(
        escapeEl("span", b.revealed ? `Voted: ${b.vote.toUpperCase()}` : "Blind", "chip")
      );
      card.appendChild(head);

      const cols = document.createElement("div");
      cols.className = "battle-cols";

      ["a", "b"].forEach((side) => {
        const pane = document.createElement("div");
        pane.className = "battle-pane";
        const label = b.revealed ? `${side.toUpperCase()} — ${b[side].source}` : `Response ${side.toUpperCase()}`;
        pane.appendChild(escapeEl("div", label, "battle-source"));
        pane.appendChild(escapeEl("div", b[side].text, "spacer-top"));
        cols.appendChild(pane);
      });
      card.appendChild(cols);

      if (!b.revealed) {
        const acts = document.createElement("div");
        acts.className = "actions";
        [
          ["a", "Vote A"],
          ["b", "Vote B"],
          ["tie", "Tie"],
          ["skip", "Skip"],
        ].forEach(([voteVal, text]) => {
          const btn = escapeEl(
            "button",
            text,
            voteVal === "a" || voteVal === "b" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"
          );
          btn.type = "button";
          btn.addEventListener("click", async () => {
            try {
              await api(`/v1/battles/${b.id}/vote`, {
                method: "POST",
                body: JSON.stringify({ vote: voteVal }),
              });
              showBanner("Vote recorded. Sources revealed.", "ok");
              loadBattles();
            } catch (err) {
              showBanner(err.message, "err");
            }
          });
          acts.appendChild(btn);
        });
        card.appendChild(acts);
      }
      list.appendChild(card);
    });

    const tbody = $("leaderboard-body");
    tbody.innerHTML = "";
    if (board.length === 0) {
      const tr = document.createElement("tr");
      const td = escapeEl("td", "No votes recorded yet.", "muted");
      td.colSpan = 3;
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      board.forEach((row) => {
        const tr = document.createElement("tr");
        tr.appendChild(escapeEl("td", row.source));
        tr.appendChild(escapeEl("td", String(row.votes_for), "mono"));
        tr.appendChild(escapeEl("td", String(row.battles), "mono"));
        tbody.appendChild(tr);
      });
    }
  }

  // ---- Keys ----
  async function loadKeys() {
    const container = $("providers-list");
    container.innerHTML = "";
    const providers = await api("/v1/providers");
    providers.forEach((p) => {
      const card = document.createElement("div");
      card.className = "card";
      const head = document.createElement("div");
      head.className = "row-between";
      head.appendChild(escapeEl("h3", p.name));
      head.appendChild(escapeEl("span", `method: ${p.connection_method}`, "chip"));
      card.appendChild(head);
      card.appendChild(escapeEl("p", p.terms_summary, "muted"));
      card.appendChild(
        escapeEl(
          "p",
          `Terms note date: ${p.terms_note_date || "pending review (CG-4)"} · Connections: ${p.connections_count}`,
          "hint mono"
        )
      );

      if (p.connections && p.connections.length > 0) {
        const stack = document.createElement("div");
        stack.className = "stack spacer-top";
        p.connections.forEach((c) => {
          const row = document.createElement("div");
          row.className = "item-row row-between";
          const info = document.createElement("div");
          info.appendChild(escapeEl("strong", c.label));
          info.appendChild(escapeEl("div", c.purpose, "hint"));
          const capText =
            c.spend_cap_usd !== null
              ? `Cap $${c.spend_cap_usd} (${c.cap_enforced ? "enforced" : "informational"})`
              : "No spend cap";
          info.appendChild(
            escapeEl(
              "div",
              `${capText} · Credits: ${c.remaining_credits}${c.last_error ? ` · Last error: ${c.last_error}` : ""}`,
              "hint mono"
            )
          );
          const right = document.createElement("div");
          right.className = "actions";
          right.appendChild(
            escapeEl("span", c.status, c.status === "limited" ? "chip chip-err" : "chip chip-ok")
          );
          const del = escapeEl("button", "Remove", "btn btn-danger btn-sm");
          del.type = "button";
          del.addEventListener("click", async () => {
            await api(`/v1/connections/${c.id}`, { method: "DELETE" });
            showBanner("Connection and encrypted key record removed.", "ok");
            loadKeys();
          });
          right.appendChild(del);
          row.appendChild(info);
          row.appendChild(right);
          stack.appendChild(row);
        });
        card.appendChild(stack);
      }
      container.appendChild(card);
    });
  }

  // ---- Clients ----
  async function loadClients() {
    const list = $("client-list");
    list.innerHTML = "";
    const clients = await api("/v1/clients");
    if (clients.length === 0) {
      list.appendChild(escapeEl("p", "No external client tokens created yet.", "muted"));
      return;
    }
    clients.forEach((c) => {
      const row = document.createElement("div");
      row.className = "item-row row-between";
      const left = document.createElement("div");
      left.appendChild(escapeEl("strong", c.name));
      left.appendChild(
        escapeEl("div", `${c.id} · scopes: ${c.scopes.join(", ")}`, "hint mono")
      );
      const right = document.createElement("div");
      right.className = "actions";
      if (c.revoked_at) {
        right.appendChild(escapeEl("span", "revoked", "chip chip-err"));
      } else {
        right.appendChild(escapeEl("span", "active", "chip chip-ok"));
        const rev = escapeEl("button", "Revoke token", "btn btn-danger btn-sm");
        rev.type = "button";
        rev.addEventListener("click", async () => {
          await api(`/v1/clients/${c.id}/revoke`, { method: "POST" });
          showBanner("Client token revoked immediately.", "ok");
          loadClients();
        });
        right.appendChild(rev);
      }
      row.appendChild(left);
      row.appendChild(right);
      list.appendChild(row);
    });
  }

  // ---- Sync ----
  async function loadSync() {
    const st = await api("/v1/sync/status");
    const chip = $("sync-chip");
    chip.textContent = st.charter_signed_at ? "Charter signed" : "Charter unsigned";
    chip.className = st.charter_signed_at ? "chip chip-ok" : "chip";
    $("sync-status-text").textContent = `Last synced: ${st.last_synced_at || "never"} · Stored count summaries: ${st.stored_summaries} · Remote Firebase: ${st.firebase_configured ? "configured" : "local preview mode"}`;
  }

  // ---- Settings ----
  async function loadSettings() {
    const st = await api("/v1/status");
    $("setting-host").value = st.configured_host;
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Event wiring ----
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => showScreen(btn.dataset.screen));
  });
  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => showScreen(btn.dataset.goto));
  });

  $("form-unlock").addEventListener("submit", handleUnlockSubmit);
  $("btn-lock-top").addEventListener("click", lockVault);
  $("btn-lock-settings").addEventListener("click", lockVault);
  $("btn-sheet-close").addEventListener("click", closeSheet);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("sheet-backdrop").classList.contains("hidden")) {
      closeSheet();
    }
  });

  $("btn-new-conv").addEventListener("click", async () => {
    const conv = await api("/v1/conversations", {
      method: "POST",
      body: JSON.stringify({ title: `Conversation ${new Date().toLocaleTimeString()}` }),
    });
    state.selectedConvId = conv.id;
    await loadConversations();
  });

  $("btn-delete-conv").addEventListener("click", async () => {
    if (!state.selectedConvId) return;
    await api(`/v1/conversations/${state.selectedConvId}`, { method: "DELETE" });
    state.selectedConvId = null;
    await loadConversations();
  });

  $("form-conv-message").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.selectedConvId) return;
    const role = $("conv-msg-role").value;
    const content = $("conv-msg-content").value.trim();
    if (!content) return;
    await api(`/v1/conversations/${state.selectedConvId}/messages`, {
      method: "POST",
      body: JSON.stringify({ role, content }),
    });
    $("conv-msg-content").value = "";
    await selectConversation(state.selectedConvId);
  });

  $("form-prompt").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/v1/prompts", {
        method: "POST",
        body: JSON.stringify({
          title: $("prompt-title").value,
          body: $("prompt-body").value,
        }),
      });
      $("prompt-title").value = "";
      $("prompt-body").value = "";
      loadPrompts($("prompt-search").value);
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("prompt-search").addEventListener("input", (e) => loadPrompts(e.target.value));

  $("form-import").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/v1/imports", {
        method: "POST",
        body: JSON.stringify({
          source_label: $("import-source").value,
          model_label: $("import-model").value,
          text: $("import-text").value,
        }),
      });
      $("import-text").value = "";
      showBanner("Import saved locally.", "ok");
      loadImports();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("form-battle").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/v1/battles/manual", {
        method: "POST",
        body: JSON.stringify({
          prompt: $("battle-prompt").value,
          a_import_id: $("battle-imp-a").value,
          b_import_id: $("battle-imp-b").value,
        }),
      });
      $("battle-prompt").value = "";
      showBanner("Blind battle created.", "ok");
      loadBattles();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("form-connection").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/v1/providers/openrouter/connections", {
        method: "POST",
        body: JSON.stringify({
          label: $("conn-label").value,
          purpose: $("conn-purpose").value,
          api_key: $("conn-key").value,
          spend_cap_usd: $("conn-cap").value ? Number($("conn-cap").value) : null,
          owner_confirmed: $("conn-confirm").checked,
        }),
      });
      $("conn-label").value = "";
      $("conn-purpose").value = "";
      $("conn-key").value = "";
      $("conn-cap").value = "";
      $("conn-confirm").checked = false;
      showBanner("Connection encrypted and saved in the vault.", "ok");
      loadKeys();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("form-client").addEventListener("submit", async (e) => {
    e.preventDefault();
    const scopes = [];
    if ($("scope-chat").checked) scopes.push("chat");
    if ($("scope-workspace").checked) scopes.push("workspace");
    if ($("scope-admin").checked) scopes.push("admin");
    try {
      const created = await api("/v1/clients", {
        method: "POST",
        body: JSON.stringify({ name: $("client-name").value, scopes }),
      });
      $("client-name").value = "";
      openTokenSheet(
        "Copy the client token now",
        "It will not be shown again. Only its SHA-256 digest is stored.",
        created.token
      );
      loadClients();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btn-sign-charter").addEventListener("click", async () => {
    try {
      await api("/v1/sync/charter", { method: "POST", body: JSON.stringify({ signed: true }) });
      showBanner("Charter signature recorded.", "ok");
      loadSync();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btn-sync-now").addEventListener("click", async () => {
    try {
      const res = await api("/v1/sync/now", { method: "POST" });
      $("sync-preview").classList.remove("hidden");
      $("sync-preview-json").textContent = JSON.stringify(res.preview_docs, null, 2);
      showBanner(`Synced ${res.synced_count} daily summary record(s) (counts only).`, "ok");
      loadSync();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btn-delete-summaries").addEventListener("click", async () => {
    try {
      const res = await api("/v1/sync/summaries", { method: "DELETE" });
      $("sync-preview").classList.add("hidden");
      showBanner(`Deleted ${res.removed} stored summary record(s).`, "ok");
      loadSync();
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btn-export-json").addEventListener("click", async () => {
    const data = await api("/v1/export?format=json");
    downloadFile("arenalink-export.json", JSON.stringify(data, null, 2), "application/json");
  });

  $("btn-export-md").addEventListener("click", async () => {
    const md = await api("/v1/export?format=md");
    downloadFile("arenalink-export.md", md, "text/markdown");
  });

  $("btn-vault-export").addEventListener("click", async () => {
    try {
      const jsonl = await api("/v1/vault/export", { method: "POST" });
      $("vault-backup-text").value = jsonl;
      showBanner("Encrypted vault backup generated.", "ok");
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btn-vault-import").addEventListener("click", async () => {
    try {
      const res = await api("/v1/vault/import", {
        method: "POST",
        body: JSON.stringify({ data: $("vault-backup-text").value }),
      });
      showBanner(`Restored ${res.records_imported} encrypted vault record(s).`, "ok");
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  initStatus().catch((err) => showBanner(err.message, "err"));
})();
