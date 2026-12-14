<script lang="ts">
  import MemberTabsLayout from '../../lib/MemberTabsLayout.svelte';
  let { children } = $props();
</script>

<MemberTabsLayout>{@render children()}</MemberTabsLayout>
