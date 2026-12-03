<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Discipline, GpxAnalysis, Slot } from '@accmaps/shared';
  import { DISCIPLINES, DISCIPLINE_LABELS, SLOTS, SLOT_LABELS } from '@accmaps/shared';
  import { analyseGpx, ApiRequestError, createRoute } from '../../../../lib/api.js';
  import ImportItemPreview from '../../../../lib/ImportItemPreview.svelte';
  import { formatKm } from '../../../../lib/format.js';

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

  const isGpx = (f: File) => f.name.toLowerCase().endsWith('.gpx');
  const busy = $derived(saving || items.some((i) => i.status === 'analysing'));
  const toSave = $derived(items.filter((i) => i.status === 'ready' || i.status === 'error'));
  const savable = $derived(items.filter((i) => i.analysis && i.status !== 'saved'));
  const savedCount = $derived(items.filter((i) => i.status === 'saved').length);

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
        item.discipline = a.suggestions.discipline ?? 'road';
        item.slots = [...a.suggestions.slots];
        item.status = 'ready';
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
    for (const item of toSave) {
      if (item.name.trim() === '') continue;
      item.status = 'saving';
      item.error = null;
      item.duplicate = false;
      try {
        await createRoute(item.file, {
          name: item.name.trim(),
          discipline: item.discipline,
          slots: item.slots,
        });
        item.status = 'saved';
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
  }

  const statusLabel = (i: Item) =>
    i.status === 'analysing'
      ? 'Lecture…'
      : i.status === 'saving'
        ? 'Enregistrement…'
        : i.status === 'saved'
          ? 'Enregistré'
          : null;
</script>

<svelte:head><title>Importer des parcours · Espace admin ACC</title></svelte:head>

<a class="back" href={resolve('/admin/routes')}>← Bibliothèque des parcours</a>
<h1 class="page-title">Importer un dossier de parcours</h1>

<section class="card">
  <h2>1 · Fichiers GPX</h2>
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
      <strong>Glissez un dossier ou des fichiers .gpx ici</strong>
      <span class="muted">
        Les sous-dossiers sont parcourus, les autres fichiers ignorés (10 Mo maximum par fichier).
      </span>
    </div>
    <label class="btn ghost">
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
    <label class="btn ghost">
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
      qui doit l'être avant d'enregistrer.
    </p>
    <ul class="items">
      {#each items as item (item.key)}
        {@const editable = item.status === 'ready' || item.status === 'error'}
        <li
          class="item"
          class:failed={item.status === 'error'}
          class:done={item.status === 'saved'}
        >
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
            <div class="fields">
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
                disabled={!editable}
                aria-label="Pratique de {item.file.name}"
              >
                {#each DISCIPLINES as d (d)}
                  <option value={d}>{DISCIPLINE_LABELS[d]}</option>
                {/each}
              </select>
              <div class="slots" role="group" aria-label="Créneaux de {item.file.name}">
                {#each SLOTS as s (s)}
                  <label class="chip" class:on={item.slots.includes(s)}>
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
          <div id="preview-{item.key}">
            {#if item.open && item.analysis}
              <ImportItemPreview analysis={item.analysis} fileName={item.file.name} />
            {/if}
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
  </div>
{/if}

<style>
  .card {
    margin-bottom: 16px;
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
</style>
