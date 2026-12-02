<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { authClient, safeRedirect } from '../../lib/auth-client.js';

  let email = $state('');
  let password = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = null;
    busy = true;
    try {
      const { error: err } = await authClient.signIn.email({ email: email.trim(), password });
      if (err) {
        error =
          err.status === 429
            ? 'Trop de tentatives. Réessayez dans un instant.'
            : err.status === 401 || err.status === 400
              ? 'E-mail ou mot de passe incorrect.'
              : 'Connexion impossible pour le moment. Réessayez.';
        return;
      }
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- internal path validated by safeRedirect
      await goto(safeRedirect(page.url.searchParams.get('redirect')));
    } catch {
      error = 'Serveur injoignable. Vérifiez la connexion et réessayez.';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Connexion · Espace admin ACC</title></svelte:head>

<main>
  <form onsubmit={submit}>
    <span class="club">ACC BORDEAUX</span>
    <span class="space">ESPACE ADMIN</span>
    <h1>Connexion</h1>

    <div class="field">
      <label for="email">E-mail</label>
      <input id="email" type="email" autocomplete="username" required bind:value={email} />
    </div>
    <div class="field">
      <label for="password">Mot de passe</label>
      <input
        id="password"
        type="password"
        autocomplete="current-password"
        required
        bind:value={password}
      />
    </div>

    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <button type="submit" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
    <a href={resolve('/')}>← Retour à l'accueil</a>
  </form>
</main>

<style>
  main {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    box-sizing: border-box;
    background: var(--bleu-profond);
  }
  form {
    width: 100%;
    max-width: 400px;
    background: #fff;
    border-radius: 16px;
    padding: 28px 24px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .club {
    font-weight: 700;
    font-size: 20px;
  }
  .space {
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 1.5px;
    margin-top: -12px;
  }
  h1 {
    margin: 6px 0 4px;
    font-size: 28px;
    text-transform: uppercase;
    line-height: 1.1;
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
  input {
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 16px;
    font: inherit;
    font-size: 15px;
    color: inherit;
  }
  button {
    height: 48px;
    border-radius: 20px;
    border: 0;
    background: var(--bleu-profond);
    color: #fff;
    font: inherit;
    font-weight: 700;
    font-size: 16px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .error {
    margin: 0;
    padding: 10px 14px;
    border-radius: 16px;
    border: 1.5px dashed var(--bleu-profond);
    font-size: 14px;
    font-weight: 700;
  }
  a {
    font-size: 13px;
    font-weight: 700;
    color: inherit;
  }
</style>
