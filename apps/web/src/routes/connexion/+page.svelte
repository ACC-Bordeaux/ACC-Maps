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

<svelte:head><title>Connexion · Parcours ACC Bordeaux</title></svelte:head>

<div class="page">
  <main>
    <div class="brand">
      <img src={logo} alt="ACC Bordeaux" height="64" width="120" />
      <span>PARCOURS</span>
    </div>

    <svg class="deco" viewBox="0 0 320 200" width="230" height="144" aria-hidden="true">
      <path
        d="M47 29L62 41L71 41L77 44L82 48L87 42L95 43L106 39L116 43L127 38L127 25L132 12L138 12L153 21L163 22L176 23L190 18L208 14L222 12L238 19L248 24L247 37L243 50L254 55L254 64L249 81L237 96L230 104L237 115L247 118L254 119L265 135L272 142L272 158L273 172L271 186L262 188L249 185L235 180L224 181L207 183L196 183L195 173L186 170L174 168L166 159L164 150L157 137L158 126L167 121L175 118L185 107L194 101L204 96L200 92L184 87L171 87L161 85L155 87L153 78L165 69L147 68L138 65L126 62L112 59L98 58L86 62L80 50L73 43L67 38L54 34L47 29"
        fill="none"
        stroke="#70B1DB"
        stroke-width="5"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <circle cx="47" cy="29" r="9" fill="#04073C" stroke="#fff" stroke-width="4" />
    </svg>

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
      <a class="staff" href={resolve('/login')}>Équipe d'administration</a>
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
  .brand {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .brand img {
    height: 64px;
    width: auto;
    object-fit: contain;
  }
  .brand span {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
  }
  .deco {
    align-self: flex-start;
  }
  .copy {
    display: flex;
    flex-direction: column;
    gap: 14px;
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
    margin-top: auto;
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
