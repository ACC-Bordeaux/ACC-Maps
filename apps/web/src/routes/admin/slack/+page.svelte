<script lang="ts">
  import Loader from '../../../lib/Loader.svelte';
  import { onMount } from 'svelte';
  import {
    DISCIPLINE_LABELS,
    GROUP_RIDE_DAYS,
    GROUP_RIDE_DAY_LABELS,
    SLACK_MAX_SEND_OFFSET_DAYS,
    slackTemplateVariables,
    type Discipline,
    type GroupRideDay,
    type SlackChannel,
    type SlackPreview,
    type SlackSettings,
    type SlackStatus,
  } from '@accmaps/shared';
  import {
    ApiRequestError,
    clearSlackSettings,
    getSlackStatus,
    listSlackChannels,
    listSlackSettings,
    previewSlackMessage,
    saveSlackSettings,
    sendSlackTest,
  } from '../../../lib/api.js';
  import { ENABLED_DISCIPLINES } from '../../../lib/disciplines.js';
  import ConfirmDialog from '../../../lib/ConfirmDialog.svelte';
  import Toast from '../../../lib/Toast.svelte';

  interface Draft {
    channelId: string;
    sendOffsetDays: number;
    sendTime: string;
    template: string;
  }

  const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  /** Weekday (0 = Sunday) of each group ride day. */
  const DAY_WEEKDAY: Record<GroupRideDay, number> = { wed: 3, sat: 6, sun: 0 };
  const OFFSET_LABELS = [
    'Jour J · le jour même',
    'J-1 · la veille',
    'J-2 · 2 jours avant',
    'J-3 · 3 jours avant',
  ];
  const TEST_CHANNEL = /^#?[a-z0-9][a-z0-9_-]+$/i;

  let status = $state<SlackStatus | null>(null);
  let channels = $state<SlackChannel[]>([]);
  let settings = $state<SlackSettings[]>([]);
  let drafts = $state<Record<string, Draft>>({});
  let loading = $state(true);
  let loadError = $state<string | null>(null);

  let discipline = $state<Discipline>('road');
  let day = $state<GroupRideDay>('wed');
  /** The user pressed "Enregistrer": show what is missing */
  let tried = $state(false);
  let saving = $state(false);

  let preview = $state<SlackPreview | null>(null);
  let toast = $state<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  let testOpen = $state(false);
  let testChannel = $state('');
  let testBusy = $state(false);
  let stopOpen = $state(false);
  let stopBusy = $state(false);

  const key = (d: Discipline, g: GroupRideDay) => `${d}/${g}`;
  const draft = $derived(drafts[key(discipline, day)]);
  const saved = $derived(settings.find((s) => s.discipline === discipline && s.day === day));
  const configured = $derived(status?.configured === true);
  const dayVariables = $derived(slackTemplateVariables(day));
  const missing = $derived(draft ? dayVariables.filter((v) => !draft.template.includes(v)) : []);
  const showMissing = $derived(tried && missing.length > 0);
  const showNoChannel = $derived(tried && !!draft && !draft.channelId);
  const dayLower = $derived(GROUP_RIDE_DAY_LABELS[day].toLowerCase());
  /** The chosen channel is known to the workspace but the app is not in it yet */
  const notInvited = $derived(channels.find((c) => c.id === draft?.channelId)?.isMember === false);
  /** The saved channel may not be in the (public, non archived) list any more: keep it selectable */
  const options = $derived.by(() => {
    const id = saved?.channel?.id;
    if (!id || channels.some((c) => c.id === id)) return channels;
    return [{ id, name: saved.channel!.name, isMember: false, isPrivate: false }, ...channels];
  });

  const hm = (t: string) => t.replace(':', 'h');
  function whenOf(g: GroupRideDay, offset: number, time: string) {
    const d =
      offset === 0 ? 'Le jour même' : capitalize(WEEKDAYS[(DAY_WEEKDAY[g] - offset + 7) % 7]!);
    return `${d} à ${hm(time)}`;
  }
  const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const longDate = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });

  const message = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inattendue.');

  function toDraft(s: SlackSettings): Draft {
    return {
      channelId: s.channel?.id ?? '',
      sendOffsetDays: s.sendOffsetDays,
      sendTime: s.sendTime,
      template: s.template,
    };
  }

  onMount(async () => {
    try {
      status = await getSlackStatus();
      const [list, chans] = await Promise.all([
        listSlackSettings(),
        status.configured ? listSlackChannels() : Promise.resolve([]),
      ]);
      settings = list;
      channels = chans;
      drafts = Object.fromEntries(list.map((s) => [key(s.discipline, s.day), toDraft(s)]));
    } catch (e) {
      loadError = message(e);
    } finally {
      loading = false;
    }
  });

  // Live preview: asks the API (which knows the planning) shortly after the last edit
  let previewSeq = 0;
  $effect(() => {
    const d = draft;
    const body = d && {
      discipline,
      day,
      template: d.template,
      sendOffsetDays: d.sendOffsetDays,
      sendTime: d.sendTime,
    };
    if (!body) return;
    const seq = ++previewSeq;
    const timer = setTimeout(async () => {
      try {
        const p = await previewSlackMessage(body);
        if (seq === previewSeq) preview = p;
      } catch {
        if (seq === previewSeq) preview = null; // e.g. empty message or time while typing
      }
    }, 250);
    return () => clearTimeout(timer);
  });

  function insert(variable: string) {
    if (draft)
      draft.template = `${draft.template}${draft.template.endsWith('\n') || !draft.template ? '' : ' '}${variable}`;
  }

  async function save() {
    tried = true;
    if (!draft || missing.length > 0 || !draft.channelId) return;
    saving = true;
    try {
      const s = await saveSlackSettings(discipline, day, { ...draft });
      settings = settings.map((x) => (x.discipline === s.discipline && x.day === s.day ? s : x));
      drafts[key(discipline, day)] = toDraft(s);
      tried = false;
      toast = { kind: 'ok', text: `Réglages du ${dayLower} enregistrés.` };
    } catch (e) {
      toast = { kind: 'warn', text: message(e) };
    } finally {
      saving = false;
    }
  }

  async function stopSending() {
    stopBusy = true;
    try {
      await clearSlackSettings(discipline, day);
      const list = await listSlackSettings();
      settings = list;
      drafts[key(discipline, day)] = toDraft(
        list.find((s) => s.discipline === discipline && s.day === day)!,
      );
      stopOpen = false;
      tried = false;
      toast = { kind: 'ok', text: `Envois du ${dayLower} arrêtés.` };
    } catch (e) {
      stopOpen = false;
      toast = { kind: 'warn', text: message(e) };
    } finally {
      stopBusy = false;
    }
  }

  async function sendTest() {
    if (!draft) return;
    testBusy = true;
    try {
      const r = await sendSlackTest({
        discipline,
        day,
        channel: testChannel.trim(),
        template: draft.template,
      });
      testOpen = false;
      toast = { kind: 'ok', text: `Message de test envoyé dans #${r.channel.name}.` };
    } catch (e) {
      testOpen = false;
      toast = {
        kind: 'warn',
        text: e instanceof ApiRequestError ? e.message : message(e),
      };
    } finally {
      testBusy = false;
    }
  }

  function openTest() {
    testChannel = '';
    testOpen = true;
  }
</script>

<svelte:head><title>Paramétrage Slack · ACC Maps admin</title></svelte:head>

{#if toast}
  <Toast kind={toast.kind} onclose={() => (toast = null)}>{toast.text}</Toast>
{/if}

<div class="page">
  <header>
    <div>
      <h1>Paramétrage Slack</h1>
    </div>
    {#if status?.configured && status.workspace}
      <div class="pill">
        <span class="dot" aria-hidden="true"></span>
        Connecté à <b>{status.workspace.url.replace(/^https?:\/\//, '')}</b>
      </div>
    {/if}
  </header>

  {#if loading}
    <Loader
      label="Chargement du paramétrage"
      hint="On récupère les canaux et les messages enregistrés."
      fill={false}
    />
  {:else if loadError}
    <p class="error box" role="alert">{loadError}</p>
  {:else}
    {#if !configured}
      <p class="info" role="status">
        Slack n'est pas configuré sur le serveur : il manque le jeton de l'appli (<code>
          SLACK_BOT_TOKEN
        </code>). Les réglages s'affichent, mais le choix du canal, le test et les envois sont
        indisponibles.
      </p>
    {/if}

    {#if status?.privateChannelsOnly}
      <p class="info" role="status">
        Environnement de test : seuls les canaux Slack <b>privés</b> (où l'appli est invitée) sont proposés
        et utilisables, pour ne pas envoyer de message dans les canaux publics du club.
      </p>
    {/if}

    <div class="disciplines" role="group" aria-label="Pratique">
      {#each ENABLED_DISCIPLINES as d (d)}
        <button
          type="button"
          class="disc"
          class:on={discipline === d}
          aria-pressed={discipline === d}
          onclick={() => {
            discipline = d;
            tried = false;
          }}
        >
          {DISCIPLINE_LABELS[d]}
        </button>
      {/each}
    </div>

    <div class="tabs" role="tablist" aria-label="Jour de sortie">
      {#each GROUP_RIDE_DAYS as g (g)}
        {@const s = settings.find((x) => x.discipline === discipline && x.day === g)}
        <button
          type="button"
          role="tab"
          class="tab"
          class:on={day === g}
          aria-selected={day === g}
          onclick={() => {
            day = g;
            tried = false;
          }}
        >
          <span class="tag slot slot-{g === 'sat' ? 'sat' : `${g}_long`}">
            {GROUP_RIDE_DAY_LABELS[g]}
          </span>
          <span class="chan">{s?.channel ? `#${s.channel.name}` : 'Aucun canal'}</span>
          <span class="when">
            {s?.channel ? whenOf(g, s.sendOffsetDays, s.sendTime) : 'Aucun envoi automatique'}
          </span>
        </button>
      {/each}
    </div>

    {#if draft}
      <div class="cols">
        <section class="card" aria-labelledby="cfg-title">
          <h2 id="cfg-title">Groupe ride du {dayLower}</h2>

          <div class="field">
            <label for="canal">Canal Slack cible</label>
            <select
              id="canal"
              bind:value={draft.channelId}
              disabled={!configured}
              aria-invalid={showNoChannel}
              class:dashed={showNoChannel}
            >
              <option value="">— Choisir un canal —</option>
              {#each options as c (c.id)}
                <option value={c.id}>{c.isPrivate ? '🔒 ' : '#'}{c.name}</option>
              {/each}
            </select>
            {#if showNoChannel}
              <span class="error">Choisis un canal pour activer l'envoi automatique.</span>
            {/if}
            {#if notInvited}
              <span class="hint warn">
                L'appli n'est pas encore dans ce canal : invite-la avec <code>/invite</code> dans Slack,
                sinon l'envoi échouera.
              </span>
            {/if}
            <span class="hint">
              Canaux publics de l'espace Slack du club, et canaux privés où l'appli a été invitée.
              L'appli doit être invitée dans le canal.
            </span>
          </div>

          <div class="auto">
            <div>
              <span class="auto-title">Envoi automatique</span>
              <span class="hint">Chaque sortie est publiée automatiquement dans le canal.</span>
            </div>
            <div class="grid2">
              <div class="field">
                <label for="jour">Jour d'envoi</label>
                <select id="jour" bind:value={draft.sendOffsetDays}>
                  {#each [3, 2, 1, 0].filter((n) => n <= SLACK_MAX_SEND_OFFSET_DAYS) as n (n)}
                    <option value={n}>{OFFSET_LABELS[n]}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="heure">Heure</label>
                <input id="heure" type="time" bind:value={draft.sendTime} />
              </div>
            </div>
            <span class="when-line">
              <b>{whenOf(day, draft.sendOffsetDays, draft.sendTime)}</b> pour chaque sortie du {dayLower}.
            </span>
          </div>

          <div class="field">
            <label for="msg">Message</label>
            <textarea
              id="msg"
              rows="6"
              bind:value={draft.template}
              class:invalid={showMissing}
              aria-invalid={showMissing}></textarea>
            <div class="chips">
              <span class="hint">Insérer :</span>
              {#each dayVariables as v (v)}
                {@const absent = missing.includes(v)}
                <button
                  type="button"
                  class="chip"
                  class:absent
                  class:invalid={absent && showMissing}
                  onclick={() => insert(v)}
                >
                  {absent ? '+ ' : ''}{v}
                </button>
              {/each}
            </div>
            {#if showMissing}
              <div class="alert" role="alert">
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" />
                </svg>
                <div>
                  <b>Message incomplet : impossible d'enregistrer</b>
                  <span>
                    Toutes les variables sont obligatoires. Il manque : <b>{missing.join(', ')}</b>.
                    Utilise les boutons « Insérer » pour les ajouter.
                  </span>
                </div>
              </div>
            {/if}
            <span class="hint">
              Les variables sont remplacées par les infos de la sortie au moment de l'envoi. Les
              fichiers GPX des parcours programmés sont joints au message.
            </span>
          </div>

          <div class="actions">
            <div class="left">
              <button type="button" class="btn ghost" onclick={openTest} disabled={!configured}>
                Envoyer un test dans le canal
              </button>
              {#if saved?.channel}
                <button type="button" class="btn danger" onclick={() => (stopOpen = true)}>
                  Arrêter les envois
                </button>
              {/if}
            </div>
            <button type="button" class="btn" onclick={save} disabled={saving || !configured}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </section>

        <aside aria-label="Aperçu du message">
          <span class="kicker">
            Aperçu{preview ? ` · ${longDate(preview.rideDate)}` : ''}
          </span>
          <div class="card preview">
            <span class="pchan">
              {draft.channelId
                ? `#${options.find((c) => c.id === draft.channelId)?.name ?? ''}`
                : 'Aucun canal choisi'}
            </span>
            <div class="msg-row">
              <div class="avatar" aria-hidden="true">ACC</div>
              <div class="msg-body">
                <span><b>ACC Maps</b> <span class="time">{hm(draft.sendTime)}</span></span>
                <span class="text">{preview?.text ?? '…'}</span>
              </div>
            </div>
          </div>
          <span class="hint">
            {#if preview?.example}
              Aucune sortie programmée pour ce jour : l'exemple utilise des parcours fictifs.
            {:else}
              Exemple avec la prochaine sortie programmée. Si un parcours manque, sa ligne n'est pas
              envoyée.
            {/if}
          </span>
        </aside>
      </div>
    {/if}
  {/if}
</div>

<ConfirmDialog
  bind:open={testOpen}
  title="Envoyer un message de test"
  confirmLabel="Envoyer le test"
  busyLabel="Envoi…"
  busy={testBusy}
  confirmDisabled={!TEST_CHANNEL.test(testChannel.trim())}
  onconfirm={sendTest}
>
  <p>
    Le message d'exemple ci-contre sera envoyé dans le canal que tu saisis. Pour éviter un envoi par
    erreur, tape le nom du canal de test.
  </p>
  <div class="field">
    <label for="test-canal">Canal de test</label>
    <input
      id="test-canal"
      type="text"
      placeholder="#nom-du-canal"
      bind:value={testChannel}
      autocomplete="off"
    />
    <span class="hint">
      Le canal doit exister dans {status?.workspace?.url.replace(/^https?:\/\//, '') ??
        "l'espace Slack"} et l'appli doit y être invitée. Le canal du groupe n'est pas utilisé.
    </span>
  </div>
</ConfirmDialog>

<ConfirmDialog
  bind:open={stopOpen}
  title="Arrêter les envois ?"
  confirmLabel="Arrêter les envois"
  busyLabel="Un instant…"
  busy={stopBusy}
  onconfirm={stopSending}
>
  <p>
    Les sorties du {dayLower} ({DISCIPLINE_LABELS[discipline]}) ne seront plus annoncées dans Slack.
    Le canal, l'horaire et le message reviennent aux valeurs par défaut.
  </p>
</ConfirmDialog>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
  }
  .kicker {
    display: block;
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  h1 {
    margin: 4px 0 0;
    font-size: 32px;
    text-transform: uppercase;
    line-height: 1.1;
  }
  .pill {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 20px;
    background: #fff;
    font-size: 14px;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 5px;
    background: var(--bleu-profond);
  }
  .info {
    margin: 0;
    padding: 12px 16px;
    border-radius: 16px;
    background: var(--voile);
    border: 1px solid var(--bleu-clair);
    font-size: 14px;
  }
  .disciplines {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .disc {
    min-height: 44px;
    padding: 0 18px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    background: #fff;
    color: inherit;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .disc.on {
    background: var(--bleu-profond);
    border-color: var(--bleu-profond);
    color: #fff;
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .tab {
    min-height: 96px;
    padding: 14px 16px;
    border-radius: 16px;
    border: 1px solid var(--bleu-clair);
    background: #fff;
    color: inherit;
    font: inherit;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    text-align: left;
    cursor: pointer;
  }
  .tab.on {
    border: 2px solid var(--bleu-profond);
    padding: 13px 15px;
  }
  .tag {
    font-size: 12px;
    font-weight: 700;
    padding: 3px 10px;
    border-radius: 20px;
    background: var(--slot-bg);
    color: var(--slot-fg);
  }
  .chan {
    font-size: 15px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .when {
    font-size: 13px;
  }
  .cols {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
    align-items: flex-start;
  }
  .cols > section {
    flex: 999 1 520px;
    min-width: 0;
    padding: 22px;
    gap: 20px;
  }
  .cols > section h2 {
    font-size: 20px;
  }
  aside {
    flex: 1 1 360px;
    max-width: 460px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label {
    font-size: 13px;
    font-weight: 700;
  }
  select,
  input {
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 14px;
    font: inherit;
    font-size: 15px;
    color: var(--bleu-profond);
    background: #fff;
  }
  select:disabled {
    opacity: 0.6;
  }
  select.dashed {
    border: 2px dashed var(--bleu-profond);
  }
  textarea {
    border-radius: 12px;
    border: 1px solid var(--bleu-clair);
    padding: 12px 14px;
    font: inherit;
    font-size: 15px;
    line-height: 1.4;
    color: var(--bleu-profond);
    resize: vertical;
  }
  /* The mockup flags an incomplete message in red: an exception to the "no red" rule, asked by the maintainer */
  textarea.invalid {
    border: 2px solid #b42318;
  }
  .hint {
    font-size: 12px;
    line-height: 1.3;
  }
  .hint.warn {
    font-weight: 700;
    font-size: 13px;
  }
  .auto {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: 12px;
    background: var(--voile);
  }
  .auto-title {
    display: block;
    font-size: 15px;
    font-weight: 700;
  }
  .grid2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .when-line {
    font-size: 14px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .chip {
    min-height: 32px;
    padding: 0 10px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    background: var(--voile);
    color: var(--bleu-profond);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .chip.absent {
    border: 1px dashed var(--bleu-profond);
    background: #fff;
  }
  .chip.invalid {
    border: 2px solid #b42318;
    background: #fef3f2;
    color: #b42318;
  }
  .alert {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 12px 14px;
    border-radius: 12px;
    background: #fef3f2;
    border: 2px solid #b42318;
    color: #b42318;
  }
  .alert div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    line-height: 1.35;
  }
  .alert b:first-child {
    font-size: 14px;
  }
  .alert span {
    color: var(--bleu-profond);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding-top: 4px;
  }
  .left {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .preview {
    padding: 18px;
  }
  .pchan {
    font-size: 13px;
    font-weight: 700;
  }
  .msg-row {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .avatar {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 8px;
    background: var(--bleu-profond);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .msg-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    font-size: 14px;
  }
  .time {
    font-size: 12px;
  }
  .text {
    line-height: 1.45;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  @media (max-width: 800px) {
    h1 {
      font-size: 26px;
    }
    .tabs {
      grid-template-columns: 1fr;
    }
    .tab {
      min-height: 0;
    }
    .cols > section {
      padding: 16px;
    }
    .actions .btn {
      flex: 1 1 100%;
      justify-content: center;
    }
    .left {
      flex: 1 1 100%;
    }
    aside {
      max-width: none;
    }
  }
</style>
