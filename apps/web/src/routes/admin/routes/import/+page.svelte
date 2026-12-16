<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { Discipline, GpxAnalysis, Slot } from '@accmaps/shared';
  import { DISCIPLINE_LABELS, SLOTS, SLOT_LABELS } from '@accmaps/shared';
  import { ENABLED_DISCIPLINES } from '../../../../lib/disciplines.js';
  import { analyseGpx, ApiRequestError, createRoute } from '../../../../lib/api.js';
  import ImportItemPreview from '../../../../lib/ImportItemPreview.svelte';
  import SlotTag from '../../../../lib/SlotTag.svelte';
  import { formatKm } from '../../../../lib/format.js';
  import { formatLongDate, parsePlanningContext, planningQuery } from '../../../../lib/planning.js';

  const MAX_BYTES = 10 * 1024 * 1024;

  type Status = 'analysing' | 'ready' | 'saving' | 'saved' | 'error';

  interface Item {
    key: number;
    file: File;
    status: Status;
    /** Analysis or save error, shown in the row */
    error: string | null;
    /** The save was refused because the file is already in the library */
    duplicate: boolean;
    analysis: GpxAnalysis | null;
    name: string;
    discipline: Discipline;
    slots: Slot[];
    /** Map preview expanded */
    open: boolean;
  }

  let items = $state<Item[]>([]);
  let nextKey = 0;
  let dragging = $state(false);
  let ignored = $state(0);
  let saving = $state(false);
  let submitted = $state(false);
  // Mobile: one parcours is unfolded at a time (the others show a summary)
  let expandedKey = $state<number | null>(null);

  // Coming from the planning panel: the calendar's discipline is imposed, the slot being filled is
  // ticked, and the first route saved goes back to that slot
  const planning = parsePlanningContext(page.url.searchParams);

  const isGpx = (f: File) => f.name.toLowerCase().endsWith('.gpx');
  const busy = $derived(saving || items.some((i) => i.status === 'analysing'));
  const toSave = $derived(items.filter((i) => i.status === 'ready' || i.status === 'error'));
  const savable = $derived(items.filter((i) => i.analysis && i.status !== 'saved'));
  const savedCount = $derived(items.filter((i) => i.status === 'saved').length);
  /** Files that will not be imported: not .gpx, or unreadable */
  const skipped = $derived(
    ignored + items.filter((i) => !i.analysis && i.status === 'error').length,
  );

  // The API suggests the same "next number" for every file of the batch (nothing is stored
  // until saving), so number the suggestions here, after the highest number already handed out.
  let lastSuggested = 0;
  function uniqueSuggestedName(suggested: string): string {
    const m = /^(.*?)(\d+)$/.exec(suggested);
    if (!m) return suggested;
    const n = Math.max(Number(m[2]), lastSuggested + 1);
    lastSuggested = n;
    return `${m[1]}${String(n).padStart(m[2].length, '0')}`;
  }

  async function add(files: File[], replace = false) {
    const gpx = files.filter(isGpx);
    ignored = files.length - gpx.length;
    // Picking a folder starts a new selection; picking files adds to the current one
    if (replace && !saving) {
      items = [];
      lastSuggested = 0;
    }
    // Skip files already in the list (same name and size), e.g. when a folder is picked twice
    const fresh = gpx.filter(
      (f) => !items.some((i) => i.file.name === f.name && i.file.size === f.size),
    );
    const added: Item[] = fresh.map((file) => ({
      key: nextKey++,
      file,
      status: 'analysing',
      error: null,
      duplicate: false,
      analysis: null,
      name: file.name.replace(/\.gpx$/i, ''),
      discipline: 'road',
      slots: [],
      open: false,
    }));
    items.push(...added);
    submitted = false;
    if (expandedKey === null || !items.some((i) => i.key === expandedKey)) {
      expandedKey = added[0]?.key ?? null;
    }
    // Sequential: one request at a time keeps the API responsive for other users
    for (const key of added.map((a) => a.key)) {
      const item = items.find((i) => i.key === key);
      if (!item) continue;
      if (item.file.size > MAX_BYTES) {
        item.status = 'error';
        item.error = 'Fichier trop volumineux (10 Mo maximum).';
        continue;
      }
      try {
        const a = await analyseGpx(item.file);
        item.analysis = a;
        item.name = uniqueSuggestedName(a.suggestions.name);
        item.discipline = planning?.discipline ?? a.suggestions.discipline ?? 'road';
        item.slots = [...new Set([...a.suggestions.slots, ...(planning ? [planning.slot] : [])])];
        item.status = 'ready';
        // A lone file: show its preview straight away, there is nothing else to look at
        if (items.length === 1) item.open = true;
      } catch (e) {
        item.status = 'error';
        item.error = e instanceof Error ? e.message : String(e);
      }
    }
  }

  /** Reads every file of a dropped entry, folders included. */
  async function filesOf(entry: FileSystemEntry): Promise<File[]> {
    if (entry.isFile) {
      return [await new Promise<File>((ok, ko) => (entry as FileSystemFileEntry).file(ok, ko))];
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const out: File[] = [];
    // readEntries returns at most ~100 entries per call: loop until empty
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, ko) => reader.readEntries(ok, ko));
      if (batch.length === 0) break;
      for (const child of batch) out.push(...(await filesOf(child)));
    }
    return out;
  }

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    const dt = e.dataTransfer;
    if (!dt) return;
    // Entries must be collected synchronously: the list is emptied after the first await
    const entries = [...dt.items]
      .map((i) => i.webkitGetAsEntry?.())
      .filter((x): x is FileSystemEntry => !!x);
    const files = entries.length ? (await Promise.all(entries.map(filesOf))).flat() : [...dt.files];
    // A dropped folder replaces the selection, dropped files are added to it
    await add(
      files,
      entries.some((e) => e.isDirectory),
    );
  }

  function remove(key: number) {
    items = items.filter((i) => i.key !== key);
  }

  function toggleSlot(item: Item, slot: Slot, on: boolean) {
    item.slots = on ? [...item.slots, slot] : item.slots.filter((s) => s !== slot);
  }

  async function saveAll() {
    submitted = true;
    if (items.some((i) => i.status === 'ready' && i.name.trim() === '')) return;
    saving = true;
    let firstCreated: number | null = null;
    for (const item of toSave) {
      if (item.name.trim() === '') continue;
      item.status = 'saving';
      item.error = null;
      item.duplicate = false;
      try {
        const created = await createRoute(item.file, {
          name: item.name.trim(),
          discipline: item.discipline,
          slots: item.slots,
        });
        item.status = 'saved';
        firstCreated ??= created.id;
      } catch (err) {
        item.status = 'error';
        if (err instanceof ApiRequestError && err.body?.code === 'duplicate') {
          item.duplicate = true;
          item.error = 'Déjà dans la bibliothèque (même fichier).';
        } else {
          item.error = err instanceof Error ? err.message : String(err);
        }
      }
    }
    saving = false;
    // Everything went through: back to the planning, with the new route chosen for the slot
    if (planning && firstCreated !== null && !items.some((i) => i.status === 'error')) {
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
      await goto(`${resolve('/admin/planification')}${planningQuery(planning, firstCreated)}`);
    }
  }

  /** "file.gpx · 39,3 km · 270 m D+ · Lecture…" under the name of a collapsed parcours (mobile) */
  const summaryLine = (i: Item) =>
    [
      i.file.name,
      i.analysis ? formatKm(i.analysis.distanceM) : null,
      i.analysis?.elevationGainM != null ? `${Math.round(i.analysis.elevationGainM)} m D+` : null,
      statusLabel(i),
    ]
      .filter(Boolean)
      .join(' · ');

  const saveHint = $derived(
    (skipped > 0
      ? `${skipped} fichier${skipped > 1 ? 's' : ''} ignoré${skipped > 1 ? 's' : ''} · `
      : '') + "vérifiez les créneaux avant d'enregistrer",
  );

  const statusLabel = (i: Item) =>
    i.status === 'analysing'
      ? 'Lecture…'
      : i.status === 'saving'
        ? 'Enregistrement…'
        : i.status === 'saved'
          ? 'Enregistré'
          : null;
</script>

<svelte:head><title>Importer des parcours · ACC Maps admin</title></svelte:head>

{#if planning}
  <a class="back" href={resolve('/admin/planification')}>← Planification</a>
{:else}
  <a class="back" href={resolve('/admin/routes')}>← Bibliothèque des parcours</a>
{/if}
<h1 class="page-title">
  <span class="d-only">Importer un dossier de parcours</span>
  <span class="m-only">Importer des parcours</span>
</h1>

<section class="card">
  <h2>1 · Fichiers GPX</h2>
  {#if planning}
    <p class="info">
      Pour la sortie du {formatLongDate(planning.date)} ({SLOT_LABELS[planning.slot]}) : le premier
      parcours enregistré y sera affecté.
    </p>
  {/if}
  <div
    class="drop"
    class:dragging
    role="group"
    aria-label="Zone de dépôt des fichiers GPX"
    ondragover={(e) => {
      e.preventDefault();
      dragging = true;
    }}
    ondragleave={() => (dragging = false)}
    ondrop={(e) => void onDrop(e)}
  >
    <div class="grow">
      <strong class="d-only">Glissez un dossier ou des fichiers .gpx ici</strong>
      <strong class="m-only">Choisissez un dossier ou plusieurs fichiers .gpx</strong>
      <span class="muted">
        Les sous-dossiers sont parcourus, les autres fichiers ignorés (10 Mo maximum par fichier).
      </span>
    </div>
    <label class="btn ghost pick-dir">
      <svg
        class="m-only"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      </svg>
      Choisir un dossier
      <input
        class="sr-only"
        type="file"
        webkitdirectory
        disabled={saving}
        onchange={(e) => {
          void add([...(e.currentTarget.files ?? [])], true);
          e.currentTarget.value = '';
        }}
      />
    </label>
    <label class="btn ghost pick-files">
      <svg
        class="m-only"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
        <path d="M14 3v5h5M12 17v-6M9 14l3 3 3-3" />
      </svg>
      Choisir des fichiers
      <input
        class="sr-only"
        type="file"
        multiple
        accept=".gpx,application/gpx+xml,application/xml,text/xml"
        disabled={saving}
        onchange={(e) => {
          void add([...(e.currentTarget.files ?? [])]);
          e.currentTarget.value = '';
        }}
      />
    </label>
    <span class="muted m-only ios">
      Sur iPhone, le choix d'un dossier n'est pas proposé : sélectionnez plusieurs fichiers dans
      l'app Fichiers.
    </span>
  </div>
  {#if ignored > 0}
    <p class="muted">
      {ignored} fichier{ignored > 1 ? 's' : ''} ignoré{ignored > 1 ? 's' : ''} (pas .gpx).
    </p>
  {/if}
</section>

{#if items.length > 0}
  <section class="card">
    <h2>2 · Vérifier les infos ({items.length})</h2>
    <p class="muted">
      Nom, pratique et créneaux sont pré-remplis d'après le fichier (nom, distance) : corrigez ce
      qui doit l'être avant d'enregistrer.<span class="m-only touch">
        Touchez un parcours pour corriger.
      </span>
    </p>
    <ul class="items">
      {#each items as item (item.key)}
        {@const editable = item.status === 'ready' || item.status === 'error'}
        <li
          class="item"
          class:failed={item.status === 'error'}
          class:done={item.status === 'saved'}
          class:collapsed={expandedKey !== item.key}
        >
          <!-- Mobile summary: tap to unfold the fields below -->
          <button
            type="button"
            class="summary m-only"
            aria-expanded={expandedKey === item.key}
            aria-controls="fields-{item.key}"
            onclick={() => (expandedKey = expandedKey === item.key ? null : item.key)}
          >
            <span class="summary-text">
              <strong>{item.analysis ? item.name : item.file.name.replace(/\.gpx$/i, '')}</strong>
              <span class="muted file-line">{summaryLine(item)}</span>
              {#if item.analysis && item.status !== 'saved'}
                <span class="summary-tags">
                  {#each SLOTS.filter((s) => item.slots.includes(s)) as s (s)}<SlotTag
                      slot={s}
                    />{/each}
                </span>
              {/if}
            </span>
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d={expandedKey === item.key ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
            </svg>
          </button>
          <div class="head">
            <span class="file">{item.file.name}</span>
            {#if item.analysis}
              <span class="muted">
                {formatKm(item.analysis.distanceM)}
                {#if item.analysis.elevationGainM !== null}· {Math.round(
                    item.analysis.elevationGainM,
                  )} m D+{/if}
              </span>
            {/if}
            {#if statusLabel(item)}<span class="badge">{statusLabel(item)}</span>{/if}
            {#if item.analysis}
              <button
                class="btn ghost small"
                type="button"
                aria-expanded={item.open}
                aria-controls="preview-{item.key}"
                onclick={() => (item.open = !item.open)}
              >
                {item.open ? "Masquer l'aperçu" : 'Aperçu'}
              </button>
            {/if}
            <button
              class="btn ghost small"
              type="button"
              disabled={saving && item.status !== 'error'}
              onclick={() => remove(item.key)}
              aria-label="Retirer {item.file.name} de la liste"
            >
              Retirer
            </button>
          </div>
          {#if item.duplicate}
            <p class="warning" role="alert"><span aria-hidden="true">⚠</span> {item.error}</p>
          {:else if item.error}<p class="error" role="alert">{item.error}</p>{/if}
          {#if item.analysis && item.status !== 'saved'}
            <div class="fields" id="fields-{item.key}">
              <input
                bind:value={item.name}
                maxlength="120"
                disabled={!editable}
                aria-label="Nom du parcours {item.file.name}"
                aria-invalid={submitted && item.name.trim() === ''}
                class:dashed={submitted && item.name.trim() === ''}
              />
              <select
                bind:value={item.discipline}
                disabled={!editable || !!planning}
                aria-label="Pratique de {item.file.name}"
              >
                {#each ENABLED_DISCIPLINES as d (d)}
                  <option value={d}>{DISCIPLINE_LABELS[d]}</option>
                {/each}
              </select>
              <div class="slots" role="group" aria-label="Créneaux de {item.file.name}">
                {#each SLOTS as s (s)}
                  <label class="chip slot slot-{s}" class:on={item.slots.includes(s)}>
                    <input
                      type="checkbox"
                      checked={item.slots.includes(s)}
                      disabled={!editable}
                      onchange={(e) => toggleSlot(item, s, e.currentTarget.checked)}
                    />
                    {SLOT_LABELS[s]}
                  </label>
                {/each}
              </div>
            </div>
          {/if}
          <div id="preview-{item.key}" class="preview">
            {#if item.open && item.analysis}
              <ImportItemPreview analysis={item.analysis} fileName={item.file.name} />
            {/if}
          </div>
          <div class="m-actions">
            {#if item.analysis}
              <button
                class="btn ghost"
                type="button"
                aria-expanded={item.open}
                aria-controls="preview-{item.key}"
                onclick={() => (item.open = !item.open)}
              >
                {item.open ? "Masquer l'aperçu" : 'Aperçu'}
              </button>
            {/if}
            <button
              class="btn danger"
              type="button"
              disabled={saving && item.status !== 'error'}
              onclick={() => remove(item.key)}
              aria-label="Retirer {item.file.name} de la liste"
            >
              Retirer
            </button>
          </div>
        </li>
      {/each}
    </ul>
  </section>

  <div class="actions">
    {#if savedCount > 0}
      <span class="muted">{savedCount} enregistré{savedCount > 1 ? 's' : ''}.</span>
      <a class="btn ghost" href={resolve('/admin/routes')}>Voir la bibliothèque</a>
    {/if}
    <button class="btn" type="button" disabled={busy || toSave.length === 0} onclick={saveAll}>
      {saving ? 'Enregistrement…' : `Enregistrer ${savable.length} parcours`}
    </button>
    <span class="muted m-only hint">{saveHint}</span>
  </div>
{/if}

<style>
  .card {
    margin-bottom: 16px;
  }
  .info {
    margin: 0 0 12px;
    padding: 10px 14px;
    border-radius: 16px;
    background: var(--voile);
    border: 1px solid var(--bleu-clair);
    font-size: 14px;
  }
  .m-only,
  .m-actions,
  .summary {
    display: none;
  }
  .drop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
    padding: 14px;
    border-radius: 16px;
    border: 1.5px dashed var(--bleu-clair);
    background: var(--voile);
  }
  .drop.dragging {
    border-color: var(--bleu-profond);
    background: var(--bleu-clair);
  }
  .grow {
    flex: 1;
    min-width: 200px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .item {
    border: 1px solid var(--bleu-clair);
    border-radius: 16px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .item.failed {
    border: 1.5px dashed var(--bleu-profond);
  }
  /* Warning: filled deep blue with white text, the strongest contrast of the palette */
  .warning {
    margin: 0;
    padding: 8px 14px;
    border-radius: 16px;
    background: var(--bleu-profond);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
  }
  .item.done {
    background: var(--voile);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .file {
    font-weight: 700;
    overflow-wrap: anywhere;
    flex: 1;
    min-width: 160px;
  }
  .badge {
    border: 1px solid var(--bleu-profond);
    border-radius: 20px;
    padding: 2px 10px;
    font-size: 12px;
  }
  .small {
    min-height: 44px;
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .fields input:not([type='checkbox']),
  select {
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 12px;
    font: inherit;
    font-size: 15px;
    color: inherit;
    background: #fff;
  }
  .fields input:not([type='checkbox']) {
    flex: 1 1 260px;
    min-width: 0;
  }
  .fields input.dashed {
    border: 1.5px dashed var(--bleu-profond);
  }
  .slots {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    box-sizing: border-box;
    padding: 0 14px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    font-size: 14px;
    cursor: pointer;
  }
  .chip.on {
    border: 2px solid var(--bleu-profond);
    padding: 0 13px;
    font-weight: 700;
  }
  .chip:has(:focus-visible) {
    outline: 3px solid var(--bleu-clair);
    outline-offset: 2px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 6px 0;
  }

  /* Mobile: stacked pick buttons, parcours that unfold one at a time, save bar fixed at the bottom */
  @media (max-width: 800px) {
    .d-only {
      display: none;
    }
    .touch {
      margin-left: 0.3em;
    }
    .m-only {
      display: inline;
    }
    .card {
      margin-bottom: 12px;
    }
    .drop {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }
    .grow {
      min-width: 0;
    }
    .drop .btn {
      height: 48px;
      justify-content: center;
      font-size: 15px;
    }
    .pick-files {
      order: 1;
      background: var(--bleu-profond);
      color: #fff;
      border-color: var(--bleu-profond);
    }
    .pick-dir {
      order: 2;
      border-color: var(--bleu-profond);
    }
    .ios {
      order: 3;
    }
    svg.m-only {
      display: block;
    }
    .items {
      gap: 8px;
    }
    .item {
      padding: 0;
      gap: 0;
      border-radius: 14px;
      overflow: hidden;
    }
    .item:not(.collapsed) {
      border: 2px solid var(--bleu-profond);
    }
    .item.failed {
      border: 1.5px dashed var(--bleu-profond);
    }
    .summary {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 56px;
      padding: 10px 12px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .summary-text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .summary-text strong {
      font-size: 15px;
    }
    .file-line {
      overflow-wrap: anywhere;
    }
    .summary-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .head {
      display: none;
    }
    .item > p {
      margin: 0 12px 8px;
    }
    .fields {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      padding: 4px 12px 12px;
      gap: 12px;
    }
    .fields input:not([type='checkbox']),
    select {
      flex: none;
      width: 100%;
      font-size: 16px;
    }
    .slots {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .chip {
      gap: 6px;
      padding: 0 10px;
      white-space: nowrap;
    }
    .chip.slot {
      border-color: var(--slot-border);
    }
    .chip.slot.on {
      background: var(--slot-bg);
      color: var(--slot-fg);
      border-color: var(--slot-border);
      border-width: 1.5px;
      padding: 0 10px;
    }
    .items {
      /* Room so the last parcours is not hidden behind the floating save bar */
      margin-bottom: 110px;
    }
    .preview {
      padding: 0 12px;
    }
    .m-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      padding: 12px 12px 14px;
    }
    .m-actions:has(> :only-child) {
      grid-template-columns: 1fr;
    }
    .m-actions .btn {
      justify-content: center;
    }
    .item.collapsed .fields,
    .item.collapsed .preview,
    .item.collapsed .m-actions {
      display: none;
    }
    .item:not(.collapsed) .m-actions {
      display: grid;
    }
    /* Items without an analysis (unreadable file) have nothing to unfold: keep the actions visible */
    .item.failed.collapsed .m-actions:has(> :only-child) {
      display: grid;
    }
    .actions {
      position: fixed;
      left: 0;
      right: 0;
      /* Float just above the admin tab bar (fixed at the bottom, ~64 px tall) */
      bottom: calc(64px + env(safe-area-inset-bottom, 0px));
      z-index: 16;
      flex-direction: column;
      align-items: stretch;
      justify-content: flex-start;
      gap: 6px;
      padding: 10px 16px;
      background: #fff;
      border-top: 1px solid var(--bleu-clair);
    }
    .actions .btn {
      height: 48px;
      justify-content: center;
      font-size: 15px;
    }
    .actions .muted {
      text-align: center;
    }
    .hint {
      display: block;
    }
  }
</style>
