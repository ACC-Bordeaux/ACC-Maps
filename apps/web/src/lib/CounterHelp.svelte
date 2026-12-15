<script lang="ts">
  /** How to get a GPX file onto a bike computer, brand by brand. Shown on a dark or a white background. */
  let { dark = false, columns = false }: { dark?: boolean; columns?: boolean } = $props();

  const BRANDS = [
    ['Garmin', 'Ouvre le fichier avec Garmin Connect, puis envoie le parcours sur ton compteur.'],
    ['Wahoo', "Ouvre le fichier avec l'appli Wahoo : le parcours se synchronise sur ton compteur."],
    ['Coros', "Importe le fichier dans l'appli COROS, puis synchronise ta montre ou ton compteur."],
    ['Autre compteur', "Importe le GPX depuis l'appli ou le logiciel de ta marque."],
  ] as const;
</script>

<ul class:dark class:columns>
  {#each BRANDS as [brand, text] (brand)}
    <li><strong>{brand}</strong><span>{text}</span></li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* Desktop: the four brands side by side */
  .columns {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 16px;
    border-radius: 12px;
    background: var(--voile);
    font-size: 15px;
    line-height: 1.3;
  }
  .dark li {
    background: rgba(255, 255, 255, 0.12);
  }
  strong {
    font-size: 17px;
  }
</style>
