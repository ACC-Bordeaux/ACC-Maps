<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import logo from '../../lib/assets/logo-acc.png';
  import { authClient } from '../../lib/auth-client.js';
  let { data } = $props();

  let busy = $state(false);
  let failure = $state<string | null>(null);

  /** What Better Auth reports in `?error=` after a failed Slack round trip. */
  const REASONS: Record<string, string> = {
    unable_to_get_user_info:
      "Ce compte Slack n'appartient pas à l'espace du club. Connecte-toi avec ton compte du club.",
    access_denied: 'Connexion annulée. Tu peux réessayer quand tu veux.',
  };
  const urlError = $derived(page.url.searchParams.get('error'));
  const message = $derived(
    failure ??
      (urlError
        ? (REASONS[urlError] ?? 'La connexion avec Slack a échoué. Réessaie dans un instant.')
        : null),
  );

  async function signIn() {
    failure = null;
    busy = true;
    try {
      const { error } = await authClient.signIn.social({
        provider: 'slack',
        callbackURL: data.next,
        errorCallbackURL: `/connexion?next=${encodeURIComponent(data.next)}`,
      });
      if (error) failure = 'La connexion avec Slack est indisponible pour le moment.';
    } catch {
      failure = 'Serveur injoignable. Vérifie ta connexion et réessaie.';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Connexion · ACC Maps</title></svelte:head>

<div class="page">
  <main>
    <!-- Same logo and animated trace as the launch splash (app.html) -->
    <div class="brand">
      <div class="id">
        <img src={logo} alt="ACC Bordeaux" />
        <span class="tag">Parcours</span>
      </div>
      <svg viewBox="0 0 320 200" width="120" height="75" aria-hidden="true">
        <path
          d="M52 33L73 44L81 49L91 60L96 82L102 96L126 99L134 111L143 127L159 136L174 152L182 171L187 180L204 188L223 180L241 180L259 186L266 170L264 155L271 134L274 127L258 110L247 100L236 83L240 56L232 34L230 17L207 21L185 24L168 22L150 14L132 14L117 15L99 16L81 18L64 19L48 25L46 26Z"
          fill="none"
          stroke="rgba(255, 255, 255, 0.14)"
          stroke-width="4"
          stroke-linejoin="round"
        />
        <path
          class="ride"
          d="M52 33L73 44L81 49L91 60L96 82L102 96L126 99L134 111L143 127L159 136L174 152L182 171L187 180L204 188L223 180L241 180L259 186L266 170L264 155L271 134L274 127L258 110L247 100L236 83L240 56L232 34L230 17L207 21L185 24L168 22L150 14L132 14L117 15L99 16L81 18L64 19L48 25L46 26Z"
          pathLength="100"
          fill="none"
          stroke="#70B1DB"
          stroke-width="5"
          stroke-linejoin="round"
          stroke-linecap="round"
          stroke-dasharray="18 82"
        />
      </svg>
    </div>

    <div class="copy">
      <span class="kicker">ESPACE ADHÉRENTS</span>
      <h1>Les parcours du club</h1>
      <p>
        Connecte-toi avec ton compte Slack du club pour retrouver les sorties et télécharger les
        parcours.
      </p>

      {#if message}<p class="error" role="alert">{message}</p>{/if}

      <button type="button" class="slack" onclick={signIn} disabled={busy}>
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
          <path d="M4 5h16v11H9l-5 4z" /><path d="M9 9h6M9 12h4" />
        </svg>
        {busy ? 'Redirection vers Slack…' : 'Se connecter avec Slack'}
      </button>
      {#if data.club && !data.club.slackLoginEnabled}
        <p class="note">La connexion avec Slack n'est pas encore activée sur ce serveur.</p>
      {/if}
      <p class="note">
        Réservé aux membres de l'espace Slack
        {#if data.club?.slackDomain}<strong>{data.club.slackDomain}</strong>{:else}du club{/if}.
        Aucun mot de passe à créer.
      </p>
    </div>

    <div class="from-slack">
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="#fff"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path
          d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
        />
      </svg>
      <span>
        Tu arrives depuis le lien d'une sortie publiée sur Slack ? Tu y seras renvoyé juste après la
        connexion.
      </span>
    </div>

    <footer>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external website -->
      <a href={data.club?.websiteUrl ?? 'https://acc-bordeaux.fr/'}>
        Pas encore membre ? Découvrir le club
      </a>
      <a class="staff" href={resolve('/login')}>Connexion hors Slack</a>
    </footer>
  </main>
</div>

<style>
  .page {
    background: var(--bleu-profond);
  }
  main {
    min-height: 100dvh;
    box-sizing: border-box;
    color: #fff;
    padding: 24px 24px 32px;
    display: flex;
    flex-direction: column;
    gap: 28px;
    max-width: 560px;
    margin: 0 auto;
  }
  /* Logo and trace side by side, centered, to stay under a quarter of the screen height */
  .brand {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 24px;
    padding-top: 8px;
  }
  .brand .id {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .brand img {
    height: 64px;
    width: auto;
    object-fit: contain;
  }
  .brand .tag {
    font-weight: 700;
    font-size: 12px;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: var(--bleu-clair);
  }
  .brand svg {
    display: block;
    flex: none;
  }
  .ride {
    animation: ride 2.4s linear infinite;
  }
  @keyframes ride {
    from {
      stroke-dashoffset: 100;
    }
    to {
      stroke-dashoffset: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ride {
      animation: none;
    }
  }
  .copy {
    display: flex;
    flex-direction: column;
    gap: 14px;
    /* Auto margins split the free space equally: centered between the brand (top) and the footer blocks (bottom) */
    margin: auto 0;
  }
  .kicker {
    color: var(--bleu-clair);
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
  }
  h1 {
    margin: 0;
    font-size: 30px;
    line-height: 1.1;
    text-transform: uppercase;
  }
  p {
    margin: 0;
    font-size: 16px;
    line-height: 1.3;
  }
  .slack {
    height: 52px;
    border: 0;
    border-radius: 26px;
    background: #fff;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 17px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    cursor: pointer;
    margin-top: 6px;
  }
  .slack:disabled {
    opacity: 0.6;
    cursor: wait;
  }
  .note {
    font-size: 14px;
  }
  /* Validated error style of the member mock-ups */
  .error {
    padding: 12px 16px;
    border-radius: 16px;
    border: 1.5px solid var(--erreur);
    background: var(--erreur-fond);
    color: var(--erreur);
    font-weight: 700;
    font-size: 15px;
  }
  .from-slack {
    display: flex;
    gap: 14px;
    padding: 16px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.12);
    font-size: 15px;
    line-height: 1.3;
  }
  .from-slack svg {
    flex: none;
    margin-top: 2px;
  }
  footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  footer a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: #fff;
    font-weight: 700;
    font-size: 15px;
  }
  footer a.staff {
    font-weight: 400;
    font-size: 13px;
    opacity: 0.85;
  }
</style>
